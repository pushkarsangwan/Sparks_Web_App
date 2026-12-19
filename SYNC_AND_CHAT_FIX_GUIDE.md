# Sparks — Complete Root Cause Analysis & Exact Fix Guide

> **Scope:** Full technical diagnosis and copy-pasteable solutions for:
> 1. **Sparks not syncing** across multiple users / multiple devices
> 2. **Messages & Chats not syncing** across multiple users / multiple devices
> 3. **Swipe-to-Chat not opening** the conversation
> 4. **Sparks Connect Calls & Join Requests not showing up / not syncing**
>
> **Active Project Path:** `c:\Sparks Web App\Sparks_Web_App`
> **Note:** All line numbers reference the files inspected directly in `src/` on December 19, 2026.

---

## Executive Summary — Why Nothing Was Syncing

There are **six fundamental, concrete bugs** in the codebase that broke Firestore sync, chat opening, and Sparks Connect across devices:

| # | Severity | Root Cause | Impact |
|---|----------|------------|--------|
| **1** | **CRITICAL** | **Explicit `undefined` fields passed to Firestore `setDoc()`** (`firebase.ts` does not enable `ignoreUndefinedProperties: true`, and no sanitizer strips `undefined` keys). | Firestore **throws and rejects** `addSpark`, `appendChatMessage` (every normal text message!), `openOrCreateDirectChat` (without a Spark), `createCall` (every Call!), and `createJoinRequest`. |
| **2** | **CRITICAL** | **Silent error swallowing (`.catch(() => {})`) & missing `firestore.rules` / `firestore.indexes.json`** in repo. | Every failed query (`failed-precondition: requires an index` or permission denied) silently falls back to `localStorage`, making sync look "implemented" while doing nothing. |
| **3** | **CRITICAL** | **Mixed `Timestamp` objects and ISO strings** in `createdAt` / `updatedAt` across `storage.ts`. | `new Date(doc.updatedAt).getTime()` evaluates to `NaN` whenever `updatedAt` is a Firestore `Timestamp`, breaking sorting and merge comparisons. |
| **4** | **CRITICAL** | **Broken Swipe-to-Chat navigation & stale React drag state** in `SparkCard.tsx`, `home/page.tsx`, `sparks/page.tsx`, `chat/page.tsx`. | `openOrCreateDirectChat` does not save to `localStorage`; `router.push("/chat")` omits `?chatId=`; `ChatPage` ignores `?chatId=`; `SparkCard` reads stale `dragX` state on `touchend`/`mouseup` and calls `e.preventDefault()` on passive touch listeners. |
| **5** | **CRITICAL** | **Sparks Connect listener killed immediately on mount** (`connect/page.tsx:86`), **no `connect_requests` Firestore sync**, and **unawaited `openOrCreateDirectChat`** followed by `window.location.href = "/chat"`. | `useEffect` cleanup kills `subscribeCallsRealtime()` right after `session` loads; join requests never sync to creators; messaging from a Call redirects before the write completes. |
| **6** | **HIGH** | **Deleted chats reappear & `localStorage` caches override remote data** (`storage.ts`). | `deleteChat()` sets `status: "deleted"` in Firestore, but chat queries never filter it out; `mergeAndNotify()` preserves deleted Sparks and prefers local `commentsCount` over remote. |

---

## Step 1 — Fix Foundation: Firestore Config, Sanitizer & Normalization

### 1.1 Fix `src/lib/firebase.ts`

Enable `ignoreUndefinedProperties: true` via `initializeFirestore` so Firestore never crashes if an optional property is `undefined`.

```ts
import { initializeApp, getApps, FirebaseApp } from "firebase/app";
import { initializeFirestore, getFirestore, Firestore } from "firebase/firestore";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

let app: FirebaseApp | null = null;
let firestoreInstance: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (!app) {
    const existingApps = getApps();
    app = existingApps.length > 0 ? existingApps[0] : initializeApp(firebaseConfig);
  }
  return app;
}

export function getDb(): Firestore {
  if (!firestoreInstance) {
    try {
      firestoreInstance = initializeFirestore(getFirebaseApp(), {
        ignoreUndefinedProperties: true,
      });
    } catch {
      // Already initialized (e.g., HMR in Next.js dev mode)
      firestoreInstance = getFirestore(getFirebaseApp());
    }
  }
  return firestoreInstance;
}

export const db = getDb();
export const auth = getAuth(getFirebaseApp());
```

### 1.2 Add Shared Helpers at the Top of `src/lib/storage.ts`

Even with `ignoreUndefinedProperties: true`, **always** sanitize objects before calling `setDoc` and **always** normalize Firestore `Timestamp` values to ISO strings on read (and **always** write ISO strings for `createdAt` / `updatedAt` so queries and `localStorage` stay 100% consistent).

```ts
/** Recursively remove keys whose value is `undefined` before Firestore writes. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    // Preserve Firestore Timestamp / Date instances
    if (value instanceof Date || typeof (value as { toDate?: unknown }).toDate === "function") {
      return value;
    }
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

/** Safely convert a Firestore Timestamp, Date, number, or ISO string to an ISO string. */
export function toIsoString(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (typeof val === "string") return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof (val as { toDate?: unknown }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "number") return new Date(val).toISOString();
  return new Date(0).toISOString();
}

/** Normalize an entry number consistently everywhere. */
export function normalizeEntry(entry: string): string {
  return (entry || "").trim().toUpperCase();
}
```

