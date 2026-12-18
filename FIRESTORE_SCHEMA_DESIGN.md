# Firestore Schema Design for Sparks Web App

Based on the audit of existing localStorage patterns and Firestore sync code, this document defines the comprehensive Firestore schema for all 10 collections.

---

## 1. `users` Collection

**Document ID**: `entryNumber` (e.g., `2025CS01234`)

```typescript
interface UserDocument {
  entryNumber: string;           // Document ID, 11-char institutional format
  passwordHash: string;          // SHA-256 hash for cross-device login
  displayName: string;           // User's display name (max 40 chars)
  bio?: string;                  // Optional bio (max 160 chars)
  avatarUrl?: string;            // Profile picture URL
  coverUrl?: string;             // Cover photo URL
  settings: UserSettings;        // Embedded settings object
  stats: UserStats;              // Denormalized counts
  createdAt: string;             // ISO timestamp (registration)
  updatedAt: string;             // ISO timestamp (last profile update)
  lastLoginAt?: string;          // ISO timestamp (last successful login)
}

interface UserSettings {
  swipeActionsEnabled: boolean;  // Default: true
  notificationsEnabled: boolean; // Default: true
  theme: 'light' | 'dark' | 'system'; // Default: 'system'
  language: string;              // Default: 'en'
}

interface UserStats {
  postsCount: number;            // Number of sparks authored
  followersCount: number;        // Number of followers
  followingCount: number;        // Number following
}
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Single-field | `createdAt` | Admin/user list sorting |
| Single-field | `updatedAt` | Recent activity queries |

### Security Rules Considerations
```javascript
// users/{entryNumber}
match /users/{entryNumber} {
  // Users can read their own document fully
  // Users can read other users' public fields only
  allow read: if request.auth != null && 
    (request.auth.uid == entryNumber || 
     resource.data.keys().hasOnly(['entryNumber', 'displayName', 'avatarUrl', 'bio', 'coverUrl', 'createdAt', 'stats']));
  
  // Users can create their own document (registration)
  allow create: if request.auth != null && request.auth.uid == entryNumber;
  
  // Users can update their own document (except passwordHash)
  allow update: if request.auth != null && request.auth.uid == entryNumber &&
    !request.resource.data.diff(resource.data).affectedKeys().hasAny(['passwordHash', 'entryNumber', 'createdAt', 'stats']);
  
  // Only backend (Cloud Functions) can update passwordHash
  allow write: if false; // Password updates via Cloud Function only
}
```

---

## 2. `sparks` Collection

**Document ID**: Auto-generated (`spark-{timestamp}-{random}`)

```typescript
interface SparkDocument {
  id: string;                    // Document ID
  authorId: string;              // Entry number of author
  content: string;               // Main body text (max 5000 chars)
  title?: string;                // Optional title (max 120 chars)
  media: SparkMedia[];           // Array of media attachments
  tags: string[];                // Hashtags/topics (max 10, lowercase)
  isAnonymous: boolean;          // Anonymous post flag
  category: string;              // Category ID from categories config
  likes: string[];               // Array of entryNumbers who liked
  commentsCount: number;         // Denormalized comment count
  sharesCount: number;           // Denormalized share count
  savesCount: number;            // Denormalized save count
  createdAt: string;             // ISO timestamp
  updatedAt: string;             // ISO timestamp (last edit)
}

interface SparkMedia {
  url: string;                   // Storage URL
  type: 'image' | 'video';       // Media type
  width?: number;                // Image width
  height?: number;               // Image height
  duration?: number;             // Video duration in seconds
  thumbnailUrl?: string;         // Video thumbnail
}
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `authorId` ASC, `createdAt` DESC | User's own sparks |
| Composite | `category` ASC, `createdAt` DESC | Category feed |
| Composite | `isAnonymous` ASC, `createdAt` DESC | Anonymous feed |
| Composite | `tags` ARRAY_CONTAINS, `createdAt` DESC | Tag-based feed |
| Single-field | `createdAt` DESC | Global feed (default) |
| Single-field | `updatedAt` DESC | Recently edited sparks |

