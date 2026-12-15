# Sparks - Session 1: Foundation & Core Architecture

## Overview

A college social app with no-authentication entry (name + entry number), featuring:
- Instagram/YouTube-style feed with Sparks (posts)
- Real-time chat with swipe-to-chat functionality
- No traditional login (password only on first access)
- Spark section for idea articulation with templates
- 9-10 category system for post classification

## Entry Flow (Unchanged)

### Single Screen Entry
1. User lands on entry screen with two fields:
   - **Name**: Free text (max 40 chars)
   - **Entry Number**: Alphanumeric (8-15 chars, college-issued)
2. "Enter Sparks" button (full-width, accent color)
3. On submit:
   - Validate both fields non-empty
   - Create/update `users/{entryNumber}` document (upsert)
   - Store session in `localStorage`: `{ name, entryNumber, joinedAt }`
   - Redirect to **Home** tab

## Design System (Extended)

### Color Palette (Dark Mode Primary)
| Token | Hex | Usage |
|-------|-----|-------|
| `--bg` | `#0A0A0A` | App background |
| `--bg-elevated` | `#121212` | Cards, sheets, modals |
| `--surface` | `#1A1A1A` | Input bars, secondary cards |
| `--fg` | `#FFFFFF` | Primary text |
| `--fg-secondary` | `#B3B3B3` | Secondary text |
| `--fg-muted` | `#737373` | Placeholders, disabled |
| `--accent` | `#FF2D75` | **Primary actions, likes, accents** (Instagram pink) |
| `--accent-dim` | `#FF2D7526` | Pressed states, backgrounds |
| `--accent-secondary` | `#00D4AA` | **Chat, online indicator, success** (teal) |
| `--border` | `#2A2A2A` | Dividers, borders |
| `--border-focus` | `#FF2D75` | Focus rings |
| `--error` | `#FF453A` | Errors, destructive actions |
| `--warning` | `#FF9F0A` | Warnings, reconnecting |
| `--success` | `#30D158` | Success, connected |

### Typography
| Role | Font | Size/Weight |
|------|------|-------------|
| Display/Brand | **Space Grotesk** (variable 400–700) | 1.5rem/600 (nav), 2rem/700 (hero) |
| Headline | **Space Grotesk** | 1.125rem/600 (post author), 1rem/500 (UI headers) |
| Body | **DM Sans** (variable 400–600) | 1rem/400 (captions, comments, chat) |
| Caption/Small | **DM Sans** | 0.875rem/400 (timestamps, counts) |
| Mono/Code | **JetBrains Mono** (variable) | 0.875rem/400 (entry numbers, timestamps) |

### Spacing (4px base)
`--space-1: 4px` `--space-2: 8px` `--space-3: 12px` `--space-4: 16px` `--space-5: 20px` `--space-6: 24px` `--space-8: 32px` `--space-10: 40px` `--space-12: 48px`

### Border Radius
`--radius-sm: 8px` (inputs, buttons) `--radius-md: 12px` (cards, sheets) `--radius-lg: 16px` (modals, bottom sheets) `--radius-full: 9999px` (avatars, pills)

### Layout (Mobile ≤ 640px)

```
┌─────────────────────────────────────────────────────────────┐
│  Status Bar (safe area)                                     │
├─────────────────────────────────────────────────────────────┤
│  [TAB CONTENT]                                              │  ← flex:1, overflow:auto
│                                                             │
├─────────────────────────────────────────────────────────────┤
│  [🏠] [💬] [➕ Create] [🔔] [👤]                            │  ← Fixed bottom nav
│   Home  Explore   Create    Notif  Profile                  │
└─────────────────────────────────────────────────────────────┘
```

### Bottom Navigation (Mobile)
- **Home**: Feed (Home tab)
- **Chat Section**: Direct messages (Chat Section tab)
- **Sparks Section**: Posts (Sparks Section tab)
- **Profile**: User profile (Profile tab)

### Bottom Navigation (Desktop > 640px)
- Left rail: Collapsible sidebar (Home, Explore, Sparks, Chat, Profile)
- Center: Main feed/content area
- Right rail: Sticky sidebar (Trending, Suggested users, Tags)

## Spark Section (New Feature)

### Purpose
Guide users with vague ideas through templates and document system to articulate concrete ideas.

### Categories (9-10 predefined)
- Academic Projects
- Club Activities
- Career Development
- Creative Writing
- Entrepreneurship
- Research Ideas
- Social Causes
- Personal Goals
- Learning Resources
- [10th category TBD]

### Post Creation Flow
1. User selects category from dropdown
2. Opens template chooser (predefined document templates)
3. Fills in template content
4. Posts with category tag visible in feed