### 1.3 Deploy Required Firestore Composite Indexes (`firestore.indexes.json`)

Create `firestore.indexes.json` at the root of `c:\Sparks Web App\Sparks_Web_App\`:

```json
{
  "indexes": [
    {
      "collectionGroup": "messages",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "chatId", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "ASCENDING" }
      ]
    },
    {
      "collectionGroup": "messages",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "chatId", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "comments",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "sparkId", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "ASCENDING" }
      ]
    },
    {
      "collectionGroup": "notifications",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "recipientEntryNumber", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "DESCENDING" }
      ]
    },
    {
      "collectionGroup": "connect_requests",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "callId", "order": "ASCENDING" },
        { "fieldPath": "createdAt", "order": "ASCENDING" }
      ]
    }
  ],
  "fieldOverrides": []
}
```

Deploy with:
```powershell
npx firebase-tools deploy --only firestore:indexes
```

> **Note:** Until those composite indexes are deployed in the Firebase Console, any query combining `where(...)` + `orderBy(...)` on different fields throws `FirebaseError: The query requires an index`. Clicking the link printed in the browser DevTools console also creates each index directly.

### 1.4 Verify Firestore Security Rules (`firestore.rules`)

Because this app uses custom Entry Number + password-hash auth in `users/{entryNumber}` (and does NOT sign in with Firebase Auth), `request.auth` is `null` in the browser. If your rules check `request.auth != null`, **every single read and write will fail silently**.

Create `firestore.rules` (for development/prototype using your current custom auth — replace with Firebase Auth custom tokens or Anonymous Auth + proper ownership checks before public production launch):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{entryNumber} {
      allow read, write: if true;
    }
    match /posts/{sparkId} {
      allow read, write: if true;
    }
    match /likes/{likeId} {
      allow read, write: if true;
    }
    match /comments/{commentId} {
      allow read, write: if true;
    }
    match /comment_likes/{likeId} {
      allow read, write: if true;
    }
    match /chats/{chatId} {
      allow read, write: if true;
    }
    match /messages/{messageId} {
      allow read, write: if true;
    }
    match /message_reactions/{reactionId} {
      allow read, write: if true;
    }
    match /notifications/{notificationId} {
      allow read, write: if true;
    }
    match /connect_calls/{callId} {
      allow read, write: if true;
    }
    match /connect_requests/{requestId} {
      allow read, write: if true;
    }
  }
}
```

> **Important:** Make sure you remove any silent `.catch(() => {})` calls while debugging so permission or index errors are always visible in DevTools Console.

---

## Step 2 — Fix Sparks Cross-Device Sync

### Exact Bugs Found in `src/lib/storage.ts` & `src/app/(app)/sparks/page.tsx`

1. **Timestamp mismatch (`src/lib/storage.ts:175-176` vs `:241`, `:478`, `:536`, `:634`)**:
   - `addSpark` writes `createdAt` / `updatedAt` as ISO strings.
   - `toggleSparkLike`, `updateSpark`, `addComment`, and `deleteComment` overwrite `updatedAt` with `Timestamp.now()`.
   - When read back, `new Date(s.updatedAt).getTime()` is `NaN`, breaking merge and sort logic.
   - **Fix:** Write `new Date().toISOString()` everywhere for `createdAt` and `updatedAt`, and normalize on read with `toIsoString()`.

2. **Singleton listener leak (`src/lib/storage.ts:305-418`)**:
   - `SPARKS_LISTENERS` stores only the first caller's `cleanup`. If a second component calls `subscribeSparksRealtime(cb2)`, `cb2` is **never called**! And when component 1 unmounts, it kills the listener for everyone.
   - **Fix:** Remove the broken global singleton `Map` guard (or use a proper `Set<callback>` subscriber fan-out). Using a subscriber `Set` is cleanest and keeps only 1 Firestore listener open regardless of how many pages subscribe.

3. **Deleted Sparks come back & remote counts are ignored (`src/lib/storage.ts:332-356`)**:
   - `mergeAndNotify()` preserves every local Spark that is missing from `remoteSparks`, so **deletes never sync across devices**.
   - It uses `local?.commentsCount ?? remote.commentsCount`, so remote comment count updates are overwritten by stale local counts!
   - **Fix:** When the Firestore snapshot arrives (and `!snapshot.metadata.fromCache` or non-empty server data), **remote Firestore is the source of truth**. Replace the local cache with `remoteSparks` directly (optionally preserving only unsynced pending items if you add a `pending` flag).

4. **`src/app/(app)/sparks/page.tsx` never subscribes to real-time updates**:
   - It only reads `loadSparks()` and listens to `sparks:posts-updated`. If another device posts a Spark while the user is on `/sparks`, it never appears.
   - **Fix:** Call `subscribeSparksRealtime(setSparks)` inside `useEffect` (just like `home/page.tsx`).

5. **Replace `updatedAt: Timestamp.now()` in `toggleSparkLike`, `updateSpark`, `addComment`, `deleteComment`**:
   - Change all `Timestamp.now()` writes on `Spark` / `Comment` documents to `new Date().toISOString()`.
   - Wrap all `setDoc()` calls with `stripUndefined(...)`.

### Exact Fixed Code for `subscribeSparksRealtime` in `src/lib/storage.ts`

