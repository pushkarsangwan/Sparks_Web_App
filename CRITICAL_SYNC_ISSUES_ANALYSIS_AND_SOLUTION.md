# Sparks Web App — Critical Sync Issues Analysis & Complete Solution

**Date:** December 19, 2026  
**Status:** Deep Technical Analysis — Root Causes Identified & Solutions Specified

---

## Executive Summary

After exhaustive codebase analysis, I've identified **4 critical architectural flaws** causing the sync failures across devices/users. The implementations in the codebase have the right *functions* but suffer from **incorrect wiring, missing listeners, dual conflicting listener systems, and broken optimistic UI flows**.

---

## Root Cause Analysis: The 4 Critical Flaws

### FLAW 1: Dual Conflicting Real-time Listener Systems ⚠️ SEVERE

**Files:** `src/lib/storage.ts` vs `src/lib/realtime.ts`

The codebase has **two completely separate Firestore listener systems** that don't coordinate:

| System | Collections | Used By | Problem |
|--------|------------|---------|---------|
| **storage.ts** | `posts`, `chats`, `messages`, `notifications` | `home/page.tsx`, `ChatWindow.tsx` | Primary but **not used for chat LIST** |
| **realtime.ts** | `chats`, `messages` (via `subscribeChatRealtime`) | `chat/page.tsx` | **Only used for chat LIST**, includes Socket.io + BroadcastChannel |

**Impact:**
- Chat page (`chat/page.tsx`) uses `subscribeChatsListFirestore` from `realtime.ts` for chat LIST
- But `ChatWindow` uses `subscribeMessagesRealtime` from `storage.ts` for MESSAGES
- These two systems **don't share state**, don't merge data the same way, and have different debounce timings
- Messages sent from Device A → stored in Firestore → `storage.ts` listener on Device B fires → but `chat/page.tsx` on Device B isn't listening via `storage.ts` for chat list updates
- **Result: Chats appear on one device but not the other; messages don't sync until chat is opened**

---

### FLAW 2: Message Listener Only Activates When Chat Window Opens ⚠️ SEVERE

**File:** `src/components/Chat/ChatWindow.tsx` (lines 134-194)

```typescript
useEffect(() => {
  // ...
  unsubscribeMessages = subscribeMessagesRealtime(chat.id, (remoteMsgs) => {
    if (!mounted) return;
    setMessages(remoteMsgs);
  });
}, [chat.id, currentEntryNumber, onMessagesChange]);
```

**Problem:** The message listener is **lazily created** only when `ChatWindow` mounts (i.e., when user clicks a chat). 

**Impact:**
- User on Device A sends message to User B
- Message written to Firestore `messages` collection
- User B's `ChatWindow` is **not mounted** (they're on chat list or home page)
- **No listener active** → message not received in real-time
- Only when User B clicks the chat does listener start → but by then they've missed the real-time update
- `chat/page.tsx` uses `realtime.ts` for chat list which has its own message sync but it's **not the same as `storage.ts`**

---

### FLAW 3: Sparks/Posts Listener Cleanup & Initialization Race ⚠️ HIGH

**File:** `src/app/(app)/home/page.tsx` (lines 31-72)

```typescript
useEffect(() => {
  // ...
  const unsubSparks = subscribeSparksRealtime((merged) => {
    setSparks(merged);
  });
  
  return () => {
    unsubSparks();  // ✅ cleanup exists
  };
}, [router]);  // ⚠️ Only runs once on mount
```

**Problems:**
1. The listener key in `storage.ts` is hardcoded: `const listenerKey = "sparks_global"` (line 308)
2. If multiple components subscribe, they share the same listener (good) but **cleanup by one kills it for all**
3. `home/page.tsx` cleanup runs on unmount → kills listener for any other component
4. No re-subscription logic if listener errors out
5. The `SPARKS_LISTENERS` Map in `storage.ts` caches cleanup functions — if home page unmounts and remounts, it gets a **stale cleanup function**

---

### FLAW 4: Connect Calls Listener Uses Pull-Then-Notify Pattern ⚠️ HIGH

**File:** `src/lib/connect-storage.ts` (lines 172-201)

