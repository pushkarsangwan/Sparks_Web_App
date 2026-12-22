# Hierarchy Summary — Operator / Admin / User Roles

Status document for the three-tier permission system. Written mid-implementation.
**Nothing has been committed or pushed** (per instruction: do not push to GitHub until told).

Repo: `C:\Sparks Web App\Sparks_Web_App` (Next.js 16.5 + React 19 + Firebase Firestore, client-only, no backend)

---

## 1. The spec being implemented

| Power | Operator | Admin | User |
|---|---|---|---|
| Post sparks / calls, like, comment, chat | yes | yes | yes |
| Edit **own** spark/call | yes | yes | yes |
| Edit **anyone's** spark/call | yes, silently | yes, author **is notified** | no |
| "edited by admin" label under edited post | no | **yes** | — |
| Delete **any** spark / call | yes, silently | **needs operator approval** | no |
| Delete any user account | yes | no | no |
| Read any account's chats, without them knowing | yes | no | no |
| Promote / demote anyone to/from admin | yes | no | no |
| Ban / remove access to an account | yes | no | no |
| Own posts rendered light-yellow (~50% opacity) | — | — | — |
| 👑 **Developer** badge on profile page | yes | no | no |

**Operator bootstrap entry numbers:** `2026MEB1637` (not yet created — gets operator the instant it registers) and `2026ABC0001` (existing).

**UI constraint from the user:** keep the UI essentially identical for all three tiers. The only visible additions are (a) the Edit button appearing on *every* spark for admins/operators, and (b) the operator-specific bits. No redesign.

---

## 2. Decisions made (and one open question)

1. **Where roles live.** Two layers:
   - A hard-coded allow-list `BOOTSTRAP_OPERATOR_ENTRIES` in `src/lib/auth.ts:26` — this is the *only* way the first operator can come into existence, and it can never be demoted/banned/deleted (prevents bricking the app).
   - `users/<entry>.role` in Firestore as the runtime source of truth for everyone else, so promote/demote follows the account across devices.
   - `resolveRole(entry, storedRole)` (auth.ts:39) is the single funnel: bootstrap list wins, otherwise the stored value, and anything unrecognisable falls back to `'user'`. Every gate calls it — no code path trusts a raw stored string.

2. **Why not localStorage-only.** Roles stored only in localStorage would be trivially editable by any user in devtools, granting themselves operator. The Firestore `role` field plus the bootstrap check is the strongest thing available without a backend. **This is still client-side trust** — see §6.

3. **Admin delete = request, not action.** "Deleting any spark requires permission from the operator" is implemented as a `moderation_requests` Firestore collection. An admin submits a request; nothing is deleted until an operator approves it. Rejection is also possible and notifies the admin.

4. **Operator silence.** `deleteSpark` (storage.ts:498) already creates *no* notification at all, so operator deletes are silent for free. Operator edits stay silent by explicitly skipping the notification branch. Only the admin-edit path notifies.

5. **OPEN QUESTION — `2026ABC0001` cannot be registered.** `validateEntryNumberStrict` (auth.ts:~215) requires chars 5–6 to be a real department code (CS, AI, ME, …) and char 7 to be B/M/S/Z. `AB` is not a valid department code and the 7th char `C` is not a valid program letter, so that entry number is **rejected by the signup form** — it cannot exist as a normally-created account. It is also not in the seed data (`SEED_SPARKS` uses 2023–2025 entries).
   The implementation handles this by hard-coding it into the bootstrap list, so *if* a `users/2026ABC0001` document exists (created by you directly in the Firebase console) it resolves to operator, and a local account with that entry number logs in with operator rights.
   **→ Please confirm one of:** (a) you will create `2026ABC0001` manually in the Firebase console, (b) relax the validator to allow it, or (c) the number was a placeholder and you'll give me the real one.

---

## 3. DONE

### 3.1 `src/types/index.ts`