```ts
const sparkSubscribers = new Set<(sparks: Spark[]) => void>();
let activeSparksUnsub: (() => void) | null = null;

function normalizeSparkDoc(docId: string, data: Record<string, unknown>): Spark {
  return {
    ...(data as Omit<Spark, "id">),
    id: (data.id as string) || docId,
    authorEntryNumber: normalizeEntry((data.authorEntryNumber as string) || ""),
    likes: Array.isArray(data.likes) ? (data.likes as string[]) : [],
    tags: Array.isArray(data.tags) ? (data.tags as string[]) : [],
    mediaUrls: Array.isArray(data.mediaUrls) ? (data.mediaUrls as string[]) : [],
    mediaTypes: Array.isArray(data.mediaTypes) ? (data.mediaTypes as ("image" | "video")[]) : [],
    commentsCount: typeof data.commentsCount === "number" ? data.commentsCount : 0,
    sharesCount: typeof data.sharesCount === "number" ? data.sharesCount : 0,
    savesCount: typeof data.savesCount === "number" ? data.savesCount : 0,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export function subscribeSparksRealtime(onUpdate: (sparks: Spark[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  sparkSubscribers.add(onUpdate);
  seedFirestoreIfNeeded();

  if (!activeSparksUnsub) {
    const postsQuery = query(
      collection(db, "posts"),
      orderBy("createdAt", "desc"),
      limit(100)
    );

    activeSparksUnsub = onSnapshot(
      postsQuery,
      (snapshot) => {
        const remoteSparks: Spark[] = snapshot.docs.map((d) =>
          normalizeSparkDoc(d.id, d.data() as Record<string, unknown>)
        );

        remoteSparks.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        // Remote Firestore is the authoritative source of truth (so deletes & counts sync!)
        if (remoteSparks.length > 0 || !snapshot.metadata.fromCache) {
          try {
            localStorage.setItem("sparks_posts_v1_global", JSON.stringify(remoteSparks));
            window.dispatchEvent(new Event("sparks:posts-updated"));
          } catch {
            // Ignore quota errors
          }
          sparkSubscribers.forEach((cb) => cb(remoteSparks));
        }
      },
      (error) => {
        console.error("[Sparks] Real-time listener error:", error);
        const fallback = loadSparks();
        sparkSubscribers.forEach((cb) => cb(fallback));
      }
    );
  } else {
    // Immediately hydrate late subscribers with current cache
    onUpdate(loadSparks());
  }

  return () => {
    sparkSubscribers.delete(onUpdate);
    if (sparkSubscribers.size === 0 && activeSparksUnsub) {
      activeSparksUnsub();
      activeSparksUnsub = null;
    }
  };
}
```

### Exact Fixed Code for `addSpark` in `src/lib/storage.ts`

