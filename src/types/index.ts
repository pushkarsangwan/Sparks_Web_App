export type UserRole = 'user' | 'admin' | 'operator';
export interface User {
  entryNumber: string;
  name: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  batch?: string;
  department?: string;
  role?: UserRole; // Role-based access: 'user', 'admin', 'operator'
  stats: { postsCount: number; followersCount: number; followingCount: number };
  createdAt: string;
  updatedAt: string;
}

export interface Spark {
  id: string;
  authorEntryNumber: string;
  authorName: string;
  authorAvatarUrl?: string;
  category: string;
  title: string;
  body: string;
  mediaUrls: string[];
  mediaTypes: ('image' | 'video')[];
  tags: string[];
  likes: string[];
  commentsCount: number;
  sharesCount: number;
  savesCount: number;
  /** Entry number of a moderator who edited this spark (not the author). */
  editedBy?: string;
  /** Role of that moderator — 'admin' shows the "edited by admin" note. */
  editedByRole?: UserRole;
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: string;
  sparkId: string;
  authorEntryNumber: string;
  authorName: string;
  authorAvatarUrl?: string;
  content: string;
  likes: string[];
  createdAt: string;
}

export interface SparkPreview {
  id: string;
  title: string;
  category: string;
  authorName: string;
}

export interface Chat {
  id: string;
  participants: string[];
  participantNames: Record<string, string>;
  participantAvatars: Record<string, string>;
  lastMessage: { content: string; senderEntryNumber: string; timestamp: string; readBy: string[] };
  unreadCount: Record<string, number>;
  referencedSpark?: SparkPreview;
  updatedAt: string;
}

export interface MessageReplyPreview {
  id: string;
  senderName: string;
  content: string;
}

export interface Message {
  id: string;
  chatId: string;
  senderEntryNumber: string;
  senderName: string;
  content: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video';
  sharedSpark?: SparkPreview;
  replyTo?: MessageReplyPreview;
  /** emoji -> list of entry numbers who reacted */
  reactions?: Record<string, string[]>;
  pending?: boolean;
  readBy: string[];
  createdAt: string;
}

export interface Notification {
  id: string;
  recipientEntryNumber: string;
  type: 'like' | 'comment' | 'follow' | 'message' | 'mention' | 'join-request' | 'request-accepted' | 'request-ignored' | 'call-expired'
    /* Moderation notifications (operator/admin actions) */
    | 'spark-edited' | 'deletion-request' | 'deletion-approved' | 'account-banned' | 'role-change';
  actorEntryNumber: string;
  actorName: string;
  actorAvatarUrl?: string;
  sparkId?: string;
  callId?: string;
  callTitle?: string;
  commentId?: string;
  chatId?: string;
  requestId?: string; // For join-request: the JoinRequest ID to act on
  /** Moderation request id for deletion-request / deletion-approved types. */
  moderationId?: string;
  read: boolean;
  createdAt: string;
}

/**
 * Admin-initiated deletion that needs operator approval.
 * Stored at moderation_requests/<id> — never applied until an operator approves.
 */
export interface DeletionRequest {
  id: string;
  targetType: 'spark' | 'call';
  targetId: string;
  targetTitle: string;
  targetAuthorEntryNumber: string;
  requestedByEntryNumber: string;
  requestedByName: string;
  reason?: string;
  status: 'pending' | 'approved' | 'rejected';
  resolvedByEntryNumber?: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Session {
  name: string;
  entryNumber: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  password?: string;
  role?: UserRole; // Role-based access: 'user', 'admin', 'operator'
  joinedAt: string;
  lastLogin: string;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  order: number;
}

export interface Template {
  id: string;
  name: string;
  description: string;
  fields: string[];
  icon: string;
}

/* ---------------------------------------------------------------------------
 * Sparks Connect — Calls
 * ------------------------------------------------------------------------- */

export type CallCategory =
  | "trips"
  | "meetups"
  | "event-preparation"
  | "party-invites"
  | "temporary-recruitment"
  | "study-notes";

export type CallStatus = "active" | "full" | "expired" | "deleted";

export type RequestStatus = "pending" | "accepted" | "ignored" | "cancelled";

export type VisibilityScope =
  | "my-year"
  | "any-year"
  | "any-degree";

export interface PresetLocation {
  id: string;
  name: string;
  hasRoomNumber: boolean;
  roomMaxLength?: number;
  roomPattern?: string; // regex for validation
  extraFields?: LocationExtraField[];
}

export interface LocationExtraField {
  id: string;
  label: string;
  type: "select" | "text";
  options?: string[]; // for select
  required: boolean;
  placeholder?: string;
}

export interface CallLocation {
  presetId?: string;
  presetName?: string;
  customName?: string;
  roomNumber?: string;
  extraFields?: Record<string, string>;
}

export interface Call {
  id: string;
  authorEntryNumber: string;
  authorName: string;
  authorAvatarUrl?: string;
  /** Role of the call author — used for developer tint on call cards. */
  authorRole?: UserRole;
  /** Entry number of a moderator who edited this call (not the author). */
  editedBy?: string;
  /** Role of that moderator — 'admin' shows the "edited by admin" note. */
  editedByRole?: UserRole;
  category: CallCategory;
  title: string;
  description?: string;
  // Category-specific fields
  destination?: string; // Trips
  purpose?: string; // Meetups, Party, Event Prep
  eventName?: string; // Event Preparation
  helpNeeded?: string; // Event Preparation
  taskDescription?: string; // Temporary Recruitment
  skillsRequired?: string; // Temporary Recruitment
  compensation?: string; // Temporary Recruitment
  resourceRequired?: string; // Study Notes
  subjectCourse?: string; // Study Notes
  visibilityScope?: VisibilityScope; // Study Notes
  // Common fields
  location?: CallLocation;
  dateTime?: string; // ISO string
  duration?: string; // For temporary recruitment
  capacity: number;
  acceptedCount: number;
  additionalDetails?: string;
  // Expiry
  expiresAt: string; // ISO timestamp
  durationHours: number; // Selected duration in hours
  halfwayNotified: boolean; // Whether halfway notification sent
  // Status
  status: CallStatus;
  createdAt: string;
  updatedAt: string;
}

export interface JoinRequest {
  id: string;
  callId: string;
  requesterEntryNumber: string;
  requesterName: string;
  requesterAvatarUrl?: string;
  status: RequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CallPreview {
  id: string;
  title: string;
  category: CallCategory;
  authorName: string;
  locationName: string;
  dateTime?: string;
  expiresAt: string;
  capacity: number;
  acceptedCount: number;
  status: CallStatus;
}