- `UserRole = 'user' | 'admin' | 'operator'` — line 1
- `User.role?: UserRole` — line 10
- `Spark.editedBy?: string` (entry number of the moderator) and `Spark.editedByRole?: UserRole` — lines 32–34
- `Session.role?: UserRole` — line 139
- `Notification.type` extended with `'spark-edited' | 'deletion-request' | 'deletion-approved' | 'account-banned'` — line 96
- `Notification.moderationId?: string` — line 107
- `DeletionRequest` interface (targetType/targetId/author/requester/reason/status/…) — line 116

### 3.2 `src/lib/auth.ts` — all role logic now lives here

Constants + resolution:
- `BOOTSTRAP_OPERATOR_ENTRIES` — line 26
- `isBootstrapOperator(entry)` — line 29
- `resolveRole(entry, storedRole)` — line 39
- `normalizeRole(role)` — line 46

Access-control ("remove access") store, key `sparks_blocked_entries_v1`:
- `getBlockedEntries()` — line 62
- `isEntryBlocked(entry)` — line 72 (bootstrap operators can never be locked out)
- `setEntryBlocked(entry, blocked)` — line 80 — writes `users/<entry>.banned`, updates the local account record, and **kills the live session immediately** if the blocked account is the one signed in on that device

Role queries used by every UI gate:
- `getCurrentUserRole()` — line 113 (session value cross-checked against the account store, never trusted raw)
- `isOperator(entryOrRole?)` — line 121
- `isModerator(entryOrRole?)` — line 128 (admin **or** operator)
- `isOperatorAuthor(entry)` — line 142 (drives the yellow "Developer" card styling)
- `canEditAnyPost(actorRole, ownerEntry, actorEntry)` — line 150
- `canDeleteAnyPost(actorRole, ownerEntry, actorEntry) → { allowed, needsApproval }` — line 160 (`needsApproval: true` is the admin case)

Operator management actions (each re-checks that the actor really is an operator, and refuses to demote/ban/delete bootstrap operators):
- `setUserRole(target, role, actor)` — line 184
- `setUserBanned(target, banned, actor)` — line 221
- `deleteUserAccount(target, actor)` — line 245 — deletes `users/<entry>` plus that user's `posts`, `comments` and `notifications`, then drops the local account record

Wiring the role through the existing auth data flow (all edited, not just added):
- `StoredAccount` gained `role?: UserRole` and `banned?: boolean`
- `getRemoteUserData()` return type gained `role` / `banned`; it now also returns `coverUrl` and `bio` (they were being dropped by the projection), and resolves `role` through `resolveRole`
- `createSession()` — assigns the bootstrap role at registration time and includes `role` in both the local session and the Firestore upsert, so `2026MEB1637` becomes operator the moment it is created
- `loginReturningUser()` — restructured: the cloud read result is now retained (`remoteData`) instead of being discarded, so an existing local account **picks up role changes, bans and profile edits made on another device**; throws a "This account has been suspended by an operator…" error before any session is written; resolves the role; mirrors a non-`user` role back to Firestore (fixes the entry numbers whose docs predate this feature); puts `role` on the session
- `PublicProfile` gained `role?: UserRole`
- `getAllPublicProfiles()`, `getPublicProfile()`, `fetchRemoteProfile()`, `updateUserProfile()` cache-refresh, and `syncAccountToCloud()` all resolve and carry the role. `getPublicProfile()` now also synthesises an operator profile for a bootstrap entry that has never been seen locally, so another device can still tell `2026MEB1637` is the developer
- `subscribeUserRealtime()` — reads `role` (and `banned`) from the snapshot, caches the resolved role, syncs it into the stored account **and into the live session via `updateSession`**, and calls `clearSession()` if the account got banned while signed in. This is what makes a promote/demote take effect on the other device without re-logging in.

### 3.7 Verification so far

No build/typecheck run yet on the changes — the code has been written but not compiled. See §5 item 0.

---

## 4. LEFT TO DO

Ordered so each step unblocks the next.

### A. `src/lib/storage.ts` — the permission core (highest priority)