```ts
export async function addSpark(
  sparkInput: Omit<
    Spark,
    "id" | "likes" | "commentsCount" | "sharesCount" | "savesCount" | "createdAt" | "updatedAt"
  >
): Promise<Spark> {
  const now = new Date().toISOString();
  const newSpark: Spark = {
    ...sparkInput,
    authorEntryNumber: normalizeEntry(sparkInput.authorEntryNumber),
    id: `spark-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    likes: [],
    commentsCount: 0,
    sharesCount: 0,
    savesCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(doc(db, "posts", newSpark.id), stripUndefined(newSpark));

  if (typeof window !== "undefined") {
    const current = loadSparks().filter((s) => s.id !== newSpark.id);
    localStorage.setItem("sparks_posts_v1_global", JSON.stringify([newSpark, ...current]));
    window.dispatchEvent(new Event("sparks:posts-updated"));
  }

  return newSpark;
}
```

### Update `src/app/(app)/sparks/page.tsx`

Import `subscribeSparksRealtime` from `@/lib/storage` and subscribe inside `useEffect`:

```ts
const unsubSparks = subscribeSparksRealtime((remote) => {
  setSparks(remote);
});
return () => {
  unsubSparks();
  // ...existing cleanup
};
```

---

## Step 3 — Fix Messages & Chats Cross-Device Sync

### Exact Bugs Found

1. **`appendChatMessage` (`src/lib/storage.ts:1088-1106`) crashes on `undefined` fields**:
   - Normal text messages set `mediaUrl: undefined`, `mediaType: undefined`, `sharedSpark: undefined`, `replyTo: undefined`.
   - `setDoc(doc(db, "messages", newMsg.id), newMsg)` throws every single time.
   - **Fix:** Pass `stripUndefined(newMsg)` and normalize `senderEntryNumber`.

2. **`openOrCreateDirectChat` (`src/lib/storage.ts:808-913`)**:
   - Passes `referencedSpark: undefined` when no Spark is attached (throws in `setDoc`).
   - Stores raw (possibly lowercase) `currentUserEntry` / `targetEntry` in `participantNames`, `unreadCount`, and `lastMessage.senderEntryNumber` while `participants` is uppercase.
   - Overwrites `updatedAt` with `Timestamp.now()` instead of ISO string (`line 829`).
   - **Does NOT update local `localStorage` (`saveChatsList`)** after creating/opening a chat, so navigating to `/chat` immediately shows an empty list until Firestore round-trips!
   - **Fix:** Normalize both entry numbers, write ISO strings only, strip `undefined`, and save the chat into `localStorage` immediately before returning.

3. **`deleteChat` (`src/lib/storage.ts:1286-1315`)**:
   - Sets `{ status: "deleted", updatedAt: Timestamp.now() }` in Firestore.
   - Neither `subscribeChatsRealtime` nor `pullChatsFromFirestore` nor `subscribeChatsListFirestore` filters out `status === "deleted"`, so **deleted chats reappear immediately**.
   - **Fix:** Filter `if ((data as { status?: string }).status === "deleted") return;` in **all** chat queries/listeners, and write `updatedAt: new Date().toISOString()` instead of `Timestamp.now()`.

4. **`markChatAsRead` (`src/lib/storage.ts:1168-1216`)**:
   - Builds an unused query (`where("readBy", "array-contains", normalized)`) and **never updates `messages/{id}.readBy`**, so read receipts (`CheckCheck`) never sync to the sender!
   - **Fix:** Query `collection(db, "messages")` with `where("chatId", "==", chatId)`, batch-update messages where `!readBy.includes(normalized)` using `arrayUnion(normalized)`, and reset `unreadCount[normalized] = 0` on the chat doc.

5. **`subscribeChatsRealtime` / `subscribeMessagesRealtime` singleton leak (`src/lib/storage.ts:920-923`, `:1005-1008`)**:
   - Same broken `Map` guard as `subscribeSparksRealtime`!
   - **Fix:** Remove the stale guard or use a proper subscriber `Set`.

6. **`ChatWindow.tsx` (`src/components/Chat/ChatWindow.tsx:134-194`)**:
   - Imports `emitRealtimeEvent` but **never subscribes** to `subscribeChatRealtime`, so typing indicators & cross-tab events are dead.
   - Never notifies parent `onMessagesChange` when new remote messages arrive.
   - Does NOT normalize `currentEntryNumber` / `senderEntryNumber` when checking `isMine` or `readByRecipient`.

7. **`HomePage` never loads/syncs chats (`src/app/(app)/home/page.tsx`)**:
   - When a user logs in on a new device, `localStorage` has no chats, so clicking **Send to** on a Spark shows an empty list!
   - **Fix:** Call `subscribeChatsRealtime(session.entryNumber, () => {})` in `HomePage` (or `AppLayout`) so the current user's chats are always live and cached across every page.

8. **`subscribeChatsListFirestore` (`src/lib/realtime.ts:188`)**:
   - Missing `.trim().toUpperCase()` on `entryNumber`.
   - **Fix:** Normalize `entryNumber` before querying `array-contains`.

### Exact Fixed Code for `openOrCreateDirectChat` (`src/lib/storage.ts`)

```ts
export async function openOrCreateDirectChat(params: {
  currentUserEntry: string;
  currentUserName: string;
  targetEntry: string;
  targetName: string;
  spark?: Spark | SparkPreview;
  initialMessage?: string;
}): Promise<Chat> {
  const me = normalizeEntry(params.currentUserEntry);
  const them = normalizeEntry(params.targetEntry);
  const participants = enforceOneToOneChat([me, them]);
  const chatId = buildOneToOneChatId(participants[0], participants[1]);
  const nowISO = new Date().toISOString();

  const sparkPreview: SparkPreview | undefined = params.spark
    ? {
        id: params.spark.id,
        title: params.spark.title,
        category: params.spark.category,
        authorName: params.spark.authorName,
      }
    : undefined;

  const chatRef = doc(db, "chats", chatId);
  const chatSnap = await getDocFromFirestore(chatRef);

  if (chatSnap.exists()) {
    const raw = chatSnap.data() as Record<string, unknown>;
    const existingChat: Chat = {
      ...(raw as Omit<Chat, "id">),
      id: chatId,
      updatedAt: toIsoString(raw.updatedAt),
      lastMessage: {
        ...(raw.lastMessage as Chat["lastMessage"]),
        timestamp: toIsoString((raw.lastMessage as Chat["lastMessage"])?.timestamp),
      },
    };

    // Reactivate if previously soft-deleted
    if (raw.status === "deleted") {
      await setDoc(chatRef, { status: "active", updatedAt: nowISO }, { merge: true });
    }

    if (params.initialMessage) {
      await appendChatMessage({
        chatId,
        senderEntryNumber: me,
        senderName: params.currentUserName,
        content: params.initialMessage,
        sharedSpark: sparkPreview,
      });
    } else if (
      sparkPreview &&
      (!existingChat.referencedSpark || existingChat.referencedSpark.id !== sparkPreview.id)
    ) {
      existingChat.referencedSpark = sparkPreview;
      existingChat.updatedAt = nowISO;
      await setDoc(
        chatRef,
        stripUndefined({ referencedSpark: sparkPreview, updatedAt: nowISO }),
        { merge: true }
      );
    }

    // Always update local cache immediately so navigation to /chat renders instantly
    const currentChats = loadChats().filter((c) => c.id !== existingChat.id);
    saveChatsList([existingChat, ...currentChats]);
    return existingChat;
  }

  const newChat: Chat = {
    id: chatId,
    participants,
    participantNames: {
      [me]: params.currentUserName,
      [them]: params.targetName,
    },
    participantAvatars: {},
    lastMessage: {
      content: params.initialMessage
        ? sanitizeMessageContent(params.initialMessage)
        : sparkPreview
        ? `Conversation about "${sparkPreview.title}"`
        : "No messages yet",
      senderEntryNumber: params.initialMessage ? me : "",
      timestamp: nowISO,
      readBy: [me],
    },
    unreadCount: {
      [me]: 0,
      [them]: params.initialMessage ? 1 : 0,
    },
    ...(sparkPreview ? { referencedSpark: sparkPreview } : {}),
    updatedAt: nowISO,
  };

  await setDoc(chatRef, stripUndefined({ ...newChat, status: "active" }));

  // Update local cache immediately
  const currentChats = loadChats().filter((c) => c.id !== newChat.id);
  saveChatsList([newChat, ...currentChats]);

  if (params.initialMessage) {
    const firstMsg: Message = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      chatId,
      senderEntryNumber: me,
      senderName: params.currentUserName,
      content: sanitizeMessageContent(params.initialMessage),
      ...(sparkPreview ? { sharedSpark: sparkPreview } : {}),
      readBy: [me],
      createdAt: nowISO,
    };

    await setDoc(doc(db, "messages", firstMsg.id), stripUndefined(firstMsg));
    saveChatMessages(chatId, [firstMsg]);
    emitRealtimeEvent({ type: "message:new", chatId, message: firstMsg });
  }

  return newChat;
}
```

### Exact Fixed Code for `appendChatMessage` (`src/lib/storage.ts`)

Key changes:
- Normalize `senderEntryNumber` with `normalizeEntry()`
- Use `nowISO = new Date().toISOString()` everywhere
- Strip `undefined` before `setDoc()`
- Deduplicate optimistic local update by `id`

```ts
export async function appendChatMessage(params: {
  chatId: string;
  senderEntryNumber: string;
  senderName: string;
  content: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  sharedSpark?: SparkPreview;
  replyTo?: MessageReplyPreview;
}): Promise<Message[]> {
  const { chatId, senderName, content, mediaUrl, mediaType, sharedSpark, replyTo } = params;
  const sender = normalizeEntry(params.senderEntryNumber);

  if (!checkChatRateLimit(chatId)) {
    throw new Error("Rate limit reached (30 messages/minute). Please wait a moment.");
  }

  const cleanContent = sanitizeMessageContent(content);
  if (!cleanContent && !mediaUrl && !sharedSpark) {
    return loadMessages(chatId);
  }

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const nowISO = new Date().toISOString();

  const newMsg: Message = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    chatId,
    senderEntryNumber: sender,
    senderName,
    content: cleanContent,
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(mediaType ? { mediaType } : {}),
    ...(sharedSpark ? { sharedSpark } : {}),
    ...(replyTo ? { replyTo } : {}),
    pending: isOffline,
    readBy: [sender],
    createdAt: nowISO,
  };

  if (!isOffline) {
    await setDoc(doc(db, "messages", newMsg.id), stripUndefined(newMsg));

    const chatRef = doc(db, "chats", chatId);
    const chatSnap = await getDocFromFirestore(chatRef);
    const lastContent =
      cleanContent ||
      (mediaType === "video"
        ? "Sent a video"
        : mediaType === "image"
        ? "Sent an image"
        : sharedSpark
        ? `Shared Spark: ${sharedSpark.title}`
        : "");

    if (chatSnap.exists()) {
      const chat = chatSnap.data() as Chat;
      const recipient = chat.participants.find((p) => normalizeEntry(p) !== sender);
      const unreadCount = { ...(chat.unreadCount || {}) };
      if (recipient) {
        unreadCount[recipient] = (unreadCount[recipient] || 0) + 1;
      }

      await setDoc(
        chatRef,
        stripUndefined({
          status: "active",
          lastMessage: {
            content: lastContent,
            senderEntryNumber: sender,
            timestamp: nowISO,
            readBy: [sender],
          },
          unreadCount,
          updatedAt: nowISO,
        }),
        { merge: true }
      );

      if (recipient) {
        await addNotification({
          type: "message",
          recipientEntryNumber: recipient,
          actorEntryNumber: sender,
          actorName: senderName,
          chatId,
          callTitle: lastContent.slice(0, 80),
          createdAt: nowISO,
          read: false,
        });
      }
    }

    emitRealtimeEvent({ type: "message:new", chatId, message: newMsg });
  } else {
    queueOfflineMessage(newMsg);
  }

  const nextMsgs = mergeMessageLists(loadMessages(chatId), [newMsg]);
  saveChatMessages(chatId, nextMsgs);
  return nextMsgs;
}
```

### Exact Fixed Code for `markChatAsRead` (`src/lib/storage.ts`)

```ts
export async function markChatAsRead(chatId: string, entryNumber: string): Promise<void> {
  const normalized = normalizeEntry(entryNumber);
  try {
    const msgsSnap = await getDocs(
      query(collection(db, "messages"), where("chatId", "==", chatId))
    );
    const batch = writeBatch(db);
    let dirty = false;
    msgsSnap.forEach((d) => {
      const data = d.data() as Partial<Message>;
      const readBy = Array.isArray(data.readBy) ? data.readBy : [];
      if (!readBy.includes(normalized)) {
        batch.update(d.ref, { readBy: arrayUnion(normalized) });
        dirty = true;
      }
    });
    if (dirty) await batch.commit();

    const chatRef = doc(db, "chats", chatId);
    const chatSnap = await getDocFromFirestore(chatRef);
    if (chatSnap.exists()) {
      const chat = chatSnap.data() as Chat;
      const lastReadBy = Array.isArray(chat.lastMessage?.readBy) ? chat.lastMessage.readBy : [];
      if ((chat.unreadCount?.[normalized] || 0) > 0 || !lastReadBy.includes(normalized)) {
        await setDoc(
          chatRef,
          stripUndefined({
            unreadCount: { ...(chat.unreadCount || {}), [normalized]: 0 },
            lastMessage: {
              ...chat.lastMessage,
              readBy: lastReadBy.includes(normalized) ? lastReadBy : [...lastReadBy, normalized],
            },
          }),
          { merge: true }
        );
      }
    }

    emitRealtimeEvent({ type: "message:read", chatId, readBy: normalized });
  } catch (err) {
    console.error("[Chat] Failed to mark as read:", err);
  }
}
```

### Filter Out Soft-Deleted Chats in `subscribeChatsRealtime` & `pullChatsFromFirestore`

In both functions (`src/lib/storage.ts:939-943` and `:1767-1771`):

```ts
snapshot.forEach((d) => {
  const data = d.data() as Record<string, unknown>;
  if (!data || !Array.isArray(data.participants)) return;
  if (data.status === "deleted") return; // <-- Filter out soft-deleted chats
  remoteChats.push({
    ...(data as Omit<Chat, "id">),
    id: (data.id as string) || d.id,
    updatedAt: toIsoString(data.updatedAt),
  });
});
```

And in `deleteChat` (`src/lib/storage.ts:1291-1294`), write `updatedAt: new Date().toISOString()` instead of `Timestamp.now()`.

### Subscribe to `subscribeChatsRealtime` Directly in `src/app/(app)/chat/page.tsx`

Stop chaining `subscribeChatsListFirestore` → `pullChatsFromFirestore` (which triggers N+1 reads on every change). Use `subscribeChatsRealtime` directly, and read `snapshot.docs` straight into state:

```ts
const unsub = subscribeChatsRealtime(entryNumber, () => {
  if (mountedRef.current) {
    setChats(loadChats());
    setLoading(false);
    setSyncing(false);
  }
});
```

### Subscribe to Typing / Realtime Events in `src/components/Chat/ChatWindow.tsx`

Add `subscribeChatRealtime` inside `ChatWindow`'s `useEffect` (so typing indicators and cross-tab events work again):

```ts
import { emitRealtimeEvent, subscribeChatRealtime } from "@/lib/realtime";