### Template System
- Predefined document templates (e.g., "Problem Statement", "Project Plan", "Idea Canvas")
- Auto-saved drafts in `localStorage`
- Templates can be accessed from Sparks Section

## File Structure (Suggested)

```
sparks/
├── src/
│   ├── app/
│   │   ├── (app)/
│   │   │   ├── layout.tsx           # Root layout, providers, fonts
│   │   │   ├── page.tsx             # Entry screen (redirects if session)
│   │   │   ├── (app)/home/page.tsx  # Home feed
│   │   │   ├── (app)/sparks/page.tsx # Sparks section
│   │   │   └── (app)/chat/page.tsx  # Chat list
│   │   └── ...                      # Other pages
│   ├── components/
│   │   ├── Sparks/
│   │   │   ├── SparkCard.tsx       # Post card component
│   │   │   ├── CategoryDropdown.tsx
│   │   │   ├── TemplatePicker.tsx
│   │   │   └── SparkContentEditor.tsx
│   │   ├── Chat/
│   │   │   ├── ChatList.tsx
│   │   │   ├── ChatWindow.tsx
│   │   └── ...
│   ├── lib/
│   │   ├── firebase.ts
│   │   ├── auth.ts
│   │   └── storage.ts
│   ├── types/
│   │   ├── spark.ts                # Spark post type
│   │   ├── category.ts             # Category types
│   │   └── index.ts
│   └── styles/
│       └── variables.css           # Design tokens
├── functions/
│   └── src/auth/
│       └── mintToken.ts            # Custom token from entryNumber
└── .env.local
```

## Technical Requirements

### Firestore Structure (New)
```javascript
// Spark post document
posts/{postId} {
  authorEntryNumber: string,
  authorName: string,
  category: string, // Selected from 9-10 categories
  title: string,
  body: string,
  mediaUrls: string[],
  mediaTypes: ('image' | 'video')[]
  tags: string[],
  createdAt: timestamp,
  updatedAt: timestamp,
  likes: string[],
  commentsCount: number,
  sharesCount: number
}

// Category system
categories/{categoryId} {
  name: string,
  description: string,
  icon: string,
  color: string
}
```

### Real-time Features
- `onSnapshot` on `posts` query (filtered by user's category interests)
- `onSnapshot` on `chats` for 1:1 DMs
- `onSnapshot` on `notifications` for likes/comments/follows
- Debounced updates for feed (500ms)

## Implementation Plan

### Phase 1: Foundation (Session 1)
- [ ] Next.js + Tailwind setup
- [ ] Entry screen with validation
- [ ] Custom token auth (entryNumber → Firebase custom token)
- [ ] Session storage in `localStorage`
- [ ] Basic UI components (Button, Input, Avatar)
- [ ] Home feed skeleton (reverse-chronological posts)

### Phase 2: Spark Section (Session 2)
- [ ] Category dropdown (9-10 predefined categories)
- [ ] Template picker (predefined document templates)
- [ ] SparkCard component with category tag
- [ ] Template editor (simple text editor)
- [ ] Template storage in `localStorage`

### Phase 3: Chat Functionality (Session 3)
- [ ] Swipe-to-chat (right-swipe on post → open chat with poster)
- [ ] Chat list with unread badges
- [ ] 1:1 DMs only (no group chats)
- [ ] Message input with emoji + media attach
- [ ] Read receipts (✓✓) and typing indicators

### Phase 4: Login Flow (Session 4)
- [ ] Password requirement on first access
- [ ] Store password securely (client-side only)
- [ ] Subsequent logins require password
- [ ] No traditional auth, just password for session persistence

### Phase 5: Full Integration (Session 5)
- [ ] PWA support (manifest, service worker, install prompt)
- [ ] Offline caching (React Query + Firestore offline)
- [ ] Performance optimization (virtualization, image compression)
- [ ] Accessibility audit and fixes
- [ ] Deploy to Vercel + Firebase

## Acceptance Criteria for Session 1

| # | Feature | Expected |
|---|---------|----------|
| 1 | Entry | Fresh visit → entry screen | Shows name + entry number fields, Enter button |
| 2 | Entry | Valid submit → chat | Creates session, redirects to Home tab |
| 3 | Entry | Invalid submit | Inline validation errors, button stays disabled |
| 4 | Design | Dark mode | Uses `--bg`, `--fg`, `--accent` colors consistently |
| 5 | Layout | Mobile responsive | Bottom navigation bar works on mobile |
| 6 | Components | Reusable | UI components are modular and reusable |
| 7 | State | Session persistence | `localStorage` survives refresh |
| 7 | Performance | Lighthouse ≥ 90 | No console errors, fast initial load |

---

*This session establishes the foundation for Sparks. Complete all acceptance criteria before moving to Session 2.*