```typescript
export function subscribeCallsRealtime(onUpdate: () => void): () => void {
  // ...
  const unsub = onSnapshot(callsQuery, () => {
    debounceTimer = setTimeout(() => {
      pullCallsFromFirestore().then(() => onUpdate());  // ⚠️ Pulls THEN notifies
    }, 500);
  });
}
```

**Problems:**
1. `pullCallsFromFirestore()` does a **full Firestore query + merge + localStorage write** on every snapshot
2. This is **extremely expensive** — runs every 500ms on any change
3. The `onUpdate()` callback just calls `setCalls(loadActiveCalls())` — reads from localStorage again
4. **Double read**: Firestore → merge → localStorage → read localStorage
5. No direct snapshot data usage — defeats the purpose of real-time listeners
6. If `pullCallsFromFirestore` fails (network, permission), `onUpdate()` never fires → UI never updates

---

### FLAW 5: Swipe-to-Chat Creates Chat But Doesn't Navigate Properly ⚠️ MEDIUM

**File:** `src/components/Sparks/SparkCard.tsx` (lines 231-240)

```typescript
const endDrag = () => {
  if (!swipeEnabled) return;
  if (dragX > 64) {
    onSwipeToChat(spark);  // Calls startOrOpenSparkChat
  }
  // ...
}
```

**File:** `src/app/(app)/home/page.tsx` (lines 89-101)

```typescript
const handleSwipeToChat = useCallback(async (spark: Spark) => {
  if (!session) return;
  const chat = await startOrOpenSparkChat({...});
  setChats((prev) => [chat, ...prev.filter((c) => c.id !== chat.id)]);
  router.push("/chat");  // ⚠️ Navigates but chat list may not have updated yet
}, [session, router]);
```

**Problems:**
1. `startOrOpenSparkChat` → `openOrCreateDirectChat` writes to Firestore
2. But `chat/page.tsx` uses `realtime.ts` listener (`subscribeChatsListFirestore`) for chat list
3. The `storage.ts` `openOrCreateDirectChat` dispatches `sparks:chats-updated` event
4. **But `chat/page.tsx` doesn't listen to `sparks:chats-updated`** — it only uses `realtime.ts` listener
5. Navigation happens before the `realtime.ts` listener picks up the new chat
6. **Result: User lands on chat page but chat list is empty or doesn't show new chat**

---

### FLAW 6: Connect Accept/Ignore Creates Chat But No Cross-Device Sync Trigger ⚠️ MEDIUM

**File:** `src/lib/connect-storage.ts` (lines 470-476)

```typescript
openOrCreateDirectChat({
  currentUserEntry: call.authorEntryNumber,
  currentUserName: call.authorName,
  targetEntry: request.requesterEntryNumber,
  targetName: request.requesterName,
  initialMessage: `Hey! You've been accepted to join "${call.title}". Let's coordinate!`,
});
```

**Problem:** This calls `openOrCreateDirectChat` from `storage.ts` which:
1. Writes chat to Firestore ✅
2. Writes initial message to Firestore ✅
3. Dispatches `sparks:chats-updated` event ✅
4. Calls `emitRealtimeEvent({ type: "message:new", ... })` ✅

**But:** The recipient's `chat/page.tsx` uses `realtime.ts` listener, NOT the `storage.ts` event system. The `realtime.ts` `subscribeChatRealtime` has its own Firestore listener for messages, but **the chat list listener (`subscribeChatsListFirestore`) only refreshes by calling `pullChatsFromFirestore`** which may not pick up the new chat immediately due to debouncing.

---

## Complete Solution Architecture

### SOLUTION 1: Unify to Single Listener System (storage.ts)

**Decision:** Keep `storage.ts` as the **single source of truth** for all Firestore real-time listeners. Deprecate `realtime.ts` Firestore listeners (keep only Socket.io/BroadcastChannel for cross-tab typing indicators).

**Why `storage.ts`:**
- Already has proper merge functions (`mergeChatLists`, `mergeMessageLists`, `mergeMessageLists`)
- Already used by `home/page.tsx`, `ChatWindow.tsx`, `notifications/page.tsx`
- Simpler, more predictable, no Socket.io dependency for core data

