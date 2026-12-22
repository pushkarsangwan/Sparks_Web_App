---
name: spark-name-sync-fix
description: Real-time display name changes sync to Firestore for user's sparks and chats
metadata:
  type: project
---

# Spark Display Name Sync Fix

## Problem
When a user changed their display name, their posted sparks' authorName and their name on other users' profile cards in chat windows were not updated until refresh.

## Solution
Added `syncPostsAuthorProfileToFirestore()` function that syncs name/avatar changes to all user's posts in Firestore.

## Files Modified
- `src/lib/auth.ts` - Added `syncPostsAuthorProfileToFirestore()` and integrated into `updateUserProfile()`
- `src/lib/storage.ts` - Enhanced `propagateUserProfileChange()` to also sync to Firestore
- `firestore.indexes.json` - Added composite index for posts by authorEntryNumber

## Key Changes
1. New `syncPostsAuthorProfileToFirestore()` function uses batch writes for efficiency
2. Updated `updateUserProfile()` to call the sync function after local/cache updates
3. Added Firestore composite index: `posts` collection by `authorEntryNumber` ASC, `createdAt` DESC

## Why: 
Users expect their profile updates to propagate immediately to their existing content. Without this fix, a name change would only update the user's own session, leaving stale names on all their sparks viewed by others.

## How to Apply:
Deploy the new composite index in Firebase Console or run:
```
npx firebase-tools deploy --only firestore:indexes
```