// Inside useEffect:
const unsubRT = subscribeChatRealtime({
  chatId: chat.id,
  entryNumber: currentEntryNumber,
  onEvent: (event) => {
    if (!mounted) return;
    if (event.type === "typing:start" && event.entryNumber !== currentEntryNumber) {
      setTypingUser(event.name);
      if (remoteTypingClearTimer.current) clearTimeout(remoteTypingClearTimer.current);
      remoteTypingClearTimer.current = setTimeout(() => setTypingUser(null), 3000);
    } else if (event.type === "typing:stop" && event.entryNumber !== currentEntryNumber) {
      setTypingUser(null);
    } else if (event.type === "message:new") {
      setMessages((prev) => mergeMessageLists(prev, [event.message]));
      onMessagesChange?.();
    }
  },
});

// Cleanup:
unsubRT();
```

---

## Step 4 — Fix Swipe-to-Chat Not Opening

There are **4 separate bugs** causing swipe-to-chat (and the "Chat" button) to fail:

### Bug 4.1: `SparkCard.tsx:206-257` — Stale `dragX` state + passive `e.preventDefault()`

In `SparkCard.tsx`:
- `handleTouchStart` and `handleTouchMove` call `e.preventDefault()` on passive React synthetic touch listeners, breaking scrolling & firing browser warnings.
- `endDrag()` reads `dragX` from React **state** instead of a `ref`. On a fast swipe, React has not flushed `setDragX(delta)` before `touchend`/`mouseup` fires, so `dragX` is still `0` and `onSwipeToChat(spark)` **never runs**.
- Vertical scroll gestures accidentally trigger horizontal drag when `deltaY > deltaX`.

**Exact Fix in `src/components/Sparks/SparkCard.tsx`:**

```ts
const dragStartX = useRef<number | null>(null);
const dragStartY = useRef<number | null>(null);
const currentDragX = useRef(0);
const isHorizontalSwipe = useRef<boolean | null>(null);

