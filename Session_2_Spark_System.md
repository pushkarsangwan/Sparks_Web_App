# CampusLoop - Session 2: Spark System & Category Management

## Overview

This session implements the core "Spark" system — the app's primary content unit replacing traditional "posts." It includes:

- SparkCard component (floating post in feed)
- SparkDetail page (expanded full-page view)
- Category system (9-10 predefined categories)
- Template system for idea articulation
- Spark creation flow with category selection

## SparkCard (Floating Post in Feed) — Light/Dark Themes

### Visual Layout (based on reference image)

**Light Theme:**
```
┌─────────────────────────────────────────────────────────────┐
│ Sparks ▼                          [🔍] [🔔]                  │
│                search sparks   notifications                  │
├─────────────────────────────────────────────────────────────┤
│  This is the space where the user's idea will be visible    │
│  to the person viewing it. You may right swipe to chat the   │
│  person who posted it, or left swipe to save.               │
├─────────────────────────────────────────────────────────────┤
│  [Avatar]  User 1                            [♥ 17] [💬 2] [⋮]│
├─────────────────────────────────────────────────────────────┤
│  TITLE OF THE SPARK                                         │
│                                                             │
│  Body of the Spark                                          │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│  [Avatar]  User 2                            [♥ 23] [💬 7] [⋮]│
├─────────────────────────────────────────────────────────────┤
│  TITLE OF THE SPARK                                         │
│                                                             │
│  Body of the Spark                                          │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│                        Post new spark                       │         ← Center FAB / Button
├─────────────────────────────────────────────────────────────┤
│  [🏠 Home] [💬 Chat] [➕ Sparks] [🔔] [👤 Profile]           │
└─────────────────────────────────────────────────────────────┘
```

**Dark Theme:** Same layout with:
- Background: `#0A0A0A`
- Cards: `#121212`
- Text: `#FFFFFF`
- Accent: `#FF2D75`

### SparkCard Specifications