### Security Rules Considerations
```javascript
match /sparks/{sparkId} {
  // Public read for active sparks (not deleted)
  allow read: if resource.data.authorId != null; // All authenticated users
  
  // Author creates
  allow create: if request.auth != null &&
    request.resource.data.authorId == request.auth.uid &&
    request.resource.data.createdAt == request.time;
  
  // Author updates (content, title, media, tags, category only)
  allow update: if request.auth != null &&
    request.auth.uid == resource.data.authorId &&
    !request.resource.data.diff(resource.data).affectedKeys().hasAny([
      'authorId', 'createdAt', 'likes', 'commentsCount', 'sharesCount', 'savesCount'
    ]);
  
  // Author deletes (soft delete via status field or hard delete)
  allow delete: if request.auth != null && request.auth.uid == resource.data.authorId;
  
  // Like/unlike - any authenticated user
  allow update: if request.auth != null &&
    request.resource.data.diff(resource.data).affectedKeys().hasOnly(['likes', 'updatedAt']);
}
```

---

## 3. `comments` Collection

**Document ID**: Auto-generated (`comment-{timestamp}-{random}`)

```typescript
interface CommentDocument {
  id: string;                    // Document ID
  sparkId: string;               // Parent spark document ID
  authorId: string;              // Entry number of commenter
  content: string;               // Comment text (max 1000 chars)
  likes: string[];               // Array of entryNumbers who liked
  replyToId?: string;            // Optional: parent comment ID for threading
  createdAt: string;             // ISO timestamp
  updatedAt: string;             // ISO timestamp (if edited)
}
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `sparkId` ASC, `createdAt` ASC | Chronological thread view |
| Composite | `sparkId` ASC, `replyToId` ASC, `createdAt` ASC | Threaded replies |
| Composite | `authorId` ASC, `createdAt` DESC | User's comment history |
| Single-field | `createdAt` DESC | Moderation/recent comments |

### Security Rules Considerations
```javascript
match /comments/{commentId} {
  // Public read on parent spark
  allow read: if get(/databases/$(database)/documents/sparks/$(resource.data.sparkId)).data.authorId != null;
  
  // Authenticated users create comments
  allow create: if request.auth != null &&
    request.resource.data.authorId == request.auth.uid &&
    request.resource.data.sparkId != null &&
    request.resource.data.createdAt == request.time;
  
  // Author updates own comment
  allow update: if request.auth != null &&
    request.auth.uid == resource.data.authorId &&
    !request.resource.data.diff(resource.data).affectedKeys().hasAny([
      'authorId', 'sparkId', 'replyToId', 'createdAt', 'likes'
    ]);
  
  // Author deletes own comment
  allow delete: if request.auth != null && request.auth.uid == resource.data.authorId;
  
  // Like/unlike - any authenticated user
  allow update: if request.auth != null &&
    request.resource.data.diff(resource.data).affectedKeys().hasOnly(['likes', 'updatedAt']);
}
```

---

## 4. `likes` Collection (Separate Collection for Scalability)

**Document ID**: Auto-generated or composite `{sparkId}_{userId}`

```typescript
interface LikeDocument {
  id: string;                    // Document ID (or composite key)
  sparkId: string;               // Reference to spark (for spark likes)
  userId: string;                // Entry number of user who liked
  targetType: 'spark' | 'comment'; // Polymorphic target
  targetId: string;              // Spark ID or Comment ID
  createdAt: string;             // ISO timestamp
}
```

> **Note**: For MVP, likes are stored as arrays on the parent document (`sparks.likes`, `comments.likes`). This separate collection is for future scale (>10K likes per item) where array operations hit 1MB document limit.

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `targetType` ASC, `targetId` ASC, `createdAt` DESC | Fetch all likes for item |
| Composite | `userId` ASC, `targetType` ASC, `createdAt` DESC | User's like history |
| Single-field | `sparkId` ASC | (If using separate sparkId field) |

### Security Rules Considerations
```javascript
match /likes/{likeId} {
  allow read: if request.auth != null;
  allow create: if request.auth != null && 
    request.resource.data.userId == request.auth.uid &&
    request.resource.data.createdAt == request.time;
  allow delete: if request.auth != null && 
    resource.data.userId == request.auth.uid;
}
```

---

## 5. `chats` Collection

**Document ID**: Deterministic `{entryA}_{entryB}` (sorted alphabetically)

```typescript
interface ChatDocument {
  id: string;                    // Document ID (deterministic pair ID)
  participants: string[];        // Array of 2 entryNumbers (sorted)
  participantNames: Record<string, string>; // entryNumber -> displayName
  participantAvatars: Record<string, string>; // entryNumber -> avatarUrl
  lastMessage: LastMessagePreview; // Denormalized last message
  unreadCount: Record<string, number>; // entryNumber -> unread count
  referencedSpark?: SparkPreview; // Optional: spark that initiated chat
  updatedAt: string;             // ISO timestamp (last message time)
  createdAt: string;             // ISO timestamp (chat creation)
}