const startDrag = (clientX: number, clientY = 0) => {
  if (!swipeEnabled) return;
  if (hoverTimer.current) clearTimeout(hoverTimer.current);
  dragStartX.current = clientX;
  dragStartY.current = clientY;
  currentDragX.current = 0;
  isHorizontalSwipe.current = null;
  didDrag.current = false;
};

const moveDrag = (clientX: number, clientY = 0) => {
  if (!swipeEnabled || dragStartX.current === null || dragStartY.current === null) return;
  const deltaX = clientX - dragStartX.current;
  const deltaY = clientY - dragStartY.current;

  // Lock axis after 8px so vertical scrolling never triggers swipe-to-chat
  if (isHorizontalSwipe.current === null && (Math.abs(deltaX) > 8 || Math.abs(deltaY) > 8)) {
    isHorizontalSwipe.current = Math.abs(deltaX) > Math.abs(deltaY);
  }
  if (!isHorizontalSwipe.current) return;

  didDrag.current = true;
  const clamped = deltaX > 0 ? Math.min(deltaX, 104) : Math.max(deltaX, -80);
  currentDragX.current = clamped;
  setDragX(clamped);
};

const endDrag = () => {
  const finalX = currentDragX.current;
  dragStartX.current = null;
  dragStartY.current = null;
  currentDragX.current = 0;
  isHorizontalSwipe.current = null;
  setDragX(0);

  if (!swipeEnabled) return;

  if (finalX > 64) {
    onSwipeToChat(spark);
  } else if (finalX < -52) {
    onSave(spark.id);
    setSaved((prev) => !prev);
  }
};

