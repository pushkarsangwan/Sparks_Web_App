# Sparks Web App — Detailed Issue Analysis & Implementation Plan

**Date:** December 18, 2026  
**Status:** Comprehensive Action Plan Ready 

---

## Executive Summary

This document outlines the exact architectural findings, file references, and step-by-step code modifications required to resolve all reported bugs and implement the requested features in the Sparks Web App.

---

## 1. Multi-Device Login & Cloud Account Sync (Issue #1)

### 1.1 Problem & Root Cause
Currently, user accounts and passwords are isolated inside browser `localStorage` (`sparks_accounts`), leading to separate or missing accounts when logging in from different devices. 

### 1.2 Solution (Option A: Fast Cloud Verification via Firestore)
1. **Cloud Account Verification:** Query Firestore `users/<entryNumber>` upon entry submission with a fast timeout (e.g., 1.5s race) to check if the entry number is already registered globally.
2. **Password Verification Hash:** Store a securely hashed password or verification token in the user's Firestore document so returning users on new devices can authenticate against the cloud registry.
3. **Local Cache & Sync:** Upon successful cloud login, automatically mirror session and account data to local storage so subsequent sessions are instant.

### 1.3 Exact Files & Changes
- **`src/lib/auth.ts`:**
  - Update `getRemoteAccount(entryNumber)` to verify cloud registration and password hash.
  - Update `createSession` and `loginReturningUser` to sync credentials with Firestore `users/<entryNumber>` securely.
- **`src/components/Auth/EntryForm.tsx`:**
  - Implement async entry number pre-check on input blur/change with a fast debounce and visual indicator.

---

## 2. Homepage Dark Gold UI & Long Post Scrolling (Issue #2)

### 2.1 Problem & Root Cause
- The current landing page does not match reference image `1.png`.
- Expanded long spark posts get cut off because containers lack vertical scrolling.
- First-time vs returning user options need explicit toggle buttons on the landing card.

### 2.2 Exact Files & Changes
- **`src/app/page.tsx` & `src/components/Auth/EntryForm.tsx`:**
  - Implement the dark background with top-corner sparkle effects.
  - Add the centered rounded-square logo placeholder (`/sparks-logo.png`), bold orange-gold title "Sparks", and subtitle "Where projects begin."
  - Style input placeholders to match `1.png`: `< name here >`, `< Entry Number here >`, and `< Password here >`.
  - Add explicit **[New User]** and **[Returning User]** tabs at the top of the entry form.
- **`src/components/Sparks/SparkCard.tsx` & `src/app/(app)/sparks/[sparkId]/page.tsx`:**
  - Wrap expanded card bodies and detail views in `max-h-[65vh] overflow-y-auto pr-2` to guarantee smooth vertical scrolling for long posts.

---

## 3. Sparks Connect Accept/Ignore Notifications (Issue #3)

### 3.1 Problem & Root Cause
Accepting or ignoring join requests leaves stale notification cards in the UI because component state does not instantly prune handled items or invalidate queries.

### 3.2 Exact Files & Changes
- **`src/app/(app)/notifications/page.tsx` & `src/components/Connect/CallDetail.tsx`:**
  - Implement immediate optimistic state removal when Accept or Ignore is clicked.
  - Disable buttons instantly upon click (`isProcessing` state) to prevent duplicate submissions.
- **`src/lib/connect-storage.ts`:**
  - Ensure `updateJoinRequest` thoroughly calls `deleteNotificationByRequestId` and dispatches `sparks:connect-requests-updated` and `sparks:notifications-updated`.

---

## 4. Messaging Architecture & Sync Across Devices/Accounts (New Issue #1)

### 4.1 Problem & Root Cause
Chats (Sparks Chat and Sparks Connect Chat) do not synchronize across devices or across duplicate local accounts because messages and chats are stored solely in per-user local storage keys (`sparks_chats_v1_<entry>` and `sparks_messages_v1_<entry>`) with incomplete Firestore listeners.

### 4.2 Exact Files & Changes
- **`src/lib/storage.ts`:**
  - Ensure `pullChatsFromFirestore` and `pullMessagesFromFirestore` run automatically on chat page mount and session restoration.
  - Implement real-time Firestore `onSnapshot` listeners for `chats` and `messages` collections where `participants` array contains the current user's entry number.
  - Ensure all sent messages immediately sync to Firestore (`syncChatToFirestore`) and broadcast across tabs via `emitRealtimeEvent`.

---

## 5. Global Sparks / Posts Synchronization Across Devices (New Issue #2)

### 5.1 Problem & Root Cause
New spark posts are saved only to local storage (`sparks_posts_v1_global`) and are not globally visible on other devices until manual sync triggers.

### 5.2 Exact Files & Changes
- **`src/lib/storage.ts`:**
  - Ensure `addSpark`, `toggleSparkLike`, and `updateSpark` immediately write to Firestore collection `posts` via `syncSparkToFirestore`.
  - On `HomePage` load (`src/app/(app)/home/page.tsx`), call `pullSparksFromFirestore()` and set up a real-time Firestore listener (`onSnapshot`) on the `posts` collection so new posts from any device appear instantly.

---

## 6. Settings: Replace Magnifier with Swipe Action Toggle (New Issue #3)

### 6.1 Problem & Root Cause
The settings modal contains a screen magnifier option that needs to be removed and replaced with a toggle slider for left/right swiping (save and chat actions on spark cards).

### 6.2 Exact Files & Changes
- **`src/lib/settings.ts`:**
  - Remove `screenMagnifier` setting field.
  - Add `swipeActionsEnabled: boolean` (default `true`) to `AppSettings`.
- **`src/components/Settings/SettingsModal.tsx` & `ThemeSlider.tsx`:**
  - Remove the Screen Magnifier UI control.
  - Add a toggle switch / slider for "Enable Left/Right Swipe Actions on Sparks (Save & Chat)".
- **`src/components/Sparks/SparkCard.tsx`:**
  - Respect `swipeActionsEnabled` setting before attaching touch/drag handlers for swipe-to-chat and swipe-to-save.

---

## 7. Strict Entry Number Validation Rules (New Issue #4)

### 7.1 Problem & Root Cause
Entry numbers currently have basic length checks but do not enforce the exact 11-character institutional format:
- **Digits 1–4:** Entry year (e.g., `2025`).
- **Digits 5–6:** Department / Academic Unit code from the official list (`CS`, `AI`, `ME`, `CH`, `CE`, `ES`, `EP`, `DA`, `EE`, `IC`, `MM`, `BM`, `CY`, `HS`, `MA`, `PH`, `AIDE`, etc.).
- **Digit 7:** Program letter (`B` for B.Tech, `M` for M.Tech, `S` for M.Sc/B.Sc, `Z` for Ph.D).
- **Digits 8–11:** Unique 4-digit roll number.

### 7.2 Exact Files & Changes
- **`src/lib/auth.ts` (`validateEntryForm`):**
  - Implement a rigorous regex / validation parser for entry numbers:
    `^\d{4}(CS|AI|ME|CH|CE|ES|EP|DA|EE|IC|MM|BM|CY|HS|MA|PH|AIDE)[BMSZ]\d{4}$` (case-insensitive for letters).
  - Provide clear inline error messages if department codes or program letters are invalid.