| Element | Behavior |
|---------|----------|
| Container | Floating rectangular card, `--bg-elevated` bg, `--radius-md`, `--shadow-md` |
| Max width | 70% on desktop, full width on mobile |
| Header | Avatar (40px) + Author name (DM Sans 500) + Menu button (⋮) |
| Title | Space Grotesk 1.125rem/600, `--fg`, max 2 lines |
| Body | DM Sans 1rem/400, `--fg-secondary`, max 3 lines |
| Actions | Heart (like count), Comment (comment count), More (⋮ menu) |
| Like state | `--accent` (#FF2D75) when liked, `--fg-muted` when not |
| Double-tap | Triggers like animation → toggles like state |
| Single-click | Opens SparkDetail page (full-page view) |
| Right-swipe | Opens chat with author + mentions this spark |
| Left-swipe | Saves spark to user's Saved collection |
| Long-press | Context menu (Share, Save, Report, Hide) |

### SparkDetail (Expanded Full-Page View)

**Key difference from SparkCard:**
- Full-page view → images and links allowed
- Floating card → images and links NOT allowed

```
┌─────────────────────────────────────────────────────────────┐
│  ← Back          TITLE OF THE SPARK        [Share] [⋮]      │  ← Header
├─────────────────────────────────────────────────────────────┤
│  [Avatar]  User 1   •  CS21B042   •  Category: Startups   │   │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  [Image/Video carousel — swipeable]                       │   │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  [Link previews if any — clickable cards]                  │   │
│                                                             │
├─────────────────────────────────────────────────────────────┤
│  [♥ 23] [💬 7] [↗ Share] [🔖 Save]                         │   │
├─────────────────────────────────────────────────────────────┤
│  Body of the Spark                                          │   │
│                                                             │
│  [Comment input: "Write a comment..."]                      │   │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Category System (9-10 Predefined Categories)

**Available Categories:**
1. Academic Projects
2. Club Activities
3. Career Development
4. Creative Writing
5. Entrepreneurship
6. Research Ideas
7. Social Causes
8. Personal Goals
9. Learning Resources
10. Campus Events

**Category Component:**
- Dropdown selector in Create Spark flow
- Each category has: name, icon, color (accent variations)
- Category chip displayed on SparkCard (bottom-left corner)
- Filter tabs on Home page: `All` + each category name
- Clicking category filter → shows only sparks from that category

**Firestore Category Documents:**
```javascript
categories/{categoryId} {
  name: string,
  icon: string,      // Lucide icon name
  color: string,     // Hex color for category chip
  description: string,
  order: number      // Display order in dropdown
}
```

### Template System (Spark Section)

**Purpose:** Help users articulate vague ideas into concrete proposals.

**Available Templates:**
1. Problem Statement
2. Project Plan
3. Idea Canvas
4. Startup Pitch
5. Research Proposal
6. Event Plan
7. Campaign Brief
8. Creative Brief

**Template Picker:**
- Grid of template cards (icon + title + description)
- Click → opens editor with template structure pre-filled
- Editable fields in editor
- Auto-save draft to `localStorage`
- Publish → creates Spark with template content as body

### Spark Creation Flow

```
1. Tap "Post new spark" (center FAB)
2. Select category (dropdown, required)
3. Choose: Template or Free-form
   - Template → Template picker → Editor with structure
   - Free-form → Title + Body text editor
4. Add media (optional, max 4 images/videos)
5. Add tags (optional, auto-extracted from #hashtags)
6. Tap "Post"
7. Optimistic UI: Spark appears at top of feed immediately
8. Background: Upload media → Create Firestore doc → Real-time event
```

### File Structure (New/Modified)

```
campusloop/
├── src/
│   ├── app/
│   │   ├── (app)/
│   │   │   ├── spark/[sparkId]/page.tsx    # SparkDetail full page
│   │   │   └── create/page.tsx              # Spark creation flow
│   ├── components/
│   │   ├── Sparks/
│   │   │   ├── SparkCard.tsx                # Floating post card
│   │   │   ├── SparkDetail.tsx              # Full-page expanded view
│   │   │   ├── SparkMedia.tsx               # Image/video carousel
│   │   │   ├── SparkActions.tsx             # Like, comment, share, save
│   │   │   ├── SparkEditor.tsx              # Text editor for creation
│   │   │   ├── CategoryDropdown.tsx         # Category selector
│   │   │   ├── TemplatePicker.tsx           # Template chooser
│   │   │   └── SparkTemplate.tsx            # Template document editor
│   │   └── Layout/
│   │       ├── BottomNav.tsx                # Mobile bottom nav
│   │       └── Sidebar.tsx                  # Desktop sidebar
│   ├── lib/
│   │   └── categories.ts                    # Category definitions
│   ├── types/
│   │   ├── spark.ts
│   │   └── category.ts
└── functions/
    └── src/triggers/
        └── onSparkCreate.ts                 # Notifications on new spark
```

## Technical Requirements

### Firestore Structure (Updated)
```javascript
// Spark post document
posts/{sparkId} {
  authorEntryNumber: string,
  authorName: string,
  authorAvatarUrl: string,
  category: string,              // Selected from 10 categories
  title: string,
  body: string,                  // Markdown supported
  mediaUrls: string[],
  mediaTypes: ('image' | 'video')[]
  links: string[],               // URLs extracted from content
  tags: string[],
  likes: string[],
  commentsCount: number,
  sharesCount: number,
  savesCount: number,
  createdAt: timestamp,
  updatedAt: timestamp
}

// Category document
categories/{categoryId} {
  name: string,
  icon: string,
  color: string,
  description: string,
  order: number
}

// Template document (in-memory, not Firestore — templates are static)
templates/{templateId} {
  name: string,
  description: string,
  fields: string[],              // Template structure
  icon: string
}

// Draft storage (localStorage only)
drafts/{entryNumber}: {
  category: string,
  title: string,
  body: string,
  mediaUrls: string[],
  lastUpdated: timestamp
}
```

### Real-time Features
- `onSnapshot` on `posts` query (filtered by selected category or all)
- Real-time like/comment count updates
- New spark notifications to followers

## Implementation Plan

### Tasks

| ID | Task | Description |
|----|------|-------------|
| 1 | Category definitions | Create category list with icons, colors, descriptions |
| 2 | SparkCard component | Floating post card with like/comment/share/save |
| 3 | SparkDetail page | Full-page expanded view with media + links |
| 4 | Category dropdown | Category selector in creation flow |
| 5 | Spark creation flow | Title/body editor + media picker + post |
| 6 | Template system | Template picker + document editor |
| 7 | Swipe gestures | Right-swipe → chat, Left-swipe → save |
| 8 | Double-tap like | Like animation on double-tap |
| 9 | Single-click expand | Opens SparkDetail page |
| 10 | Category filters | Home tab filters by category |

### Phase 2 Acceptance Criteria

| # | Feature | Expected |
|---|---------|----------|
| 1 | SparkCard | Shows title, body, author, like count, comment count |
| 2 | Theme support | Light and dark themes work correctly |
| 3 | Double-tap | Likes spark with heart animation |
| 4 | Single-click | Opens full-page SparkDetail |
| 5 | Right-swipe | Opens chat with author + mentions this spark |
| 6 | Left-swipe | Saves spark to Saved collection |
| 7 | Category selection | User selects from 10 predefined categories |
| 8 | Category filter | Filter feed by category |
| 9 | Template picker | Shows template options for idea articulation |
| 10 | Template editor | Edit template fields, publish as spark |
| 11 | Optimistic post | Spark appears immediately, persists after refresh |
| 12 | Media | Images/videos show in SparkDetail (not in SparkCard) |

---

*Complete all acceptance criteria before moving to Session 3.*