const handleTouchStart = (e: React.TouchEvent) => {
  if (!swipeEnabled) return;
  startDrag(e.touches[0].clientX, e.touches[0].clientY);
};

const handleTouchMove = (e: React.TouchEvent) => {
  if (!swipeEnabled) return;
  moveDrag(e.touches[0].clientX, e.touches[0].clientY);
};

const handleTouchEnd = () => {
  if (!swipeEnabled) return;
  endDrag();
};
```

Also add `style={{ transform: dragX ? \`translateX(${dragX}px)\` : undefined, touchAction: "pan-y" }}` on the `<article>` element in `SparkCard.tsx`!

### Bug 4.2: `home/page.tsx:89-101` & `sparks/page.tsx:85-97` — Missing `?chatId=` & no error handling

Replace `handleSwipeToChat` in **both** `src/app/(app)/home/page.tsx` and `src/app/(app)/sparks/page.tsx`:

```ts
const handleSwipeToChat = useCallback(
  async (spark: Spark) => {
    if (!session) return;
    if (normalizeEntry(spark.authorEntryNumber) === normalizeEntry(session.entryNumber)) {
      return; // Cannot DM yourself
    }
    try {
      const chat = await startOrOpenSparkChat({
        currentUserEntry: session.entryNumber,
        currentUserName: session.name,
        spark,
      });
      setChats((prev) => [chat, ...prev.filter((c) => c.id !== chat.id)]);
      router.push(`/chat?chatId=${encodeURIComponent(chat.id)}`);
    } catch (err) {
      console.error("[SwipeToChat] Failed to open chat:", err);
      toast.error(err instanceof Error ? err.message : "Could not open chat. Please try again.");
    }
  },
  [session, router]
);
```

### Bug 4.3: `src/app/(app)/chat/page.tsx` — Never reads `?chatId=` from URL

Import `useSearchParams` in `src/app/(app)/chat/page.tsx` and auto-select the chat when `?chatId=` is present:

```ts
import { useRouter, useSearchParams } from "next/navigation";

// Inside ChatPage:
const searchParams = useSearchParams();
const chatIdParam = searchParams?.get("chatId");

useEffect(() => {
  if (!chatIdParam) return;
  setSelectedChatId(chatIdParam);
  setIsExpanded(true);
  // Ensure list includes the newly opened chat immediately
  setChats(loadChats());
}, [chatIdParam]);
```

> **Next.js Note:** Because `useSearchParams()` is used inside a client page, wrap `<ChatPageContent />` in `<Suspense>` inside `src/app/(app)/chat/page.tsx` if required by Next.js 16 build.

---

## Step 5 — Fix Sparks Connect Not Showing Up / Not Syncing

### Exact Bugs Found

1. **`src/app/(app)/connect/page.tsx:86` kills the real-time listener immediately after mount!**
   - Effect 1 sets `unsubCallsRef.current = subscribeCallsRealtime(...)` and calls `setSession(s)`.
   - Effect 2 has `[refreshCalls, session]` as deps and calls `unsubCallsRef.current()` in its **cleanup**.
   - As soon as `session` loads (1 render later!), Effect 2 cleans up and **unsubscribes `connect_calls` permanently**.
   - **Fix:** Move `unsubCallsRef.current()` into **Effect 1's** cleanup (same `useEffect` that creates it)!

2. **`src/lib/connect-storage.ts:112-129` crashes on `undefined` fields & swallows errors**:
   - `CreateCallForm.tsx:145-169` sets ~10 optional fields to `undefined`.
   - `syncCallToFirestore` and `syncRequestToFirestore` pass raw objects to `setDoc(...)` and hide failures with `.catch(() => {})`.
   - **Fix:** Use `stripUndefined()` from `storage.ts` and log errors with `console.error(...)`!

3. **`connect-storage.ts` has NO Firestore sync for `connect_requests` at all**:
   - Join requests sent from Device B are saved to Device B's `localStorage` only — Device A (the Call creator) **never receives them**!
   - **Fix:** Add `pullRequestsFromFirestore()` and `subscribeRequestsRealtime()` to `src/lib/connect-storage.ts`, and call them in `connect/page.tsx` and `CallDetail.tsx`.

4. **`connect/page.tsx` ignores `#my-calls` and `#my-requests` URL hashes**:
   - Add inside `useEffect`:
     ```ts
     const hash = window.location.hash.replace("#", "");
     if (hash === "my-calls" || hash === "my-requests" || hash === "browse") {
       setTab(hash);
     }
     ```

5. **`connect-storage.ts:470` and `CallDetail.tsx:191-212` do NOT `await openOrCreateDirectChat()`**:
   - In `CallDetail.tsx`, `window.location.href = "/chat"` aborts the in-flight Firestore write before it completes!
   - **Fix:** Make `handleMessageCreator` and `handleMessageParticipant` `async`, `await openOrCreateDirectChat(...)`, and use `router.push(\`/chat?chatId=${encodeURIComponent(chat.id)}\`)`.

6. **`processExpiredCalls()` (`src/lib/connect-storage.ts:548-632`) never syncs expired status to Firestore**:
   - Call `syncCallToFirestore(updatedCall)` for every call modified inside `processExpiredCalls()`.

7. **`pullCallsFromFirestore()` (`src/lib/connect-storage.ts:144`) returns early when snapshot is empty**:
   - On a fresh device, `if (!snap || snap.empty) return loadCalls();` is fine, EXCEPT when all calls are deleted remotely it leaves stale local calls. Only fall back on `if (!snap)` (timeout/error).

### Exact Fixed Code to Add to `src/lib/connect-storage.ts`

```ts
import { stripUndefined, toIsoString } from "./storage";

export async function syncCallToFirestore(call: Call): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  try {
    await setDoc(doc(db, CALLS_COLLECTION, call.id), stripUndefined(call), { merge: true });
  } catch (err) {
    console.error("[Connect] Failed to sync call to Firestore:", err);
  }
}

export async function syncRequestToFirestore(request: JoinRequest): Promise<void> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  try {
    await setDoc(doc(db, REQUESTS_COLLECTION, request.id), stripUndefined(request), {
      merge: true,
    });
  } catch (err) {
    console.error("[Connect] Failed to sync request to Firestore:", err);
  }
}

export function subscribeCallsRealtime(onUpdate: (calls: Call[]) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const callsQuery = query(
    collection(db, CALLS_COLLECTION),
    orderBy("createdAt", "desc"),
    limit(100)
  );
  return onSnapshot(
    callsQuery,
    (snapshot) => {
      const remoteCalls: Call[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as Omit<Call, "id">),
          id: (data.id as string) || d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      saveAllCalls(remoteCalls);
      onUpdate(loadActiveCalls());
    },
    (err) => {
      console.error("[Connect] Calls listener error:", err);
      onUpdate(loadActiveCalls());
    }
  );
}

export function subscribeRequestsRealtime(onUpdate: (requests: JoinRequest[]) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const reqQuery = query(collection(db, REQUESTS_COLLECTION), limit(200));
  return onSnapshot(
    reqQuery,
    (snapshot) => {
      const remoteReqs: JoinRequest[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as Omit<JoinRequest, "id">),
          id: (data.id as string) || d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      saveAllRequests(remoteReqs);
      onUpdate(remoteReqs);
    },
    (err) => {
      console.error("[Connect] Requests listener error:", err);
      onUpdate(loadAllRequests());
    }
  );
}
```

### Exact Fixed `useEffect` in `src/app/(app)/connect/page.tsx`

Separate the Firestore listener lifecycle (mounted ONCE) from the periodic expiry sweep:

```ts
useEffect(() => {
  const s = getSession();
  if (!s) {
    router.replace("/");
    return;
  }
  setSession(s);

  const hash = window.location.hash.replace("#", "");
  if (hash === "my-calls" || hash === "my-requests" || hash === "browse") {
    setTab(hash);
  }

  processExpiredCalls();
  setCalls(loadActiveCalls());
  setMyRequests(loadRequestsByRequester(s.entryNumber));

  const unsubCalls = subscribeCallsRealtime((active) => {
    setCalls(active);
  });
  const unsubReqs = subscribeRequestsRealtime(() => {
    setMyRequests(loadRequestsByRequester(s.entryNumber));
  });

  return () => {
    unsubCalls();
    unsubReqs();
  };
}, [router]);
```

And **remove** `unsubCallsRef.current()` from the second `useEffect`!

---

## Step 6 — End-to-End Verification Checklist

After applying the fixes above and deploying `firestore.rules` + `firestore.indexes.json`:

1. **Build check:** Run `npx tsc --noEmit` and `npm run build` in `c:\Sparks Web App\Sparks_Web_App` — zero TypeScript or build errors.
2. **Two-device / two-browser test (e.g., Chrome + Edge or Desktop + Phone):**
   - **Sparks Sync:** Create a Spark on Browser A (User 1). Within 1–2 seconds, confirm it appears on Browser B (User 2) on both `/home` and `/sparks`. Like & comment on Browser B; confirm counts update on Browser A. Delete on Browser A; confirm it disappears on Browser B.
   - **Swipe-to-Chat:** On Browser A (mobile & desktop), swipe right on User 2's Spark (or click **Chat**). Confirm it navigates to `/chat?chatId=...` with the chat **open immediately**.
   - **Messages Sync:** Send a text message from User 1 on Browser A. Confirm it appears live on User 2's Browser B with zero console errors. Reply from Browser B; confirm User 1 sees the reply AND double-check read receipts sync. Delete the chat on Browser A; confirm it does not reappear on refresh.
   - **Sparks Connect Sync:** Create a Call on Browser A. Confirm it shows up live on Browser B's `/connect` page (even after refresh). Click **Request to Join** on Browser B; confirm the pending request shows up live in Browser A's **My Calls** and **Notifications**. Accept on Browser A; confirm the **Message** button opens `/chat?chatId=...` and syncs properly.
