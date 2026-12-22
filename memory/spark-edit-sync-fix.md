---
name: spark-edit-sync-fix
description: Real-time spark edit synchronization across devices
metadata:
  type: project
---

# Spark Edit Sync Fix

## Problem
Expired calls were visible on other devices until page refresh. The real-time listener had issues with the Spark subscriber pattern and change detection was skipping updates.

## Solution
Simplified `subscribeSparksRealtime()` to always update from Firestore when changes are detected. Added proper expired call handling in `subscribeCallsRealtime()`.

## Files Modified
- `src/lib/storage.ts` - Streamlined `subscribeSparksRealtime()` subscriber pattern
- `src/lib/connect-storage.ts` - Fixed `subscribeCallsRealtime()` to properly filter expired calls
- `src/lib/connect-storage.ts` - Enhanced `processExpiredCalls()` to sync expired status to Firestore
- `firestore.indexes.json` - Added composite index for posts by authorEntryNumber

## Key Changes
1. Removed complex change detection that was skipping legitimate updates
2. Now always updates local cache and dispatches events from Firestore snapshots
3. `subscribeCallsRealtime()` now auto-expires calls on receive based on `expiresAt`
4. `processExpiredCalls()` now properly syncs cancelled requests to Firestore

## Why:
For a platform expecting 2000 daily users, real-time sync is critical. The previous implementation had race conditions and overly complex logic that caused updates to be missed.

## How to Apply:
Deploy the new composite index in Firebase Console or run:
```
npx firebase-tools deploy --only firestore:indexes
```