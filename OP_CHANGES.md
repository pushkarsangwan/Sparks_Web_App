# Operator Hierarchy Features - Implementation Plan

## Status: NOT YET IMPLEMENTED (Current Task)

This document captures the planned implementation of the three missing operator features after the role-based hierarchy push was completed.

---

## Features to Implement

### 1. Operator Console - User Management Panel
**Location:** Settings modal (inside `SettingsModal.tsx:50`)

Add a role-gated section when `getCurrentUserRole() === 'operator'`:

#### Section: "People" / "User Management"
- List all registered users from `getAllPublicProfiles()`
- Per-row actions: **Promote → Admin**, **Demote → User**, **Ban**, **Unban**, **Delete Account**

#### UI Design (inline with existing SettingsSection pattern):
```tsx
<SettingsSection title="People">
  {getAllPublicProfiles().map((user, entry) => (
    <div key={entry} className="flex items-center justify-between py-2">
      <div>
        <span className="font-medium text-[var(--fg)]">{user.name}</span>
        <span className="text-xs text-[var(--fg-muted)] ml-2">{entry}</span>
      </div>
      <div className="flex items-center gap-2">
        {/* Role indication */}
        {user.role === 'operator' && < crown className="w-4 h-4 text-[var(--spark-gold)]" />}
        
        {/* Action buttons */}
        {user.role !== 'operator' && (
          <>
            {user.role !== 'admin' && (
              <button 
                onClick={() => promoteToAdmin(entry)}
                className="text-xs text-[var(--spark-text)] hover:underline"
              >
                Promote to Admin
              </button>
            )}
            {user.role === 'admin' && (
              <button 
                onClick={() => demoteToUser(entry)}
                className="text-xs text-[var(--fg-muted)] hover:underline"
              >
                Demote to User
              </button>
            )}
          </>
        )}
        
        {isOperatorAuthor(entry) ? null : (
          <>
            {user.banned ? (
              <button 
                onClick={() => setEntryBlocked(entry, false)}
                className="text-xs text-[var(--success)] hover:underline"
              >
                Unban
              </button>
            ) : (
              <button 
                onClick={() => setEntryBlocked(entry, true)}
                className="text-xs text-[var(--error)] hover:underline"
              >
                Ban
              </button>
            )}
            <button 
              onClick={() => deleteUserAccount(entry)}
              className="text-xs text-[var(--error)] hover:underline"
            >
              Delete
            </button>
          </>
        )}
      </div>
    </div>
  ))}
</SettingsSection>
```

### 2. Admin Notification on Promote
When a user is promoted to admin, they should receive a notification:
- Type: `account-banned` or new `role-changed` type
- Recipient: the admin user
- Content: "{name} has been promoted to Admin role by an operator"

---

## Code Changes Required

### A. `src/components/Settings/SettingsModal.tsx`
- Import: `getCurrentUserRole` from auth
- Add role check: only render People section when `getCurrentUserRole() === 'operator'`
- Import: `getAllPublicProfiles`, `setUserRole`, `setUserBanned`, `deleteUserAccount` from auth

### B. `src/components/Settings/SettingsSection.tsx` (reference)
- Copy styling pattern from existing SettingsSection.tsx

### C. `src/types/index.ts` (optional)
- Add new notification type `role-changed` for role change notifications

### D. `src/lib/storage.ts` (notifications)
- `setUserBanned` already exists - notifies via `isEntryBlocked`
- `deleteUserAccount` already exists in auth.ts
- Need to add notification when user is promoted to admin

---

## Files Modified After Push
See commit `c00830a` - the role-based hierarchy implementation was pushed to:
https://github.com/pushkarsangwan/Sparks_Web_App

The existing auth functions in `auth.ts`:
- `setUserRole(targetEntry, role, actorEntry)` - promotes/demotes users
- `setUserBanned(targetEntry, banned, actorEntry)` - bans/unbans users  
- `deleteUserAccount(targetEntry, actorEntry)` - deletes accounts

---

## Next Steps
1. Implement the operator console in SettingsModal.tsx
2. Add role-changed notification type
3. Add notification when user promoted to admin
4. Fix developer crown on operator's own profile page
5. Verify typecheck passes: `npx tsc --noEmit`