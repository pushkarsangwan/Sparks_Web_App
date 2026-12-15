# CampusLoop - Session 3: Chat Functionality & Swipe Gestures

## Overview

This session implements the core chat functionality with swipe-to-chat gestures, 1:1 DMs only, and real-time messaging. This includes:

- ChatCard component (for chat list)
- ChatWindow component (full chat view)
- Swipe gestures (right-swipe on Spark → chat with author)
- 1:1 DM restriction (no group chats)
- Real-time messaging with read receipts
- Chat creation flows (from profile, post share, notifications)

## Chat Card Component

### Visual Layout (Chat List)

```
┌─────────────────────────────────────────────────────────────┐
│  [Avatar]  User 1          10:42 AM    [1]                │  ← Unread badge
│  Hey, are you in the lib?                                   │
├─────────────────────────────────────────────────────────────┤
│  [Avatar]  Rahul Mehta           Yesterday                 │
│  Same, join us! 😄                                          │
└─────────────────────────────────────────────────────────────┘
```

### ChatCard Specifications

| Element | Behavior |
|---------|----------|
| Container | Clickable card, `--bg-elevated` bg, `--radius-md` |
| Avatar | 40px circle, `--bg-elevated` bg, online indicator (green dot if active) |
| Name | DM Sans 500, `--fg`, clickable to open profile |
| Timestamp | `--fg-muted`, right-aligned |
| Unread badge | Circle with number (red border, `--error` bg), positioned top-right |
| Click | Opens ChatWindow (full-screen or right panel) |
| Right-swipe (on Spark) | Opens ChatWindow with author + mentions this Spark |
| Left-swipe (on Spark) | Saves spark to Saved collection |

### ChatWindow (Full-Screen or Right Panel)

**Mobile:** Full-screen modal
**Desktop:** Right panel (320px width), sticky at top

```
┌─────────────────────────────────────────────────────────────┐
│  ← Back          [User Name]   [Online Status]   [✕]        │  ← Header
├─────────────────────────────────────────────────────────────┤
│  [Avatar]  User 1                                         │  ← Message bubble
│  Hey, are you in the lib?                                 │
│                                                             │
│  [Avatar]  You                                            │  ← Your message bubble
│  Yeah, I'll be there at 3!                                │
│                                                             │
│  [Input bar]                                              │  ← Bottom
│  [Type a message...] [Send] [Emoji] [📎] [📎]             │
└─────────────────────────────────────────────────────────────┘
```

### Real-time Messaging Features

| Feature | Description |
|---------|-------------|
| **Real-time** | Socket.io + Firestore `onSnapshot` on chat messages |
| **Read Receipts** | Double-check (✓✓) when message is read by recipient |
| **Typing Indicator** | "User is typing..." shown in header (disappears after 2s of inactivity) |
| **Message Input** | Text input + emoji picker + media attach + send button |
| **Media** | Images/videos show as thumbnails in chat, tap to expand |
| **Send** | Enter key = send, or tap Send button |
| **Offline** | Messages queue locally, sync when connection restored |
| **Push Notifications** | FCM for new messages (if enabled) |

### Chat Creation Flows

1. **From Profile**  
   - Tap "Message" on user's profile → opens ChatWindow  
   - Creates/opens 1:1 chat with `chatId` = `entryNumber1 + "_" + entryNumber2`  

2. **From Post Share**  
   - Tap "Send to..." on post → search user → opens ChatWindow with post preview card  

3. **From Notifications**  
   - Tap "New message" in notifications → opens ChatWindow with message preview  

4. **From Chat List**  
   - Tap existing chat → opens ChatWindow  

### Real-time Events (Socket.io)

| Event | Direction | Payload |
|-------|-----------|---------|
| `join` | C→S | `{ chatId, entryNumber }` |
| `message:send` | C→S | `{ chatId, content, mediaUrl?, mediaType?, senderEntryNumber }` |
| `message:new` | S→C | Full message object with read status |
| `typing:start` | C→S | `{ chatId }` |
| `typing:stop` | C→S | `{ chatId }` |
| `message:read` | S→C | `{ chatId, readBy: entryNumber }` |