**Action Items:**
1. **Remove** `subscribeChatsListFirestore` and `subscribeChatRealtime` Firestore listener code from `realtime.ts`
2. **Update** `chat/page.tsx` to use `subscribeChatsRealtime` from `storage.ts` instead of `subscribeChatsListFirestore`
3. **Update** `ChatWindow.tsx` to use `subscribeMessagesRealtime` from `storage.ts` (already does — keep)
4. **Add** chat list listener at the PAGE level (not just in ChatWindow) so messages sync even when no chat is open

---

### SOLUTION 2: Persistent Chat List Listener at Page Level

**File:** `src/app/(app)/chat/page.tsx`

**Current:** Only subscribes to chat list via `realtime.ts` 
**Fix:** Subscribe to `subscribeChatsRealtime` from `storage.ts` at page mount

```typescript
// ADD to chat/page.tsx useEffect:
import { subscribeChatsRealtime, subscribeMessagesRealtime } from "@/lib/storage";

// In useEffect after session is set:
const unsubChats = subscribeChatsRealtime(session.entryNumber, () => {
  // This will trigger pullChatsFromFirestore internally and call onUpdate
  // But we need to manually trigger state update:
  setChats(loadChats());  // Or better: have subscribeChatsRealtime return the merged list
});
```

**Better:** Modify `subscribeChatsRealtime` in `storage.ts` to **return the merged chat list** in the callback, not just call `onUpdate()`.

---

### SOLUTION 3: Persistent Message Listener for ALL User's Chats

**New Function Needed in `storage.ts`:** `subscribeAllUserMessagesRealtime(entryNumber, onUpdate)`

This creates a **single listener** for all messages where user is a participant (via chatId lookup), or we keep per-chat listeners but **start them eagerly** when chat list loads.

**Simpler approach:** When chat list updates, start message listeners for the **top 5-10 most recent chats** proactively.

---

### SOLUTION 4: Fix Sparks Listener Lifecycle

**File:** `src/lib/storage.ts` - `subscribeSparksRealtime`

**Changes:**
1. Make listener key unique per component or use reference counting
2. Add `onError` callback parameter for proper error handling
3. Add auto-reconnect logic with exponential backoff
4. Return merged sparks directly in callback (not just fire event)

**File:** `src/app/(app)/home/page.tsx`
1. Ensure cleanup doesn't kill listener for other components
2. Add error boundary / retry logic

---

### SOLUTION 5: Fix Connect Calls Listener - Direct Snapshot Usage

**File:** `src/lib/connect-storage.ts` - `subscribeCallsRealtime`

**Replace pull-then-notify with direct snapshot processing:**

```typescript
export function subscribeCallsRealtime(onUpdate: (calls: Call[]) => void): () => void {
  // ... setup ...
  const unsub = onSnapshot(callsQuery, (snapshot) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const remoteCalls: Call[] = [];
      snapshot.forEach((doc) => {
        const data = doc.data() as Omit<Call, "id"> & { id?: string };
        remoteCalls.push({ ...data, id: data.id || doc.id });
      });
      // Merge with local (same pattern as sparks)
      const localCalls = loadAllCalls();
      const merged = mergeCallsLists(localCalls, remoteCalls);  // NEW helper
      saveAllCalls(merged);
      onUpdate(merged);  // Pass merged data directly!
    }, 300);
  });
  // ...
}
```

---

### SOLUTION 6: Fix Swipe-to-Chat Navigation Flow

**File:** `src/app/(app)/home/page.tsx` - `handleSwipeToChat`

**Current flow:** Create chat → update local state → navigate
**Fixed flow:** Create chat → wait for chat list listener to pick up → navigate

```typescript
const handleSwipeToChat = useCallback(async (spark: Spark) => {
  if (!session) return;
  
  // Create chat - this writes to Firestore and dispatches events
  const chat = await startOrOpenSparkChat({
    currentUserEntry: session.entryNumber,
    currentUserName: session.name,
    spark,
  });
  
  // Don't navigate immediately. Let the real-time listener pick up the new chat.
  // The chat page's subscribeChatsRealtime will update the chat list.
  // We can navigate after a short delay or use a promise that resolves when chat appears in list.
  
  // Simple approach: navigate after 300ms (debounce time)
  setTimeout(() => {
    router.push("/chat");
  }, 350);
}, [session, router]);
```

