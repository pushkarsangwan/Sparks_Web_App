# Sparks Web App — Complete 7-Issue Analysis, Root Causes & Implementation Blueprint

**Date:** December 18, 2026  
**Status:** Deep Analysis Completed & Documented

---

## Executive Summary

This document serves as the master engineering reference for the seven specific bugs and feature requests in the Sparks Web App. It details the deep root-cause analysis for each issue, specifies the exact files involved, and outlines the robust code modifications required to resolve them permanently.

---

## Issue 1: Multi-Device Login & Entry Number Identity
* **Problem:** Logging in with an entry number on Device A and later on Device B was treated as a separate account or first-time registration rather than recognizing the returning user.
* **Root Cause:** Account credentials and passwords were stored exclusively in browser `localStorage` (`sparks_accounts`), which is sandboxed per device. Firestore only stored public profile metadata without secure password verification hashes.
* **Solution Architecture (Option A):**
  1. **Cloud Account Registry:** Store salted SHA-256 password verification hashes in Firestore (`users/<entryNumber>`).
  2. **Fast Cloud Verification:** Query Firestore during entry submission with a 1.5s timeout. If the entry number exists remotely, prompt for the password, verify against the cloud hash, and securely link the local device session.
* **Exact Files & Changes:**
  - `src/lib/auth.ts`: Add `hashPassword`, `verifyPassword`, and update `createSession` & `loginReturningUser` to sync password hashes and verify across devices.
  - `src/components/Auth/EntryForm.tsx`: Implement real-time entry number lookup and debounced cloud check (`checkEntryNumberCloud`).

---

## Issue 2: Homepage UI Redesign & Long Post Scrolling
* **Problem:** The hosted homepage UI diverged from reference image `1.png`, and long spark posts got cut off in expanded views without a scrollbar.
* **Root Cause:** Lack of the dark golden background styling, corner star glow elements, rounded-square logo placeholder, and explicit **New User** / **Returning User** tabs. Expanded modal views lacked bounded maximum height and vertical scrolling.
* **Solution Architecture:**
  1. **Reference UI Match (`1.png`):** Update `src/app/page.tsx` and `EntryForm.tsx` to include dark background, corner sparkle effects, centered rounded-square logo (`/sparks-logo.png`), bold orange-gold title "Sparks", subtitle "Where projects begin.", and clear **New User** / **Returning User** tabs.
  2. **Smooth Vertical Scrolling:** Wrap expanded spark card bodies and detail views (`SparkCard.tsx`, `sparkId/page.tsx`) in `max-h-[65vh] overflow-y-auto pr-2`.
* **Exact Files & Changes:**
  - `src/app/page.tsx`: Implement dark background and star glow animations.
  - `src/components/Auth/EntryForm.tsx`: Add New/Returning user toggle tabs and input placeholders (`< name here >`, `< Entry Number here >`, `< Password here >`).
  - `src/components/Sparks/SparkCard.tsx` & `src/app/(app)/sparks/[sparkId]/page.tsx`: Add scrollable wrappers (`max-h-[65vh] overflow-y-auto`).

---

## Issue 3: Sparks Connect Notification Bar (Accept/Ignore Persistence Bug)
* **Problem:** Clicking Accept or Ignore on join requests left notification cards and action bars visible, allowing duplicate clicks on the same request.
* **Root Cause:** State synchronization lag between `localStorage` updates and React component state arrays (`requests` / `notifications`).
* **Solution Architecture:**
  1. **Optimistic UI Pruning:** Immediately filter out handled join requests from local state upon button click.
  2. **Button Locking:** Introduce `isProcessing` state to disable Accept/Ignore buttons instantly during execution.
  3. **Event Dispatches:** Ensure `updateJoinRequest` reliably triggers `deleteNotificationByRequestId` and dispatches `sparks:connect-requests-updated` and `sparks:notifications-updated`.
* **Exact Files & Changes:**
  - `src/components/Connect/CallDetail.tsx`: Add processing locks and immediate state refresh.
  - `src/app/(app)/notifications/page.tsx`: Force notification list re-render upon action.
  - `src/lib/connect-storage.ts`: Clean up notifications and dispatch sync events.