1. **`updateSpark`** — signature at line 527, gate at **line 540**: `if (spark.authorEntryNumber !== editorEntryNumber) throw …`. Replace with `canEditAnyPost` / `getCurrentUserRole()`. Must additionally:
   - write `editedBy: editorEntryNumber` and `editedByRole` **only when the editor is not the author** (a self-edit must not gain an "edited by admin" tag)
   - after a successful write, `addNotification({ type: 'spark-edited', recipientEntryNumber: spark.authorEntryNumber, … })` **only when `editedByRole === 'admin'`** — operator edits stay silent
   - note both call sites already pass `currentEntryNumber` / `session.entryNumber` as the 3rd arg, so the minimal change is adding an optional 4th arg (`editorRole`) rather than re-deriving it inside storage.ts — but deriving it inside storage.ts with `getCurrentUserRole()` is safer because it is one place. Pick one and apply consistently.
2. **`deleteSpark`** — line 498. Currently has **no author or role check whatsoever**; add the `canDeleteAnyPost` guard. Operator deletes stay silent (no notification code exists today, so just don't add any).
3. **Real-time sync of the new fields** — `normalizeSparkDoc` at line 355 spreads `data`, so `editedBy` survives, but the **change-detection block at lines 444–451** only compares `likes.length`, `commentsCount`, `sharesCount`, `title`, `body`, `category`. A moderator edit that changes only `editedBy` will be judged "no changes" and never reach other devices — the exact bug class recorded in memory [[spark-edit-sync-fix]]. Add `local.editedBy !== remote.editedBy` to that comparison.
4. **New moderation section** (add near the notifications block, ~line 1460+):
   - `requestSparkDeletion(sparkId, reason)` → writes `moderation_requests/<id>` with `status: 'pending'`, and notifies **all operators**
   - `loadDeletionRequests()` / `subscribeDeletionRequests(onUpdate)` — operator console feed
   - `resolveDeletionRequest(id, 'approved' | 'rejected', actor)` → approve: call `deleteSpark` (silent) + notify the requesting admin with `deletion-approved`; reject: update status only + notify
   - `getOperatorEntries()` — query `users` where `role == 'operator'`, unioned with `BOOTSTRAP_OPERATOR_ENTRIES`, needed to know who to notify

### B. `src/types/index.ts` — Call parity

Add `authorRole?: UserRole`, `editedBy?: string`, `editedByRole?: UserRole` to `Call` (interface at line ~203) so call cards can render the developer tint without an extra profile lookup.

### C. `src/lib/connect-storage.ts` — same rules for Calls

- `createCall` (line 320) — stamp `authorRole` from `getCurrentUserRole()`
- `updateCall` (line 341) — no permission check today; add `canEditAnyPost`, set `editedBy`/`editedByRole`, notify the author on admin edits
- `deleteCall` (line 357) — no permission check today; add `canDeleteAnyPost`; admin path → `requestDeletion('call', …)`
- `canMessageInCall` (line 465) — leave as-is. The operator's read-chats power must **not** go through this function (see G below), otherwise opening a chat would write `readBy` and tip them off.

### D. `src/components/Sparks/SparkCard.tsx` — the main visible surface

- **line 287** `const isOwnSpark = spark.authorEntryNumber === currentEntryNumber;` → add beside it: `const role = getCurrentUserRole()`, `canEdit = canEditAnyPost(role, spark.authorEntryNumber, currentEntryNumber)`, `deleteDecision = canDeleteAnyPost(…)`, `isDeveloperPost = isOperatorAuthor(spark.authorEntryNumber)`
- **lines 429 and 641** — change both `{isOwnSpark && (<Edit …/>)}` to `{canEdit && …}`. This is the "give the edit option to the admin for every spark" requirement. Two separate copies: expanded overlay (429) and collapsed card (641).
- **Developer card styling** — the collapsed `<article>` is **line 528** and the expanded panel is **lines 312–316**. Per spec, light-yellow at ~50% opacity. Use the existing theme variable style (`bg-[var(--spark-gold)]/50` or an inline `rgba()`), not a new hardcoded hex, so it survives the light/dark theme slider.
- **"edited by admin" note** — small muted text after the body: expanded view at **line 370** (`<SparkContentView body={spark.body} />`) and collapsed preview at **lines 578–583**. Render only when `spark.editedBy && spark.editedByRole === 'admin'`.
- **Delete / request-deletion affordance** — to honour "keep the UI the same", put this **inside the existing edit modal footer** (buttons at lines 807–845) instead of adding a toolbar icon. Operator → "Delete spark"; admin on someone else's post → "Request deletion from operator".
- **edit modal save handler, line 830** — already passes `currentEntryNumber`; the error copy at line 835 ("You can only edit your own Sparks.") must change since that is no longer the rule.
- `Chat` button gates at **lines 445 and 657** use `!isOwnSpark` — leave alone, that is unrelated to roles.

### E. `src/app/(app)/sparks/[sparkId]/page.tsx` — detail page (duplicate of D)

- **line 166** `isOwnSpark` → role-aware
- **line 329** edit button gate → `canEdit`
- **line 182** `updateSpark(..., session.entryNumber)` — role now handled inside storage.ts
- **line 191** error string "You can only edit your own Sparks." → reword
- **line 251** body → add the "edited by admin" line after it
- developer tint for this page's container too (root div at line 207)
- this page has no delete at all today; operator delete lives in the edit modal footer to match D

### F. `src/app/(app)/profile/page.tsx` — crown + delete-any-spark

- **👑 Developer on the profile page** — identity block at **lines 493–497** (`{user.name}` / entry number). Add a `👑 Developer` chip when the *viewed* user resolves to operator (`getPublicProfile(entry)?.role === 'operator'`). Spec says "on the operator's account profile page", so show it on their profile for everyone, not just to themselves.
- **line 625** `{isOwnProfile && (<button … Trash2 …/>)}` → allow operators to delete any spark from any profile; admins get "Request deletion". `handleDeleteSpark` is at line 222.
- operator console entry point — see H.

### G. Operator "read any chat, no notification" (new capability, must be stealthy)

The existing chat open path calls `markChatAsRead(chatId, entryNumber)` (storage.ts line 1260), which writes `readBy` on every message and updates the other user's `unreadCount` — **that would visibly notify the other person.** So the operator viewer needs its own read-only path:
- `loadChatsForEntry(entry)` / `loadAllChatsForModeration()` in storage.ts — bypass the `participants array-contains <me>` filter used by `loadChats`/`subscribeChatsRealtime` (lines 845 / 1008)
- a **read-only** message view: reuse `subscribeMessagesRealtime` (line 1095) for data but **never call `markChatAsRead`**, and never render the composer in `src/components/Chat/ChatWindow.tsx` (its `handleSend` is at ~line 230)
- entry UI lives in the operator console (H), not in `src/app/(app)/chat/page.tsx`

### H. Operator console — proposed placement: inside the existing Settings modal

`src/components/Settings/SettingsModal.tsx:50` renders `<SettingsSection />`. Add a second, role-gated section that only mounts when `getCurrentUserRole() === 'operator'`. This satisfies "keep the UI the same" — nothing new appears for users/admins, and no new route or nav item is needed. Sections:
1. **People** — list accounts (from `getAllPublicProfiles()`), per row: promote→admin / demote→user / ban / unban / delete account (calls the auth.ts functions from §3.2)
2. **Deletion requests** — pending admin requests with Approve / Reject (`resolveDeletionRequest`)
3. **Chat viewer** — pick any user, read their conversations read-only (G)
`SettingsSection.tsx` is the styling reference for the rows.

### I. `src/app/(app)/notifications/page.tsx` — will render blank for new types

Three lookup sites switch on `notification.type` and have no case for the four new types:
- `getIconForType` — line 172
- `getIconColor` — line 195
- the text/label ternary chain — **lines 287–305**
- navigation-on-click chain — **lines 58–70** (a `spark-edited` notification must route to `/sparks/<sparkId>`; `deletion-request` must route to the operator console)
Add cases for `spark-edited`, `deletion-request`, `deletion-approved`, `account-banned`, plus copy that names the moderator's role.

### J. `src/components/Connect/*` + connect page — call parity

- `src/components/Connect/CallCard.tsx` — `isCreator` at **line 88**, author label at line 159, `<article>` at line 98: add the developer tint for operator-authored calls
- `src/app/(app)/connect/page.tsx` — **lines 138–141**: the "my-calls" tab is built from `loadCallsByAuthor(session.entryNumber)`, so an operator cannot reach other people's calls from it. Either widen that list for moderators or (better, less UI change) put call moderation actions in `CallDetail`. `MyCallCard` edit/delete buttons are at lines 500–518; `handleDeleteCall` at line 165 uses raw `confirm()`
- `src/components/Connect/CallDetail.tsx` — `isCreator` at **line 98**, `showRoom` at 111, `canMessageInCall` guard at **line 189**: add operator edit/delete + admin request-deletion
- `src/components/Connect/CreateCallForm.tsx` — `editingCallId` path must accept a moderator editing someone else's call and stamp `editedBy`

### K. Auth entry guard — `src/components/Auth/EntryForm.tsx`

- `loginReturningUser` already throws the suspension error; make sure the form surfaces it rather than swallowing it
- **block re-registration of a banned entry number**: `createSession` currently throws `EntryAlreadyRegisteredError` when a doc exists, but if an operator deletes an account the doc is gone — add an `isEntryBlocked()` / banned check so a deleted-then-banned entry cannot simply sign up again

### L. Firestore rules, indexes, seed data

- `firestore.rules` — currently **every collection is `allow read, write: if true`** (users, posts, comments, chats, messages, notifications, connect_calls, connect_requests). Add `moderation_requests`. Real enforcement is impossible client-side without Firebase Auth (this app has no auth provider — passwords are localStorage/SHA-256 only), so rules remain advisory; consider at minimum `allow update: if` guarding `role`/`banned` writes so a casual user cannot hand themselves operator via the console. **Needs your call** — see §6.
- `firestore.indexes.json` — add composite index if the moderation-requests query needs one (`status` + `createdAt`)
- `src/lib/constants.ts` `SEED_SPARKS` (line 125) — seeded docs have no `role`, fine; optionally give one seed author `editedBy` to smoke-test the badge

### M. Memory files

Add `hierarchy-roles.md` to `C:\Users\98120\.claude\projects\C--Sparks-Web-App\memory\` and a pointer line in `MEMORY.md`, following the existing format (Problem / Root Cause / Solution / Files Changed). Link it from [[profile-sync-fix]] since the realtime role sync reuses `subscribeUserRealtime`.

---

## 5. Suggested order to finish

0. **Run `npx tsc --noEmit` / `npm run build`** on what's already written — none of §3 has been compiled yet.
1. A (storage.ts gates + moderation functions) — everything else calls into this
2. B + C (types + connect-storage)
3. D + E (spark surfaces — the visible "edit on every spark" requirement lands here)
4. I (notifications, otherwise admin edits notify into a blank row)
5. F + G + H (crown, stealth chat viewer, console)
6. J (calls)
7. K + L (entry guard, rules/indexes)
8. M (memory) + full manual test: operator edit → author sees nothing; admin edit → author notified + "edited by admin" visible on a second device; admin delete → operator approves → post gone

---

## 6. Known limitations worth stating out loud

- **No real authorization layer.** The app authenticates with a password hash kept in localStorage and has no Firebase Auth. Firestore rules are `allow … if true`. So roles are enforced in the UI and in `src/lib/auth.ts` — a user who edits their own `users/<entry>.role` document directly in Firestore can grant themselves admin. Tightening `firestore.rules` for the `role`/`banned` fields is the cheapest mitigation available without building a backend; tell me if you want that attempted.
- **"Read any chat without notifying" is only reliable while the operator stays out of the normal chat UI** — hence the separate read-only path in G. If the operator opens a chat through the ordinary Chat tab, `markChatAsRead` fires and the other user sees it.
- **`2026ABC0001` still cannot be registered through the signup form** (validator rejects it) — see decision §2.5, needs your answer.
- Deleting a user account (auth.ts:245) removes their posts/comments/notifications, but not Firestore Storage objects under `profiles/<entry>/` or their chat documents. Say the word and I'll extend it.