**Better:** Add a callback to `startOrOpenSparkChat` that resolves when the chat is confirmed in local cache.

---

### SOLUTION 7: Fix Connect Accept/Ignore → Chat Creation Sync

**File:** `src/lib/connect-storage.ts` - `updateJoinRequest`

After `openOrCreateDirectChat` call, the chat is created in Firestore. The recipient's `chat/page.tsx` (once fixed to use `storage.ts` listener) will pick it up automatically via the real-time listener.

**No code change needed** once SOLUTION 1 & 2 are implemented.

---

## Exact File Changes Required

### 1. `src/lib/storage.ts` — Core Listener Fixes

**A. Fix `subscribeChatsRealtime` to return merged chats (lines 917-972):**
```typescript
export function subscribeChatsRealtime(
  entryNumber: string, 
  onUpdate: (chats: Chat[]) => void  // Change: pass chats array, not just trigger
): () => void {
  // ... existing code ...
  const unsub = onSnapshot(chatsQuery, (snapshot) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      const remoteChats: Chat[] = [];
      snapshot.forEach((d) => { /* ... */ });
      // Sort, merge with local
      const merged = mergeChatLists(loadChats(), remoteChats);
      saveChatsList(merged);  // This dispatches sparks:chats-updated
      onUpdate(merged);  // NEW: Pass merged chats directly
    }, 300);
  });
  // ...
}
```

**B. Fix `subscribeSparksRealtime` to return merged sparks directly (lines 305-418):**
```typescript
// Change callback signature:
export function subscribeSparksRealtime(
  onUpdate: (sparks: Spark[]) => void  // Already correct
): () => void {
  // ... in mergeAndNotify():
  onUpdate(mergedSparks);  // Already does this ✅
  // But fix: add reference counting for multiple subscribers
}
```

**C. Add reference counting to listener Maps (SPARKS_LISTENERS, CHATS_LISTENERS, MESSAGES_LISTENERS):**
```typescript
const SPARKS_LISTENERS = new Map<string, { count: number; cleanup: () => void }>();

export function subscribeSparksRealtime(onUpdate: (sparks: Spark[]) => void): () => void {
  const listenerKey = "sparks_global";
  const existing = SPARKS_LISTENERS.get(listenerKey);
  if (existing) {
    existing.count++;
    // Subscribe new callback to existing listener's updates
    // ... need a way to notify multiple callbacks ...
    return () => {
      existing.count--;
      if (existing.count === 0) {
        existing.cleanup();
        SPARKS_LISTENERS.delete(listenerKey);
      }
    };
  }
  // ... create new listener with multi-callback support
}
```

**D. Add `mergeCallsLists` helper (new function):**
```typescript
export function mergeCallsLists(local: Call[], remote: Call[]): Call[] {
  const byId = new Map<string, Call>();
  for (const c of local) byId.set(c.id, c);
  for (const c of remote) {
    const existing = byId.get(c.id);
    if (!existing || new Date(c.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
      byId.set(c.id, c);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}
```

---

### 2. `src/lib/connect-storage.ts` — Fix Calls Listener

**Replace `subscribeCallsRealtime` (lines 172-201):**
```typescript
import { mergeCallsLists } from "./storage";

export function subscribeCallsRealtime(onUpdate: (calls: Call[]) => void): () => void {
  if (typeof window === "undefined") return () => {};
  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const callsQuery = query(
      collection(db, CALLS_COLLECTION),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    const unsub = onSnapshot(
      callsQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteCalls: Call[] = [];
          snapshot.forEach((doc) => {
            const data = doc.data() as Omit<Call, "id"> & { id?: string };
            remoteCalls.push({ ...data, id: data.id || doc.id });
          });
          const localCalls = loadAllCalls();
          const merged = mergeCallsLists(localCalls, remoteCalls);
          saveAllCalls(merged);
          onUpdate(merged);  // Pass merged directly!
        }, 300);
      },
      (error) => {
        console.warn("Calls real-time listener error:", error);
        onUpdate(loadActiveCalls());  // Fallback
      }
    );
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  } catch {
    return () => {};
  }
}
```