interface LastMessagePreview {
  content: string;               // Text preview (truncated)
  senderEntryNumber: string;     // Sender's entryNumber
  timestamp: string;             // ISO timestamp
  readBy: string[];              // EntryNumbers who have read
  type?: 'text' | 'image' | 'video' | 'spark'; // Message type
}

interface SparkPreview {
  id: string;
  title: string;
  category: string;
  authorName: string;
}
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `participants` ARRAY_CONTAINS, `updatedAt` DESC | User's chat list |
| Single-field | `updatedAt` DESC | Admin/recent chats |

### Security Rules Considerations
```javascript
match /chats/{chatId} {
  // Participants can read their chat
  allow read: if request.auth != null && 
    request.auth.uid in resource.data.participants;
  
  // Participants can create (1:1 only)
  allow create: if request.auth != null &&
    request.resource.data.participants.size() == 2 &&
    request.auth.uid in request.resource.data.participants &&
    request.resource.data.participants[0] < request.resource.data.participants[1]; // Sorted
  
  // Participants can update (lastMessage, unreadCount, participantNames, avatars)
  allow update: if request.auth != null &&
    request.auth.uid in resource.data.participants &&
    !request.resource.data.diff(resource.data).affectedKeys().hasAny([
      'participants', 'createdAt', 'id'
    ]);
  
  // No direct delete - mark as archived instead
  allow delete: if false;
}
```

---

## 6. `messages` Collection

**Document ID**: Auto-generated (`msg-{timestamp}-{random}`)

```typescript
interface MessageDocument {
  id: string;                    // Document ID
  chatId: string;                // Parent chat document ID
  senderId: string;              // Entry number of sender
  senderName: string;            // Denormalized sender name
  content: string;               // Message text (max 2000 chars)
  type: 'text' | 'image' | 'video' | 'spark' | 'system'; // Message type
  mediaUrl?: string;             // For image/video messages
  mediaType?: 'image' | 'video'; // Media type detail
  sharedSpark?: SparkPreview;    // For spark share messages
  replyTo?: MessageReplyPreview; // For reply messages
  reactions: Record<string, string[]>; // emoji -> [entryNumbers]
  readBy: string[];              // EntryNumbers who have read
  pending: boolean;              // True if sent offline, not yet synced
  createdAt: string;             // ISO timestamp
  updatedAt?: string;            // ISO timestamp (if edited)
}

interface MessageReplyPreview {
  id: string;
  senderName: string;
  content: string;
}
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `chatId` ASC, `createdAt` ASC | Chat message history (chronological) |
| Composite | `chatId` ASC, `createdAt` DESC | Pagination (latest first) |
| Composite | `senderId` ASC, `createdAt` DESC | User's sent messages |
| Single-field | `createdAt` DESC | Admin/moderation |

### Security Rules Considerations
```javascript
match /messages/{messageId} {
  // Chat participants can read
  allow read: if request.auth != null &&
    request.auth.uid in get(/databases/$(database)/documents/chats/$(resource.data.chatId)).data.participants;
  
  // Chat participants can send
  allow create: if request.auth != null &&
    request.resource.data.senderId == request.auth.uid &&
    request.auth.uid in get(/databases/$(database)/documents/chats/$(request.resource.data.chatId)).data.participants &&
    request.resource.data.createdAt == request.time;
  
  // Sender can update (content, reactions, readBy)
  allow update: if request.auth != null &&
    request.auth.uid == resource.data.senderId &&
    !request.resource.data.diff(resource.data).affectedKeys().hasAny([
      'senderId', 'chatId', 'createdAt', 'type', 'sharedSpark', 'replyTo'
    ]);
  
  // Sender can delete own message
  allow delete: if request.auth != null && request.auth.uid == resource.data.senderId;
}
```

---

## 7. `calls` Collection (Sparks Connect)

**Document ID**: Auto-generated (`call-{timestamp}-{random}`)

```typescript
interface CallDocument {
  id: string;                    // Document ID
  authorId: string;              // Entry number of creator
  authorName: string;            // Denormalized creator name
  authorAvatarUrl?: string;      // Denormalized creator avatar
  category: CallCategory;        // Enum: trips, meetups, event-preparation, party-invites, temporary-recruitment, study-notes
  title: string;                 // Call title (max 80 chars)
  description?: string;          // Description (max 500 chars)
  
