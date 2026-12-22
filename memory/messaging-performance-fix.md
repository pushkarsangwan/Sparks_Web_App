---
name: messaging-performance-fix
description: Optimized messaging performance with batch operations and improved real-time sync
metadata:
  type: project
---

# Messaging Performance Fix

## Problem
Messaging was slow and messages took too long to send/receive even with only 2 users online. The `markChatAsRead` function used individual updates instead of batch operations, and `subscribeChatsRealtime` had issues with deleted chats.

## Solution
Optimized messaging with batch operations, fixed chat subscriber pattern, and improved real-time listeners.

## Files Modified
- `src/lib/storage.ts` - Optimized `markChatAsRead()` with batch operations
- `src/lib/storage.ts` - Fixed `subscribeChatsRealtime()` to use Firestore as source of truth
- `src/components/Chat/ChatWindow.tsx` - Removed unnecessary delay before navigation
- `firestore.indexes.json` - Added composite indexes for messages and chats

## Key Changes
1. `markChatAsRead()` now uses single batch operation for all messages + chat update
2. `subscribeChatsRealtime()` properly filters soft-deleted chats and syncs from Firestore
3. `subscribeSparksRealtime()` simplified to always trust Firestore updates
4. Added Firestore composite indexes:
   - messages: chatId + createdAt
   - chats: participants + updatedAt
   - posts: authorEntryNumber + createdAt
   - connect_requests: callId + createdAt
   - comments: sparkId + createdAt
   - notifications: recipientEntryNumber + createdAt

## Why:
Instagram/WhatsApp use batch writes and efficient listeners for message sync. The previous implementation had O(n) Firestore operations for marking messages read and was not using proper indexing.

## How to Apply:
Deploy the new composite indexes in Firebase Console or run:
```
npx firebase-tools deploy --only firestore:indexes
```