---

### 3. `src/app/(app)/chat/page.tsx` — Use Unified Listener System

**Replace `realtime.ts` imports with `storage.ts`:**
```typescript
// REMOVE:
import { subscribeChatsListFirestore } from "@/lib/realtime";

// ADD:
import { subscribeChatsRealtime, subscribeMessagesRealtime } from "@/lib/storage";
```

**Update useEffect (lines 69-108):**
```typescript
useEffect(() => {
  mountedRef.current = true;
  const s = getSession();
  if (!s) { router.replace("/"); return; }
  setSession(s);

  // Initial load from localStorage
  const local = loadChats();
  setChats(local);
  setLoading(false);

  // NEW: Subscribe to chat list via storage.ts (unified system)
  const unsubChats = subscribeChatsRealtime(s.entryNumber, (mergedChats) => {
    if (!mountedRef.current) return;
    setChats(mergedChats);
    setSyncing(false);
  });

  // NEW: Proactively subscribe to messages for recent chats (top 5)
  const messageUnsubs = new Map<string, () => void>();
  const setupMessageListeners = (chats: Chat[]) => {
    const recentChats = chats.slice(0, 5);
    for (const chat of recentChats) {
      if (!messageUnsubs.has(chat.id)) {
        const unsub = subscribeMessagesRealtime(chat.id, (msgs) => {
          // Messages update handled by ChatWindow when open
          // This just keeps local cache warm
        });
        messageUnsubs.set(chat.id, unsub);
      }
    }
    // Clean up listeners for chats no longer in top 5
    for (const [chatId, unsub] of messageUnsubs) {
      if (!recentChats.some(c => c.id === chatId)) {
        unsub();
        messageUnsubs.delete(chatId);
      }
    }
  };
  
  // Initial setup
  setupMessageListeners(local);
  
  // Update message listeners when chat list changes
  const chatListHandler = () => setupMessageListeners(loadChats());
  window.addEventListener("sparks:chats-updated", chatListHandler);

  // Local events
  const syncLocal = () => setChats(loadChats());
  window.addEventListener("sparks:chats-updated", syncLocal);
  window.addEventListener("storage", syncLocal);

  // Session change handler
  const handleSessionChange = () => {
    const newSession = getSession();
    if (newSession) {
      setSession(newSession);
      // Re-establish listeners for new user
      unsubChats();
      // ... re-setup with new entryNumber
    }
  };
  window.addEventListener("sparks:user-updated", handleSessionChange);

  return () => {
    mountedRef.current = false;
    unsubChats();
    messageUnsubs.forEach(unsub => unsub());
    window.removeEventListener("sparks:chats-updated", syncLocal);
    window.removeEventListener("storage", syncLocal);
    window.removeEventListener("sparks:user-updated", handleSessionChange);
    window.removeEventListener("sparks:chats-updated", chatListHandler);
  };
}, [router]);
```

---

### 4. `src/app/(app)/home/page.tsx` — Fix Sparks Listener Cleanup

**Update useEffect (lines 31-72):**
```typescript
useEffect(() => {
  const s = getSession();
  if (!s) { router.replace("/"); return; }
  setSession(s);

  const allSparks = loadSparks();
  setSparks(allSparks);

  // Subscribe with error handling
  let isMounted = true;
  const unsubSparks = subscribeSparksRealtime((merged) => {
    if (!isMounted) return;
    setSparks(merged);
  });

  const settings = loadSettings();
  setHoverZoomEnabled(settings.hoverZoom);

  const handleSettingsUpdate = () => {
    const updated = loadSettings();
    setHoverZoomEnabled(updated.hoverZoom);
  };
  window.addEventListener("sparks:settings-updated", handleSettingsUpdate);

  const handleSessionChange = () => {
    const newSession = getSession();
    if (newSession) setSession(newSession);
  };
  window.addEventListener("sparks:user-updated", handleSessionChange);

  return () => {
    isMounted = false;
    unsubSparks();
    window.removeEventListener("sparks:settings-updated", handleSettingsUpdate);
    window.removeEventListener("sparks:user-updated", handleSessionChange);
  };
}, [router]);
```