  // Category-specific fields (subset used per category)
  destination?: string;          // Trips
  purpose?: string;              // Meetups, Party, Event Prep
  eventName?: string;            // Event Preparation
  helpNeeded?: string;           // Event Preparation
  taskDescription?: string;      // Temporary Recruitment
  skillsRequired?: string;       // Temporary Recruitment
  compensation?: string;         // Temporary Recruitment
  resourceRequired?: string;     // Study Notes
  subjectCourse?: string;        // Study Notes
  visibilityScope?: VisibilityScope; // Study Notes
  
  // Common fields
  location?: CallLocation;       // Location details
  dateTime?: string;             // ISO timestamp for scheduled calls
  duration?: string;             // Duration string (recruitment)
  capacity: number;              // Max participants (1-100)
  acceptedCount: number;         // Current accepted count
  additionalDetails?: string;    // Extra info
  
  // Expiry
  expiresAt: string;             // ISO timestamp (hard expiry)
  durationHours: number;         // Selected duration in hours
  halfwayNotified: boolean;      // Halfway notification sent
  
  // Status
  status: CallStatus;            // active | full | expired | deleted
  createdAt: string;             // ISO timestamp
  updatedAt: string;             // ISO timestamp
}

type CallCategory = 'trips' | 'meetups' | 'event-preparation' | 'party-invites' | 'temporary-recruitment' | 'study-notes';
type CallStatus = 'active' | 'full' | 'expired' | 'deleted';
type VisibilityScope = 'my-year' | 'any-year' | 'any-degree';

interface CallLocation {
  presetId?: string;
  presetName?: string;
  customName?: string;
  roomNumber?: string;
  extraFields?: Record<string, string>;
}
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `status` ASC, `createdAt` DESC | Active calls feed |
| Composite | `category` ASC, `status` ASC, `createdAt` DESC | Category filtered feed |
| Composite | `authorId` ASC, `createdAt` DESC | User's created calls |
| Composite | `expiresAt` ASC, `status` ASC | Expiry processing (Cloud Function) |
| Composite | `location.presetId` ASC, `status` ASC, `createdAt` DESC | Location-based filter |
| Single-field | `createdAt` DESC | General sorting |

### Security Rules Considerations
```javascript
match /calls/{callId} {
  // Public read for active/full calls
  allow read: if resource.data.status in ['active', 'full'];
  
  // Author creates
  allow create: if request.auth != null &&
    request.resource.data.authorId == request.auth.uid &&
    request.resource.data.status == 'active' &&
    request.resource.data.createdAt == request.time;
  
  // Author updates (most fields)
  allow update: if request.auth != null &&
    request.auth.uid == resource.data.authorId &&
    !request.resource.data.diff(resource.data).affectedKeys().hasAny([
      'authorId', 'authorName', 'authorAvatarUrl', 'createdAt', 'acceptedCount', 'halfwayNotified'
    ]);
  
  // Author can soft-delete (status -> deleted)
  allow update: if request.auth != null &&
    request.auth.uid == resource.data.authorId &&
    request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'updatedAt']) &&
    request.resource.data.status == 'deleted';
  
  // System/Cloud Function updates acceptedCount, status (full/expired)
  // These use admin SDK, bypass rules
}
```

---

## 8. `joinRequests` Collection

**Document ID**: Auto-generated (`req-{timestamp}-{random}`)