### Implementation Tasks

| ID | Task | Description |
|----|------|-------------|
| 1 | ChatCard component | List item with avatar, name, message preview, timestamp |
| 2 | ChatWindow component | Full-screen or right panel with message list and input bar |
| 3 | Swipe gestures | Right-swipe on Spark → open chat with author |
| 4 | 1:1 DM restriction | Prevent group chats, enforce 1:1 only |
| 5 | Real-time messages | Socket.io + Firestore listeners for messages |
| 6 | Read receipts | Double-check (✓✓) when message is read |
| 6 | Typing indicator | "User is typing..." in header |
| 7 | Message input | Text + emoji + media attach + send |
| 8 | Media handling | Images/videos show as thumbnails, tap to expand |
| 9 | Push notifications | FCM for new messages (optional) |

## Technical Requirements

### Firestore Structure (Updated)
```javascript
// Chat document
chats/{chatId} {
  participants: string[],              // 2 entry numbers
  participantNames: { [entryNumber]: string },
  participantAvatars: { [entryNumber]: string },
  lastMessage: { 
    content: string,
    senderEntryNumber: string,
    timestamp: timestamp,
    readBy: string[]             // entry numbers that have read it
  },
  unreadCount: { [entryNumber]: number },
  updatedAt: timestamp
}

// Messages
messages/{messageId} {
  chatId: string,
  senderEntryNumber: string,
  senderName: string,
  content: string,
  mediaUrl: string,
  mediaType: 'image' | 'video',
  readBy: string[],                // entry numbers that read it
  createdAt: timestamp
}
```

### Real-time Events (Client-side)
- `onSnapshot` on `chats` for active chats
- `onSnapshot` on `messages` for active chat
- `onSnapshot` on `chats` for unread count updates

### Technical Requirements

- **Socket.io client** with reconnection handling
- **Firestore real-time listeners** with debounced updates (500ms)
- **Media handling**: Upload → get signed URL → send to chat
- **Input validation**: Max 2000 chars/message, strip HTML
- **Rate limiting**: 30 messages/minute per chat

## Implementation Plan

### Tasks

| ID | Task | Description |
|----|------|-------------|
| 1 | ChatCard component | List item with avatar, name, message preview, timestamp |
| 2 | ChatWindow component | Full-screen or right panel with message list and input bar |
| 6 | Swipe gestures | Right-swipe on Spark → open chat with author |
| 7 | 1:1 DM restriction | Prevent group chats, enforce 1:1 only |
| 5 | Real-time messages | Socket.io + Firestore listeners for messages |
| 6 | Read receipts | Double-check (✓✓) when message is read |
| 6 | Typing indicator | "User is typing..." in header |
| 7 | Message input | Text + emoji + media attach + send |
| 9 | Media handling | Images/videos show as thumbnails, tap to expand |
| 10 | Push notifications | FCM for new messages (optional) |

### Phase 3 Acceptance Criteria

| # | Feature | Expected |
|---|---------|----------|
| 1 | ChatCard | Shows avatar, name, message preview, timestamp |
| 2 | ChatWindow | Full-screen or right panel with message list and input bar |
| 2 | Swipe gestures | Right-swipe on Spark → opens chat with author |
| 4 | 1:1 DM | Only allows 1:1 chats, no group chats |
| 5 | Real-time | Messages appear instantly when received |
| 6 | Read receipts | Double-check (✓✓) appears when message is read |
| 6 | Typing indicator | "User is typing..." shown in header |
| 7 | Message input | Text + emoji + media attach + send |
| 9 | Media | Images/videos show as thumbnails, tap to expand |
| 10 | Keyboard | Enter key = send, Esc = blur input |
| 11 | Offline | Messages queue locally, sync when reconnected |
| 12 | Performance | Smooth scrolling, no jank |

---

*Complete all acceptance criteria before moving to Session 4 (Login Flow).*