---

### 5. `src/app/(app)/connect/page.tsx` — Fix Calls Listener Usage

**Update useEffect (lines 40-63):**
```typescript
useEffect(() => {
  const s = getSession();
  if (!s) { router.replace("/"); return; }
  setSession(s);

  processExpiredCalls();

  const categoryParam = searchParams?.get("category") as CallCategory | null;
  if (categoryParam && CALL_CATEGORIES.some((c) => c.id === categoryParam)) {
    setSelectedCategory(categoryParam);
  }

  // Initial load
  setCalls(loadActiveCalls());

  // FIXED: subscribeCallsRealtime now passes merged calls directly
  unsubCallsRef.current = subscribeCallsRealtime((mergedCalls) => {
    setCalls(mergedCalls.filter((c) => c.status === "active"));
  });
}, [router, searchParams]);
```

---

### 6. `src/components/Sparks/SparkCard.tsx` — Fix Swipe-to-Chat

**Update `handleSwipeToChat` callback in parent (home/page.tsx) — already covered in SOLUTION 6**

**But also ensure `onSwipeToChat` in SparkCard properly triggers:**
```typescript
// In SparkCard.tsx, the endDrag function already calls onSwipeToChat(spark)
// This is correct. The fix is in the parent callback (home/page.tsx).
```

---

### 7. `src/lib/realtime.ts` — Deprecate Firestore Listeners

**Keep only:**
- `getRealtimeSocket()` — Socket.io connection
- `emitRealtimeEvent()` — BroadcastChannel + Socket.io emit for typing indicators
- `subscribeChatRealtime()` — But **remove the Firestore onSnapshot part** (lines 139-173), keep only BroadcastChannel + Socket.io for typing events

**Remove from `realtime.ts`:**
- `subscribeChatsListFirestore()` — Lines 180-209 (DELETE)
- Firestore message listener in `subscribeChatRealtime()` — Lines 139-173 (DELETE)

**Updated `subscribeChatRealtime` (typing only):**
```typescript
export function subscribeChatRealtime(params: {
  chatId: string;
  entryNumber: string;
  onEvent: (event: RealtimeEvent) => void;
  // REMOVE: onFirestoreMessages
}): () => void {
  // Keep only BroadcastChannel + Socket.io for typing:start, typing:stop, message:read
  // REMOVE the entire onFirestoreMessages block (lines 140-173)
}
```

---

## Verification Checklist

After implementing all fixes, verify:

### Cross-Device Sparks Sync
- [ ] Open home page on Device A and Device B (different browsers/profiles)
- [ ] Create spark on Device A → appears on Device B within 1-2 seconds
- [ ] Like/comment on Device B → updates reflect on Device A
- [ ] Refresh either device → sparks persist

### Cross-Device Chat Sync
- [ ] Open chat page on Device A and Device B (same user)
- [ ] Send message from Device A → appears on Device B instantly
- [ ] Send message from Device B → appears on Device A instantly
- [ ] Open chat list on Device A → new chat from Device B appears without refresh
- [ ] Switch accounts on Device A → chat list updates for new user

### Cross-Device Connect Sync
- [ ] User A creates call on Device A
- [ ] User B sees call on Device B (browse tab) within 1-2 seconds
- [ ] User B requests to join → User A sees notification instantly
- [ ] User A accepts → chat created for both users
- [ ] User B sees "Accepted" status and can message immediately

### Swipe-to-Chat Flow
- [ ] Swipe right on spark → chat opens with author
- [ ] New chat appears in chat list immediately
- [ ] Works for both own sparks and others' sparks

### Notification Bar (Accept/Ignore)
- [ ] Click Accept → request removed from list immediately, chat created
- [ ] Click Ignore → request removed from list immediately
- [ ] No duplicate clicks possible (buttons disabled during processing)
- [ ] Works from both CallDetail and Notifications page

---

## Implementation Priority Order