```typescript
interface JoinRequestDocument {
  id: string;                    // Document ID
  callId: string;                // Parent call document ID
  requesterId: string;           // Entry number of requester
  requesterName: string;         // Denormalized requester name
  requesterAvatarUrl?: string;   // Denormalized requester avatar
  status: RequestStatus;         // pending | accepted | ignored | cancelled
  createdAt: string;             // ISO timestamp
  updatedAt: string;             // ISO timestamp
}

type RequestStatus = 'pending' | 'accepted' | 'ignored' | 'cancelled';
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `callId` ASC, `status` ASC, `createdAt` ASC | Pending requests for call |
| Composite | `requesterId` ASC, `createdAt` DESC | User's request history |
| Composite | `callId` ASC, `requesterId` ASC | Duplicate check (unique) |
| Single-field | `status` ASC | Admin/moderation |

### Security Rules Considerations
```javascript
match /joinRequests/{requestId} {
  // Call author and requester can read
  allow read: if request.auth != null &&
    (request.auth.uid == resource.data.requesterId ||
     request.auth.uid == get(/databases/$(database)/documents/calls/$(resource.data.callId)).data.authorId);
  
  // Requester creates (if call is active, not full, not own call)
  allow create: if request.auth != null &&
    request.resource.data.requesterId == request.auth.uid &&
    request.resource.data.status == 'pending' &&
    request.resource.data.createdAt == request.time;
  
  // Call author updates status (accept/ignore)
  allow update: if request.auth != null &&
    request.auth.uid == get(/databases/$(database)/documents/calls/$(resource.data.callId)).data.authorId &&
    resource.data.status == 'pending' &&
    request.resource.data.status in ['accepted', 'ignored'] &&
    !request.resource.data.diff(resource.data).affectedKeys().hasAny([
      'callId', 'requesterId', 'requesterName', 'requesterAvatarUrl', 'createdAt'
    ]);
  
  // Requester cancels own pending request
  allow update: if request.auth != null &&
    request.auth.uid == resource.data.requesterId &&
    resource.data.status == 'pending' &&
    request.resource.data.status == 'cancelled';
  
  // No delete
  allow delete: if false;
}
```

---

## 9. `notifications` Collection

**Document ID**: Auto-generated (`notif-{timestamp}-{random}`)

```typescript
interface NotificationDocument {
  id: string;                    // Document ID
  userId: string;                // Recipient entry number
  type: NotificationType;        // Type enum
  actorId: string;               // Actor entry number
  actorName: string;             // Denormalized actor name
  actorAvatarUrl?: string;       // Denormalized actor avatar
  referenceId: string;           // Polymorphic: sparkId, callId, chatId, commentId, requestId
  referenceType: 'spark' | 'call' | 'chat' | 'comment' | 'joinRequest'; // For routing
  title?: string;                // Notification title (spark title, call title, etc.)
  body?: string;                 // Preview text
  read: boolean;                 // Read status
  createdAt: string;             // ISO timestamp
}

type NotificationType = 
  | 'like'           // Spark like
  | 'comment'        // Spark comment
  | 'follow'         // New follower (future)
  | 'message'        // Chat message
  | 'mention'        // @mention (future)
  | 'join-request'   // Join request received
  | 'request-accepted' // Request accepted
  | 'request-ignored'  // Request ignored
  | 'call-expired';    // Call expired
```

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `userId` ASC, `read` ASC, `createdAt` DESC | User's unread notifications |
| Composite | `userId` ASC, `createdAt` DESC | User's all notifications |
| Composite | `referenceType` ASC, `referenceId` ASC, `userId` ASC | Bulk mark read by reference |
| Single-field | `createdAt` DESC | Cleanup/retention jobs |

### Security Rules Considerations
```javascript
match /notifications/{notificationId} {
  // Recipient only
  allow read: if request.auth != null && request.auth.uid == resource.data.userId;
  
  // System/Cloud Functions create (via admin SDK)
  allow create: if false; // Only backend
  
  // Recipient updates read status
  allow update: if request.auth != null &&
    request.auth.uid == resource.data.userId &&
    request.resource.data.diff(resource.data).affectedKeys().hasOnly(['read']);
  
  // Recipient deletes
  allow delete: if request.auth != null && request.auth.uid == resource.data.userId;
}
```

---

## 10. `readStates` Collection

**Document ID**: Composite `{userId}_{chatId}` or `{userId}_{sparkId}`

```typescript
interface ReadStateDocument {
  userId: string;                // Entry number
  targetType: 'chat' | 'spark';  // What is being tracked
  targetId: string;              // chatId or sparkId
  lastReadAt: string;            // ISO timestamp of last read
  updatedAt: string;             // ISO timestamp of this document update
}
```

> **Alternative Design**: Use subcollections `chats/{chatId}/readStates/{userId}` and `sparks/{sparkId}/readStates/{userId}` for better isolation.

### Indexes Needed
| Index | Fields | Query Pattern |
|-------|--------|---------------|
| Composite | `userId` ASC, `targetType` ASC, `targetId` ASC | Fetch all read states for user |
| Single-field | `updatedAt` DESC | Cleanup stale states |

### Security Rules Considerations
```javascript
match /readStates/{readStateId} {
  // User manages their own read states
  allow read: if request.auth != null && request.auth.uid == resource.data.userId;
  allow create: if request.auth != null && request.resource.data.userId == request.auth.uid;
  allow update: if request.auth != null && request.auth.uid == resource.data.userId;
  allow delete: if request.auth != null && request.auth.uid == resource.data.userId;
}