---

## Issue 4: Messaging Architecture & Sync Across Devices/Accounts
* **Problem:** Chats (Sparks Chat and Sparks Connect Chat) did not synchronize across devices or accounts because messages were siloed in per-user local storage keys without real-time listeners.
* **Root Cause:** Absence of persistent Firestore `onSnapshot` listeners for `chats` and `messages` collections.
* **Solution Architecture:**
  1. **Real-Time Snapshot Listeners:** Hook up `subscribeChatsRealtime` and `subscribeMessagesRealtime` using Firestore `onSnapshot` where the `participants` array contains the user's entry number.
  2. **Smart Message Merging:** Merge remote and local message arrays by ID and timestamp (`mergeMessageLists`).
* **Exact Files & Changes:**
  - `src/lib/storage.ts`: Implement `subscribeChatsRealtime` and `subscribeMessagesRealtime`.
  - `src/app/(app)/chat/page.tsx` & `connect/page.tsx`: Initialize real-time subscriptions on mount.

---

## Issue 5: Global Sparks / Posts Synchronization Across Devices
* **Problem:** New spark posts appeared only on the author's device and required manual reloads or didn't sync globally.
* **Root Cause:** Posts were saved only to local storage (`sparks_posts_v1_global`) without a persistent real-time Firestore feed listener.
* **Solution Architecture:**
  1. **Immediate Cloud Write:** Ensure `addSpark` and `updateSpark` synchronously invoke `syncSparkToFirestore`.
  2. **Real-Time Feed Subscription:** Implement `subscribeSparksRealtime` in `storage.ts` and attach it in `HomePage` (`home/page.tsx`) to render incoming posts from other devices instantly.
* **Exact Files & Changes:**
  - `src/lib/storage.ts`: Implement `subscribeSparksRealtime`.
  - `src/app/(app)/home/page.tsx`: Register spark subscription on mount.

---

## Issue 6: Settings: Replace Magnifier with Swipe Action Toggle
* **Problem:** The settings modal contained a screen magnifier option instead of a toggle for left/right swipe actions on spark cards.
* **Root Cause:** Outdated settings state model.
* **Solution Architecture:**
  1. Remove `screenMagnifier` from `AppSettings`.
  2. Add `swipeActionsEnabled: boolean` (default `true`).
  3. Update settings UI to display a toggle slider for **"Enable Left/Right Swipe Actions on Sparks (Save & Chat)"**.
  4. Ensure `SparkCard.tsx` checks `swipeActionsEnabled` before enabling touch/drag swipe handlers.
* **Exact Files & Changes:**
  - `src/lib/settings.ts`: Update `AppSettings` interface and defaults.
  - `src/components/Settings/SettingsSection.tsx`: Replace magnifier toggle with swipe actions toggle.
  - `src/components/Sparks/SparkCard.tsx`: Respect `swipeActionsEnabled`.

---

## Issue 7: Strict Institutional Entry Number Validation Rules
* **Problem:** Entry number validation was too permissive and did not enforce the exact 11-character format specified by the institution.
* **Root Cause:** Basic length checks were used instead of parsing the year, department code, program letter, and roll number segments.
* **Solution Architecture:**
  1. **Strict Regex / Segment Validation (`validateEntryNumberStrict`):**
     - **Digits 1–4:** Enrollment year (e.g., `2025`).
     - **Digits 5–6:** Department code from official list (`CS`, `AI`, `ME`, `CH`, `CE`, `ES`, `EP`, `DA`, `EE`, `IC`, `MM`, `BM`, `CY`, `HS`, `MA`, `PH`).
     - **Digit 7:** Program letter (`B` for B.Tech, `M` for M.Tech, `S` for M.Sc/B.Sc, `Z` for Ph.D).
     - **Digits 8–11:** Unique 4-digit roll number (`0000`–`9999`).
  2. **Real-Time Error Feedback:** Trigger validation on every keystroke in `EntryForm.tsx`.
* **Exact Files & Changes:**
  - `src/lib/auth.ts`: Implement `validateEntryNumberStrict`.
  - `src/components/Auth/EntryForm.tsx`: Wire strict validation into real-time input handlers.