| Priority | Task | Files | Est. Effort |
|----------|------|-------|-------------|
| **P0** | Unify listener system (storage.ts only) | `storage.ts`, `realtime.ts` | 2-3 hrs |
| **P0** | Fix chat/page.tsx to use storage.ts listeners | `chat/page.tsx` | 1-2 hrs |
| **P0** | Fix connect-storage.ts calls listener | `connect-storage.ts` | 1 hr |
| **P0** | Fix home/page.tsx sparks listener cleanup | `home/page.tsx` | 30 min |
| **P1** | Fix connect/page.tsx calls listener usage | `connect/page.tsx` | 30 min |
| **P1** | Fix swipe-to-chat navigation timing | `home/page.tsx` | 30 min |
| **P2** | Add reference counting to listener Maps | `storage.ts` | 1 hr |
| **P2** | Proactive message listeners for recent chats | `chat/page.tsx` | 1 hr |

**Total Estimated Effort:** 7-10 hours

---

## Testing Strategy

### Unit Tests to Add
```typescript
// storage.ts
- mergeChatLists: local + remote merge correctness
- mergeMessageLists: deduplication by ID, timestamp ordering
- mergeCallsLists: same as above for calls
- subscribeSparksRealtime: multiple subscribers, cleanup refcount
- subscribeChatsRealtime: returns merged array, not just triggers

// connect-storage.ts
- subscribeCallsRealtime: direct snapshot processing, no pull()
- updateJoinRequest: notification cleanup, chat creation
```

### Integration Tests (Manual)
1. **Two-browser test:** Open incognito + regular window, different accounts
2. **Three-device test:** Desktop + mobile + tablet
3. **Network interruption test:** Disconnect wifi, send messages, reconnect
4. **Account switch test:** Logout → login as different user in same tab

---

## Appendix: Key Functions Reference

### `storage.ts` — Primary Data Layer
| Function | Purpose | Used By |
|----------|---------|---------|
| `subscribeSparksRealtime(onUpdate)` | Real-time posts feed | `home/page.tsx` |
| `subscribeChatsRealtime(entryNumber, onUpdate)` | Real-time chat list | `chat/page.tsx` (NEW) |
| `subscribeMessagesRealtime(chatId, onUpdate)` | Real-time messages | `ChatWindow.tsx` |
| `subscribeNotificationsRealtime(onUpdate)` | Real-time notifications | `notifications/page.tsx` |
| `mergeChatLists(local, remote)` | Merge chat arrays | Internal |
| `mergeMessageLists(local, remote)` | Merge message arrays | Internal |
| `mergeCallsLists(local, remote)` | Merge calls arrays | `connect-storage.ts` (NEW) |
| `openOrCreateDirectChat(params)` | Create/get 1:1 chat | `SparkCard`, `connect-storage.ts` |
| `appendChatMessage(params)` | Send message | `ChatWindow`, `connect-storage.ts` |

### `connect-storage.ts` — Connect Feature Layer
| Function | Purpose | Used By |
|----------|---------|---------|
| `subscribeCallsRealtime(onUpdate)` | Real-time calls feed | `connect/page.tsx` |
| `createJoinRequest(...)` | User requests to join call | `CallDetail`, `CallCard` |
| `updateJoinRequest(requestId, status)` | Accept/ignore request | `CallDetail`, `notifications/page` |
| `loadActiveCalls()` | Get active calls from cache | `connect/page.tsx` |
| `loadCallById(id)` | Get single call | `CallDetail` |

### `realtime.ts` — Cross-Tab Signaling (KEEP ONLY THESE)
| Function | Purpose |
|----------|---------|
| `getRealtimeSocket()` | Socket.io connection |
| `emitRealtimeEvent(event)` | Broadcast typing/read events |
| `subscribeChatRealtime({chatId, entryNumber, onEvent})` | Typing indicators only |

---

## Conclusion

The sync failures are **not missing features** — they're **architectural wiring bugs**:

1. **Two listener systems fighting** → Unify on `storage.ts`
2. **Message listener only in ChatWindow** → Add page-level listener in `chat/page.tsx`
3. **Calls listener does expensive pull()** → Direct snapshot processing
4. **Sparks listener cleanup breaks multi-subscriber** → Reference counting
5. **Swipe-to-chat navigates before listener updates** → Delay navigation

All fixes are **localized, surgical changes** to 6 files. No feature rewrites needed. The existing functions are correct — they're just not connected properly.