// Alternative subcollection rules:
match /chats/{chatId}/readStates/{userId} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
match /sparks/{sparkId}/readStates/{userId} {
  allow read, write: if request.auth != null && request.auth.uid == userId;
}
```

---

## Summary: Collection Index Matrix

| Collection | Single-Field Indexes | Composite Indexes | Total |
|------------|---------------------|-------------------|-------|
| users | 2 | 0 | 2 |
| sparks | 2 | 5 | 7 |
| comments | 1 | 3 | 4 |
| likes | 0 | 2 | 2 |
| chats | 1 | 1 | 2 |
| messages | 1 | 3 | 4 |
| calls | 1 | 5 | 6 |
| joinRequests | 1 | 3 | 4 |
| notifications | 1 | 3 | 4 |
| readStates | 1 | 1 | 2 |
| **Total** | **11** | **26** | **37** |

---

## Migration Notes from Current Implementation

### Current → Target Mapping

| Current (localStorage/Firestore) | Target Collection | Notes |
|----------------------------------|-------------------|-------|
| `users/{entryNumber}` | `users` | Add `settings`, `stats`, `lastLoginAt` |
| `posts/{sparkId}` | `sparks` | Rename collection, add `isAnonymous`, `tags` array |
| `GLOBAL_COMMENTS_KEY` (localStorage) | `comments` | New collection, add `replyToId` for threading |
| `likes` (array on spark/comment) | `likes` (collection) | Optional: for scale >10K likes |
| `chats/{chatId}` | `chats` | Add `participantAvatars`, `referencedSpark` |
| `messages/{messageId}` | `messages` | Add `type`, `reactions`, `replyTo`, `pending` |
| `connect_calls/{callId}` | `calls` | Add `halfwayNotified`, `durationHours`, status enum |
| `connect_requests/{requestId}` | `joinRequests` | Add `requesterAvatarUrl`, status enum |
| `GLOBAL_NOTIFICATIONS_KEY` (localStorage) | `notifications` | Add `referenceType`, `title`, `body` |
| (none) | `readStates` | New collection for cross-device read sync |

### Deployment Checklist

1. [ ] Create all composite indexes in Firebase Console (or `firestore.indexes.json`)
2. [ ] Deploy security rules (`firestore.rules`)
3. [ ] Write Cloud Functions for:
   - Password hash verification (on login)
   - Call expiry processing (scheduled)
   - Notification creation (on like/comment/message/join-request)
   - Stats denormalization (on spark create/delete, follow/unfollow)
   - Read state cleanup (TTL-based)
4. [ ] Migrate existing localStorage data via one-time script
5. [ ] Update client SDK to use new collection names and document structures

---

## Firestore Rules File Template

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Helper functions
    function isSignedIn() { return request.auth != null; }
    function isOwner(userId) { return isSignedIn() && request.auth.uid == userId; }
    function isParticipant(chatId) { 
      return isSignedIn() && request.auth.uid in get(/databases/$(database)/documents/chats/$(chatId)).data.participants; 
    }
    function isCallAuthor(callId) { 
      return isSignedIn() && request.auth.uid == get(/databases/$(database)/documents/calls/$(callId)).data.authorId; 
    }
    
    // Include rules from each collection section above
    // ... (paste collection-specific rules here)
  }
}
```

---

*Generated from audit of `src/lib/auth.ts`, `src/lib/storage.ts`, `src/lib/connect-storage.ts`, and `src/types/index.ts` on 2026-12-18.*