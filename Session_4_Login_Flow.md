# CampusLoop - Session 4: Login Flow & Password Security

## Overview

This session implements the password-based login flow. Users don't need traditional authorization or email registration — just a password for session security.

## Password Flow

### First-Time Login
1. User enters Name + Entry Number on entry screen
2. **Password setup** → Create a password (min 6 chars)
3. Password stored securely in `localStorage` (NOT sent to server — client-only trust model)
4. Session created: `{ name, entryNumber, password, joinedAt }`
5. Redirect to Home tab

### Subsequent Logins
1. User lands on entry screen → sees "Welcome back" + entry number auto-filled
2. **Password required** → Password field shown
3. Password validated against stored `localStorage` value
4. If match → Session restored → Redirect to Home tab
5. If mismatch → Show error "Incorrect password" → Allow retry

### Password Security Model

| Aspect | Details |
|--------|---------|
| Storage | `localStorage` only (client-side) |
| Transmission | None — never sent to server |
| Validation | Client-side comparison |
| Min length | 6 characters |
| Max length | 128 characters |
| Reset | Clear `localStorage` → Return to first-time flow |
| No email recovery | No password reset via email |

### Entry Screen (Updated)

```
┌─────────────────────────────────────────────────────────────┐
│                                                             │
│                    ┌─────────────────────────┐              │
│                    │     [CampusLoop Logo]   │              │
│                    │                         │              │
│                    │   Welcome to CampusLoop │              │
│                    │                         │              │
│                    │  ┌───────────────────┐  │
│                    │  │ Your Name         │  │              │
│                    │  ├───────────────────┤  │              │
│                    │  │                   │  │              │
│                    │  └───────────────────┘  │              │
│                    │                         │              │
│                    │  ┌───────────────────┐  │              │
│                    │  │ Entry Number      │  │              │
│                    │  ├───────────────────┤  │              │
│                    │  │                   │  │              │
│                    │  └───────────────────┘  │              │
│                    │                         │              │
│                    │  ┌───────────────────┐  │              │
│                    │  │ Password          │  │ ← Only if returning user
│                    │  ├───────────────────┤  │              │
│                    │  │                   │  │              │
│                    │  └───────────────────┘  │              │
│                    │                         │              │
│                    │  [ Enter CampusLoop ]   │              │
│                    │                         │              │
│                    └─────────────────────────┘              │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Returning User Detection

- Check `localStorage` for existing session: `{ entryNumber, password }`
- If found → Show entry number pre-filled + password field
- If not found → Show empty entry screen (first-time flow)

### Password Validation

```javascript
// Password rules
- Min: 6 characters
- Max: 128 characters
- No special character requirements (keep it simple for students)
- Case-sensitive
- Stored in localStorage as plain text (client-only trust model)
```

### Logout / Session Clear

- Tap "Log Out" in Profile → Clear `localStorage` → Return to entry screen
- "Forgot Password" → Clear `localStorage` → Return to first-time flow

## File Structure (Modified)

```
campusloop/
├── src/
│   ├── app/
│   │   ├── (app)/
│   │   │   ├── layout.tsx           # Root layout
│   │   │   ├── page.tsx             # Entry screen (with password logic)
│   │   │   └── ...
│   ├── components/
│   │   ├── Auth/
│   │   │   ├── EntryForm.tsx        # Entry screen with password logic
│   │   │   ├── PasswordSetup.tsx    # First-time password creation
│   │   │   └── PasswordInput.tsx    # Password input with toggle visibility
│   ├── lib/
│   │   ├── auth.ts                  # Session management, password validation
│   │   └── storage.ts               # localStorage helpers
│   └── types/
│       └── auth.ts                  # Session types
└── .env.local
```

## Technical Requirements

### Session Management (localStorage)

```javascript
// Session object structure
session = {
  name: string,
  entryNumber: string,
  password: string,      // Stored in localStorage (client-only)
  joinedAt: timestamp,
  lastLogin: timestamp   // Updated on each successful login
}
```

### Auth Library (`src/lib/auth.ts`)

Functions:
- `createSession(name, entryNumber, password)` → Store in localStorage
- `getSession()` → Retrieve session from localStorage
- `validatePassword(password)` → Compare with stored password
- `clearSession()` → Remove session from localStorage
- `isFirstTimeUser()` → Check if session exists in localStorage

### Entry Form Logic

```typescript
// Entry form flow
if (isFirstTimeUser()) {
  // Show empty entry screen
  // On submit: createSession(name, entryNumber, password)
} else {
  // Show welcome back + pre-filled entry number + password field
  // On submit: validatePassword(password) → redirect
}
```

## Implementation Tasks

| ID | Task | Description |
|----|------|-------------|
| 1 | Session management | createSession, getSession, validatePassword, clearSession |
| 2 | EntryForm component | Entry screen with password logic (first-time vs returning) |
| 3 | PasswordSetup component | First-time password creation with validation |
| 4 | PasswordInput component | Password input with toggle visibility |
| 5 | Returning user detection | Check localStorage for existing session |
| 6 | Logout flow | Clear localStorage, return to entry screen |
| 7 | Password reset | Clear localStorage, return to first-time flow |

## Acceptance Criteria for Session 4

| # | Feature | Expected |
|---|---------|----------|
| 1 | First-time | Entry screen shows name + entry number + password setup |
| 2 | Returning | Entry number pre-filled, password field shown |
| 3 | Valid password | Session restored, redirect to Home tab |
| 4 | Invalid password | Error "Incorrect password", allow retry |
| 5 | Password storage | Stored in localStorage only, not sent to server |
| 6 | Logout | Clears localStorage, returns to entry screen |
| 7 | Password reset | Clears localStorage, returns to first-time flow |
| 8 | Min length | 6 characters enforced |
| 9 | Max length | 128 characters enforced |

---

*Complete all acceptance criteria before moving to Session 5.*