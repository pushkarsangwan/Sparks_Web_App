# Firestore Sync Issues - Fix Plan

## Issues to Fix

### 1. **Expired Calls Still Visible Until Refresh** (Connect page)
**Root Cause**: `processExpiredCalls()` in `connect-storage.ts` updates local state but doesn't sync to Firestore. The real-time listener picks up stale data from Firestore.

**Fix**: 
- Update `processExpiredCalls()` to call `syncCallToFirestore()` for every call modified
- Ensure real-time listener properly filters expired calls

### 2. **Display Name Changes Not Reflected on Spark Cards / Chat Windows**
**Root Cause**: `propagateUserProfileChange()` in `storage.ts` only updates localStorage cache, not Firestore. The authorName in sparks/chats comes from the local cache which doesn't sync the name change to Firestore documents.

**Fix**:
- Create a function to update all user's sparks in Firestore when name changes
- Update `updateUserProfile()` in `auth.ts` to also sync authorName to all user's sparks in Firestore
- Add real-time listener for user profile changes to update local cache

### 3. **Messaging Slowness & Message Send Delays**
**Root Causes**:
- `subscribeChatsRealtime` has broken singleton Map guard (same issue as Sparks had)
- Missing Firestore composite indexes for messages/chats queries
- `markChatAsRead` doesn't properly update message readBy array
- No optimistic UI for message sending
- Chat list subscription creates N+1 queries

**Fixes**:
- Fix `subscribeChatsRealtime` to use proper subscriber Set pattern
- Deploy required Firestore composite indexes
- Optimize `appendChatMessage` with better batching
- Fix `markChatAsRead` to properly update all messages
- Add proper indexing for chat queries

---

## Files to Modify

1. **`src/lib/connect-storage.ts`** - Fix `processExpiredCalls()` to sync to Firestore
2. **`src/lib/storage.ts`** - Add function to propagate name changes to user's sparks in Firestore
3. **`src/lib/auth.ts`** - Update `updateUserProfile()` to sync name to Firestore sparks
4. **`src/lib/storage.ts`** - Fix `subscribeChatsRealtime` subscriber pattern
5. **`src/lib/storage.ts`** - Fix `markChatAsRead` to properly update messages
6. **`src/lib/storage.ts`** - Optimize `appendChatMessage` 
7. **`src/app/(app)/connect/page.tsx`** - Fix listener cleanup issue
8. **`firestore.indexes.json`** - Create required composite indexes
9. **`firestore.rules`** - Ensure permissive rules for development

---

## Implementation Order

1. First: Fix the foundational Firestore config (indexes, rules)
2. Second: Fix expired calls sync (Connect)
3. Third: Fix display name propagation to Sparks/Chats
4. Fourth: Fix messaging performance (chats, messages)
5. Fifth: Test all fixes with multi-device verification