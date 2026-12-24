import { Chat, Comment, Message, MessageReplyPreview, Spark, SparkPreview, Notification, DeletionRequest, UserRole } from "@/types/index";
import { SEED_SPARKS } from "./constants";
import { emitRealtimeEvent } from "./realtime";
import { sanitizeLinks } from "./markdown";
import {
  getCurrentUserRole,
  canEditAnyPost,
  canDeleteAnyPost,
  isBootstrapOperator,
  getUserRoleFor,
  BOOTSTRAP_OPERATOR_ENTRIES,
  getSession,
} from "./auth";
import {
  doc,
  setDoc,
  updateDoc,
  collection,
  getDocs,
  query,
  orderBy,
  limit,
  where,
  onSnapshot,
  writeBatch,
  deleteDoc,
  Timestamp,
  arrayUnion,
  arrayRemove,
  getDoc as getDocFromFirestore,
  runTransaction
} from "firebase/firestore";
import { db } from "./firebase";

/** Recursively remove keys whose value is `undefined` before Firestore writes. */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    if (value instanceof Date || typeof (value as { toDate?: unknown }).toDate === "function") {
      return value;
    }
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = stripUndefined(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

/** Safely convert a Firestore Timestamp, Date, number, or ISO string to an ISO string. */
export function toIsoString(val: unknown): string {
  if (!val) return new Date(0).toISOString();
  if (typeof val === "string") return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof (val as { toDate?: unknown }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "number") return new Date(val).toISOString();
  return new Date(0).toISOString();
}

/** Normalize an entry number consistently everywhere. */
export function normalizeEntry(entry: string): string {
  return (entry || "").trim().toUpperCase();
}

// Get current user's entry number for user-specific storage
function getCurrentEntryNumber(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const session = localStorage.getItem("sparks_session");
    if (!session) return null;
    const parsed = JSON.parse(session);
    return parsed.entryNumber || null;
  } catch {
    return null;
  }
}

function getSessionSafe(): { entryNumber: string; name: string; avatarUrl?: string } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("sparks_session");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getUserKey(baseKey: string): string {
  const entry = getCurrentEntryNumber();
  return entry ? `${baseKey}_${entry}` : baseKey;
}

const MAX_MESSAGE_LENGTH = 2000;
// Rate limit: exactly 30 messages per minute per chat
// Messages are counted when they pass the rate limiter
const RATE_LIMIT_PER_MIN = 30;
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const rateLimitBuckets = new Map<string, number[]>();

// ============================================================
// SEEDING: Populate Firestore with initial data on first run
// ============================================================

let seedingPromise: Promise<void> | null = null;

export async function seedFirestoreIfNeeded(): Promise<void> {
  if (seedingPromise) return seedingPromise;

  seedingPromise = (async () => {
    if (typeof window === "undefined") return;

    try {
      // Check if posts collection already has data
      const postsQuery = query(collection(db, "posts"), limit(1));
      const snap = await getDocs(postsQuery);

      if (!snap.empty) {
        // Already seeded
        return;
      }

      // Seed SEED_SPARKS to Firestore
      const batch = writeBatch(db);
      for (const spark of SEED_SPARKS) {
        const docRef = doc(db, "posts", spark.id);
        batch.set(docRef, spark);
      }
      await batch.commit();

      console.log("Firestore seeded with SEED_SPARKS");
    } catch (err) {
      console.warn("Failed to seed Firestore:", err);
    }
  })();

  return seedingPromise;
}

// Auto-seed on first import (client-side only)
if (typeof window !== "undefined") {
  seedFirestoreIfNeeded();
}

export function buildOneToOneChatId(entryA: string, entryB: string): string {
  const a = entryA.trim().toUpperCase();
  const b = entryB.trim().toUpperCase();
  if (!a || !b) {
    throw new Error("Both participants must have valid Entry Numbers.");
  }
  if (a === b) {
    throw new Error("Cannot open a direct chat with yourself.");
  }
  return [a, b].sort().join("_");
}

export function enforceOneToOneChat(participants: string[]): string[] {
  const unique = Array.from(
    new Set(participants.map((p) => p.trim().toUpperCase()).filter(Boolean))
  );
  if (unique.length !== 2) {
    throw new Error("Only 1:1 direct messages are supported (group chats are disabled).");
  }
  return unique;
}

export function sanitizeMessageContent(raw: string): string {
  // Strip HTML tags and clamp to 2000 characters
  const stripped = raw.replace(/<[^>]*>/g, "").trim();
  return stripped.slice(0, MAX_MESSAGE_LENGTH);
}

export function checkChatRateLimit(chatId: string): boolean {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  // Get existing timestamps and filter out expired ones
  const existingTimestamps = rateLimitBuckets.get(chatId) || [];
  const validTimestamps = existingTimestamps.filter((ts) => ts > windowStart);

  // Check if we can send another message
  // We allow up to RATE_LIMIT_PER_MIN messages in the current window
  if (validTimestamps.length >= RATE_LIMIT_PER_MIN) {
    // Still update the bucket to remove old entries
    rateLimitBuckets.set(chatId, validTimestamps);
    return false;
  }

  // Add this message timestamp and allow
  const updatedTimestamps = [...validTimestamps, now];
  rateLimitBuckets.set(chatId, updatedTimestamps);
  return true;
}

function notifyChatsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("sparks:chats-updated"));
  }
}

function notifyNotificationsUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("sparks:notifications-updated"));
  }
}

// ============================================================
// SPARKS (posts collection) - Firestore-first
// ============================================================

// Track pending like operations to avoid redundant re-renders
const pendingLikes = new Set<string>();

/** Add a Spark - writes to Firestore FIRST, then local cache updated via listener */
export async function addSpark(
  sparkInput: Omit<
    Spark,
    "id" | "likes" | "commentsCount" | "sharesCount" | "savesCount" | "createdAt" | "updatedAt"
  >
): Promise<Spark> {
  const now = new Date().toISOString();
  const newSpark: Spark = {
    ...sparkInput,
    authorEntryNumber: normalizeEntry(sparkInput.authorEntryNumber),
    id: `spark-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    likes: [],
    commentsCount: 0,
    sharesCount: 0,
    savesCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  // Write to Firestore FIRST (source of truth)
  try {
    await setDoc(doc(db, "posts", newSpark.id), stripUndefined(newSpark));
  } catch (err) {
    console.error("Failed to write spark to Firestore:", err);
    throw new Error("Failed to create spark. Please try again.");
  }

  // Local cache will be updated via real-time listener
  // For immediate UI feedback, also update localStorage optimistically
  if (typeof window !== "undefined") {
    const current = loadSparks().filter((s) => s.id !== newSpark.id);
    const updated = [newSpark, ...current];
    localStorage.setItem("sparks_posts_v1_global", JSON.stringify(updated));
    window.dispatchEvent(new Event("sparks:posts-updated"));
  }

  return newSpark;
}

/** Toggle spark like - uses transaction for atomicity with optimistic UI update */
export async function toggleSparkLike(sparkId: string, entryNumber: string): Promise<{ liked: boolean; likesCount: number }> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  const likeDocRef = doc(db, "likes", `${sparkId}_${normalizedEntry}`);
  const sparkRef = doc(db, "posts", sparkId);

  try {
    const currentSparks = loadSparks();
    const sparkIndex = currentSparks.findIndex((s) => s.id === sparkId);
    const alreadyLiked = sparkIndex >= 0 && currentSparks[sparkIndex].likes.includes(normalizedEntry);

    const currentLikes = sparkIndex >= 0 ? currentSparks[sparkIndex].likes || [] : [];
    const newLikes = alreadyLiked
      ? currentLikes.filter((l) => l !== normalizedEntry)
      : [...currentLikes, normalizedEntry];
    const newLikesCount = newLikes.length;

    // OPTIMISTIC UPDATE: Update localStorage immediately for instant UI feedback
    // Track this like as pending so real-time listener can skip redundant update
    const pendingLikeKey = `${sparkId}_${normalizedEntry}`;
    if (!alreadyLiked) {
      pendingLikes.add(pendingLikeKey);
    }

    if (sparkIndex >= 0) {
      const updatedSpark: Spark = {
        ...currentSparks[sparkIndex],
        likes: newLikes,
      };
      const updatedSparks = [...currentSparks];
      updatedSparks[sparkIndex] = updatedSpark;
      localStorage.setItem("sparks_posts_v1_global", JSON.stringify(updatedSparks));
      // Notify subscribers immediately for instant UI feedback
      sparkSubscribers.forEach((cb) => cb(updatedSparks));
    }

    // Run transaction - update Firestore
    const session = getSessionSafe();
    await runTransaction(db, async (transaction) => {
      const likeSnap = await transaction.get(likeDocRef);
      const alreadyExists = likeSnap.exists();

      // Write the like document
      if (alreadyExists) {
        transaction.delete(likeDocRef);
      } else {
        transaction.set(likeDocRef, {
          sparkId,
          userEntryNumber: normalizedEntry,
          createdAt: Timestamp.now(),
        });
      }

      // Update the spark document with new likes array
      transaction.update(sparkRef, {
        likes: newLikes,
        updatedAt: new Date().toISOString(),
      });
    });

    // Remove from pending after transaction completes
    pendingLikes.delete(pendingLikeKey);

    // Send notification async (fire-and-forget)
    // No need to re-fetch - we have all the data we need locally (author info is in spark)
    if (!alreadyLiked && session?.name && sparkIndex >= 0) {
      const spark = currentSparks[sparkIndex];
      if (spark.authorEntryNumber !== normalizedEntry) {
        void addNotification({
          type: "like",
          recipientEntryNumber: spark.authorEntryNumber,
          actorEntryNumber: normalizedEntry,
          actorName: session.name,
          sparkId,
          callTitle: spark.title,
          createdAt: new Date().toISOString(),
          read: false,
        });
      }
    }

    return { liked: !alreadyLiked, likesCount: newLikesCount };
  } catch (err) {
    // Clean up pending like on error
    pendingLikes.delete(`${sparkId}_${normalizedEntry}`);
    console.error("Failed to toggle like:", err);
    throw new Error("Failed to update like. Please try again.");
  }
}

/** Load sparks from localStorage cache (for initial render before listener fires) */
export function loadSparks(): Spark[] {
  if (typeof window === "undefined") return SEED_SPARKS;
  try {
    const raw = localStorage.getItem("sparks_posts_v1_global");
    if (!raw) {
      // Trigger seeding if Firestore is empty
      seedFirestoreIfNeeded();
      localStorage.setItem("sparks_posts_v1_global", JSON.stringify(SEED_SPARKS));
      return SEED_SPARKS;
    }
    const parsed = JSON.parse(raw) as Spark[];
    // If somehow empty array, return seeds
    if (parsed.length === 0) {
      localStorage.setItem("sparks_posts_v1_global", JSON.stringify(SEED_SPARKS));
      return SEED_SPARKS;
    }
    return parsed;
  } catch {
    localStorage.setItem("sparks_posts_v1_global", JSON.stringify(SEED_SPARKS));
    return SEED_SPARKS;
  }
}

const sparkSubscribers = new Set<(sparks: Spark[]) => void>();
let activeSparksUnsub: (() => void) | null = null;

function normalizeSparkDoc(docId: string, data: Record<string, unknown>): Spark {
  return {
    ...(data as Omit<Spark, "id">),
    id: (data.id as string) || docId,
    authorEntryNumber: normalizeEntry((data.authorEntryNumber as string) || ""),
    likes: Array.isArray(data.likes) ? (data.likes as string[]) : [],
    tags: Array.isArray(data.tags) ? (data.tags as string[]) : [],
    mediaUrls: Array.isArray(data.mediaUrls) ? (data.mediaUrls as string[]) : [],
    mediaTypes: Array.isArray(data.mediaTypes) ? (data.mediaTypes as ("image" | "video")[]) : [],
    commentsCount: typeof data.commentsCount === "number" ? data.commentsCount : 0,
    sharesCount: typeof data.sharesCount === "number" ? data.sharesCount : 0,
    savesCount: typeof data.savesCount === "number" ? data.savesCount : 0,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

/** Subscribe to real-time Sparks updates from Firestore - PRIMARY DATA SOURCE */
export function subscribeSparksRealtime(onUpdate: (sparks: Spark[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  // Store the callback in a ref so we always call the latest version
  // This is handled by the subscribers Set - we just need to add/remove the callback
  sparkSubscribers.add(onUpdate);
  seedFirestoreIfNeeded();

  if (!activeSparksUnsub) {
    try {
      const postsQuery = query(
        collection(db, "posts"),
        orderBy("createdAt", "desc"),
        limit(100)
      );

      activeSparksUnsub = onSnapshot(
        postsQuery,
        (snapshot) => {
          const remoteSparks: Spark[] = snapshot.docs.map((d) =>
            normalizeSparkDoc(d.id, d.data() as Record<string, unknown>)
          );

          // Sort the remote sparks by createdAt
          remoteSparks.sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );

          // Remote Firestore is the authoritative source of truth for sync
          // This ensures deleted sparks and updated counts/props sync properly
          try {
            localStorage.setItem("sparks_posts_v1_global", JSON.stringify(remoteSparks));
          } catch {
            // Ignore storage errors
          }
          window.dispatchEvent(new Event("sparks:posts-updated"));
          sparkSubscribers.forEach((cb) => cb(remoteSparks));
        },
        (error) => {
          console.error("[Sparks] Real-time listener error:", error);
          const fallback = loadSparks();
          sparkSubscribers.forEach((cb) => cb(fallback));
        }
      );
    } catch (error) {
      console.error("Failed to subscribe to sparks realtime:", error);
      onUpdate(loadSparks());
    }
  } else {
    onUpdate(loadSparks());
  }

  return () => {
    sparkSubscribers.delete(onUpdate);
    if (sparkSubscribers.size === 0 && activeSparksUnsub) {
      activeSparksUnsub();
      activeSparksUnsub = null;
    }
  };
}

/** Delete a spark */
export async function deleteSpark(sparkId: string): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    // Need to fetch the spark to check permissions
    const sparkRef = doc(db, "posts", sparkId);
    const snap = await getDocFromFirestore(sparkRef);
    if (!snap.exists()) {
      throw new Error("Spark not found.");
    }

    const spark = snap.data() as Spark;
    const editorEntryNumber = getCurrentEntryNumber() || '';
    const actorRole = getCurrentUserRole();

    // Permission gate: operators can delete anything; admins can delete their own,
    // deleting someone else's needs operator approval.
    const deleteDecision = canDeleteAnyPost(actorRole, spark.authorEntryNumber, editorEntryNumber);
    if (!deleteDecision.allowed && !deleteDecision.needsApproval) {
      throw new Error("You can only delete your own Sparks.");
    }

    // If admin needs approval, this should be called via requestSparkDeletion instead
    if (deleteDecision.needsApproval) {
      throw new Error("Admin deletion of another user's spark requires operator approval. Use requestSparkDeletion.");
    }

    // Delete from Firestore
    await deleteDoc(doc(db, "posts", sparkId));
    // Also delete associated likes, comments
    // Likes
    const likesQuery = query(collection(db, "likes"), where("sparkId", "==", sparkId));
    const likesSnap = await getDocs(likesQuery);
    const batch = writeBatch(db);
    likesSnap.forEach((d) => batch.delete(d.ref));
    await batch.commit();

    // Comments
    const commentsQuery = query(collection(db, "comments"), where("sparkId", "==", sparkId));
    const commentsSnap = await getDocs(commentsQuery);
    const batch2 = writeBatch(db);
    commentsSnap.forEach((d) => batch2.delete(d.ref));
    await batch2.commit();

    // Operator deletes stay silent - no notification

    // Local cache updated via listener
  } catch (err) {
    console.error("Failed to delete spark:", err);
    throw err;
  }
}

/** Update a spark */
export async function updateSpark(
  sparkId: string,
  updates: { title?: string; body?: string; category?: string },
  editorEntryNumber: string
): Promise<Spark | null> {
  if (typeof window === "undefined") return null;

  try {
    const sparkRef = doc(db, "posts", sparkId);
    const snap = await getDocFromFirestore(sparkRef);
    if (!snap.exists()) return null;

    const spark = snap.data() as Spark;

    // Permission gate: operators/admins can edit anything; users only their own.
    const actorRole = getCurrentUserRole();
    if (!canEditAnyPost(actorRole, spark.authorEntryNumber, editorEntryNumber)) {
      throw new Error("You can only edit your own Sparks.");
    }

    const isModeratorEdit = editorEntryNumber !== spark.authorEntryNumber;

    const nextTitle = updates.title?.trim();
    const nextBody = updates.body;
    const nextCategory = updates.category?.trim();

    if (nextTitle !== undefined && !nextTitle) {
      throw new Error("Title cannot be empty.");
    }
    if (nextBody !== undefined && !nextBody.trim()) {
      throw new Error("Spark content cannot be empty.");
    }

    const updateData: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (nextTitle !== undefined) updateData.title = nextTitle.slice(0, 120);
    if (nextBody !== undefined) updateData.body = sanitizeLinks(nextBody.trim().slice(0, 5000));
    if (nextCategory) updateData.category = nextCategory;

    // Stamp moderator info only when someone else edits the post
    if (isModeratorEdit) {
      updateData.editedBy = editorEntryNumber;
      updateData.editedByRole = actorRole;
    }

    await setDoc(sparkRef, stripUndefined(updateData), { merge: true });

    // Dispatch event to notify other tabs/devices
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sparks:posts-updated"));
    }

    // Notify the author ONLY on admin edits (operator edits stay silent)
    if (isModeratorEdit && actorRole === 'admin') {
      await addNotification({
        type: 'spark-edited',
        recipientEntryNumber: spark.authorEntryNumber,
        actorEntryNumber: editorEntryNumber,
        actorName: getSession()?.name || editorEntryNumber,
        actorAvatarUrl: getSession()?.avatarUrl,
        sparkId,
        callTitle: spark.title,
        createdAt: new Date().toISOString(),
        read: false,
      });
    }

    // Local cache updated via listener
    return { ...spark, ...updateData } as Spark;
  } catch (err) {
    console.error("Failed to update spark:", err);
    throw err;
  }
}

// ============================================================
// COMMENTS (comments collection) - Firestore-first
// ============================================================

const COMMENTS_LISTENERS = new Map<string, () => void>();

/** Add a comment - writes to Firestore FIRST */
export async function addComment(params: {
  sparkId: string;
  authorEntryNumber: string;
  authorName: string;
  authorAvatarUrl?: string;
  content: string;
}): Promise<Comment | null> {
  const { sparkId, authorEntryNumber, authorName, authorAvatarUrl, content } = params;
  const clean = content.replace(/<[^>]*>/g, "").trim().slice(0, 1000);
  if (!clean) return null;

  // Verify spark exists
  const sparkSnap = await getDocFromFirestore(doc(db, "posts", sparkId));
  if (!sparkSnap.exists()) return null;

  const now = Timestamp.now();
  const newComment: Comment = {
    id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sparkId,
    authorEntryNumber,
    authorName,
    authorAvatarUrl,
    content: clean,
    likes: [],
    createdAt: now.toDate().toISOString(),
  };

  // Write to Firestore FIRST
  try {
    await setDoc(doc(db, "comments", newComment.id), stripUndefined(newComment));

    // Update spark's commentsCount
    const commentsQuery = query(collection(db, "comments"), where("sparkId", "==", sparkId));
    const commentsSnap = await getDocs(commentsQuery);
    await setDoc(doc(db, "posts", sparkId), {
      commentsCount: commentsSnap.size,
      updatedAt: new Date().toISOString(),
    }, { merge: true });

    // Notify author
    const spark = sparkSnap.data() as Spark;
    if (spark.authorEntryNumber !== authorEntryNumber) {
      await addNotification({
        type: "comment",
        recipientEntryNumber: spark.authorEntryNumber,
        actorEntryNumber: authorEntryNumber,
        actorName: authorName,
        sparkId,
        callTitle: spark.title,
        createdAt: new Date().toISOString(),
        read: false,
      });
    }

    return newComment;
  } catch (err) {
    console.error("Failed to add comment:", err);
    throw new Error("Failed to add comment. Please try again.");
  }
}

/** Load comments for a spark from localStorage cache */
export function loadComments(sparkId: string): Comment[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`sparks_comments_v1_global_${sparkId}`);
    return raw ? (JSON.parse(raw) as Comment[]) : [];
  } catch {
    return [];
  }
}

/** Subscribe to real-time comments for a spark */
export function subscribeCommentsRealtime(sparkId: string, onUpdate: (comments: Comment[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  // Use a ref to track the current callback
  const callbackRef = { current: onUpdate };
  callbackRef.current = onUpdate;

  const listenerKey = `comments_${sparkId}`;
  if (COMMENTS_LISTENERS.has(listenerKey)) {
    return COMMENTS_LISTENERS.get(listenerKey)!;
  }

  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const commentsQuery = query(
      collection(db, "comments"),
      where("sparkId", "==", sparkId),
      orderBy("createdAt", "asc")
    );

    const unsub = onSnapshot(
      commentsQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteComments: Comment[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Omit<Comment, "id"> & { id?: string };
            remoteComments.push({ ...data, id: data.id || d.id });
          });

          // Update local cache
          localStorage.setItem(`sparks_comments_v1_global_${sparkId}`, JSON.stringify(remoteComments));
          // Use the current callback ref
          callbackRef.current(remoteComments);
        }, 300);
      },
      (error) => {
        console.warn("Comments real-time listener error:", error);
        callbackRef.current(loadComments(sparkId));
      }
    );

    const cleanup = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
      COMMENTS_LISTENERS.delete(listenerKey);
    };

    COMMENTS_LISTENERS.set(listenerKey, cleanup);
    return cleanup;
  } catch {
    return () => {};
  }
}

/** Delete a comment */
export async function deleteComment(sparkId: string, commentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "comments", commentId));

    // Update spark's commentsCount
    const commentsQuery = query(collection(db, "comments"), where("sparkId", "==", sparkId));
    const commentsSnap = await getDocs(commentsQuery);
    await setDoc(doc(db, "posts", sparkId), {
      commentsCount: commentsSnap.size,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  } catch (err) {
    console.error("Failed to delete comment:", err);
    throw new Error("Failed to delete comment. Please try again.");
  }
}

/** Toggle comment like - optimized with optimistic update */
export async function toggleCommentLike(sparkId: string, commentId: string, entryNumber: string): Promise<{ liked: boolean; likesCount: number }> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  const likeDocRef = doc(db, "comment_likes", `${commentId}_${normalizedEntry}`);
  const commentRef = doc(db, "comments", commentId);

  try {
    // OPTIMISTIC UPDATE: Update localStorage immediately for instant UI feedback
    const currentComments = loadComments(sparkId);
    const commentIndex = currentComments.findIndex((c) => c.id === commentId);
    const alreadyLiked = commentIndex >= 0 && currentComments[commentIndex].likes.includes(normalizedEntry);

    const currentLikes = commentIndex >= 0 ? currentComments[commentIndex].likes || [] : [];
    const newLikes = alreadyLiked
      ? currentLikes.filter((l) => l !== normalizedEntry)
      : [...currentLikes, normalizedEntry];
    const newLikesCount = newLikes.length;

    // Update localStorage optimistically
    if (commentIndex >= 0) {
      const updatedComment: Comment = {
        ...currentComments[commentIndex],
        likes: newLikes,
      };
      const updatedComments = [...currentComments.slice(0, commentIndex), updatedComment, ...currentComments.slice(commentIndex + 1)];
      localStorage.setItem(getUserKey(`sparks_comments_v1_global_${sparkId}`), JSON.stringify(updatedComments));
    }

    // Run transaction - only need to check like doc existence and update comment
    await runTransaction(db, async (transaction) => {
      const likeSnap = await transaction.get(likeDocRef);
      const alreadyExists = likeSnap.exists();

      // Write the like document
      if (alreadyExists) {
        transaction.delete(likeDocRef);
      } else {
        transaction.set(likeDocRef, {
          commentId,
          userEntryNumber: normalizedEntry,
          createdAt: Timestamp.now(),
        });
      }

      // Update the comment document with new likes array
      transaction.update(commentRef, {
        likes: newLikes,
      });
    });

    return { liked: !alreadyLiked, likesCount: newLikesCount };
  } catch (err) {
    console.error("Failed to toggle comment like:", err);
    throw new Error("Failed to update like. Please try again.");
  }
}

// ============================================================
// SAVED SPARKS - localStorage only (user preference)
// ============================================================

export function loadSavedSparkIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getUserKey("sparks_saved_ids_v1"));
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function toggleSavedSpark(sparkId: string): string[] {
  const saved = loadSavedSparkIds();
  const next = saved.includes(sparkId)
    ? saved.filter((id) => id !== sparkId)
    : [...saved, sparkId];
  if (typeof window !== "undefined") {
    localStorage.setItem(getUserKey("sparks_saved_ids_v1"), JSON.stringify(next));
  }
  return next;
}

// ============================================================
// TEMPLATE DRAFTS - localStorage only
// ============================================================

export function saveTemplateDraft(
  templateId: string,
  draft: { category: string; title: string; answers: Record<string, string> }
): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(getUserKey(`sparks_template_draft_${templateId}`), JSON.stringify(draft));
}

export function loadTemplateDraft(templateId: string): {
  category: string;
  title: string;
  answers: Record<string, string>;
} | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(getUserKey(`sparks_template_draft_${templateId}`));
    return raw
      ? (JSON.parse(raw) as {
          category: string;
          title: string;
          answers: Record<string, string>;
        })
      : null;
  } catch {
    return null;
  }
}

// ============================================================
// CHATS (chats collection) - Firestore-first
// ============================================================

const CHATS_LISTENERS = new Map<string, () => void>();

/** Load chats from localStorage cache (for initial render) */
export function loadChats(): Chat[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getUserKey("sparks_chats_v1"));
    const parsed = raw ? (JSON.parse(raw) as Chat[]) : [];
    return parsed.sort(
      (a, b) =>
        new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    );
  } catch {
    return [];
  }
}

/** Save chats to localStorage cache */
function saveChatsList(chats: Chat[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(getUserKey("sparks_chats_v1"), JSON.stringify(chats));
  notifyChatsUpdated();
}

/** Open or create direct chat - writes to Firestore FIRST and updates local cache immediately */
export async function openOrCreateDirectChat(params: {
  currentUserEntry: string;
  currentUserName: string;
  targetEntry: string;
  targetName: string;
  spark?: Spark | SparkPreview;
  initialMessage?: string;
  /** Set to true for system-generated welcome messages to bypass rate limit */
  bypassRateLimit?: boolean;
}): Promise<Chat> {
  const {
    currentUserName,
    targetName,
    spark,
    initialMessage,
    bypassRateLimit = false,
  } = params;

  const me = normalizeEntry(params.currentUserEntry);
  const them = normalizeEntry(params.targetEntry);
  const participants = enforceOneToOneChat([me, them]);
  const chatId = buildOneToOneChatId(participants[0], participants[1]);
  const nowISO = new Date().toISOString();

  const sparkPreview: SparkPreview | undefined = spark
    ? {
        id: spark.id,
        title: spark.title,
        category: spark.category,
        authorName: spark.authorName,
      }
    : undefined;

  try {
    const chatRef = doc(db, "chats", chatId);
    const chatSnap = await getDocFromFirestore(chatRef);

    if (chatSnap.exists()) {
      const raw = chatSnap.data() as Record<string, unknown>;
      const existingChat: Chat = {
        ...(raw as Omit<Chat, "id">),
        id: chatId,
        updatedAt: toIsoString(raw.updatedAt),
        lastMessage: {
          ...(raw.lastMessage as Chat["lastMessage"]),
          timestamp: toIsoString((raw.lastMessage as Chat["lastMessage"])?.timestamp),
        },
      };

      if (raw.status === "deleted") {
        await setDoc(chatRef, { status: "active", updatedAt: nowISO }, { merge: true });
      }

      if (initialMessage) {
        await appendChatMessage({
          chatId: existingChat.id,
          senderEntryNumber: me,
          senderName: currentUserName,
          content: initialMessage,
          sharedSpark: sparkPreview,
          bypassRateLimit,
        });
      } else if (sparkPreview && (!existingChat.referencedSpark || existingChat.referencedSpark.id !== sparkPreview.id)) {
        existingChat.referencedSpark = sparkPreview;
        existingChat.updatedAt = nowISO;
        await setDoc(
          chatRef,
          stripUndefined({ referencedSpark: sparkPreview, updatedAt: nowISO }),
          { merge: true }
        );
      }

      const currentChats = loadChats().filter((c) => c.id !== existingChat.id);
      saveChatsList([existingChat, ...currentChats]);
      return existingChat;
    }

    const newChat: Chat = {
      id: chatId,
      participants,
      participantNames: {
        [me]: currentUserName,
        [them]: targetName,
      },
      participantAvatars: {},
      lastMessage: {
        content: initialMessage
          ? sanitizeMessageContent(initialMessage)
          : sparkPreview
          ? `Conversation about "${sparkPreview.title}"`
          : "No messages yet",
        senderEntryNumber: initialMessage ? me : "",
        timestamp: nowISO,
        readBy: [me],
      },
      unreadCount: {
        [me]: 0,
        [them]: initialMessage ? 1 : 0,
      },
      ...(sparkPreview ? { referencedSpark: sparkPreview } : {}),
      updatedAt: nowISO,
    };

    await setDoc(chatRef, stripUndefined({ ...newChat, status: "active" }));

    const currentChats = loadChats().filter((c) => c.id !== newChat.id);
    saveChatsList([newChat, ...currentChats]);

    if (initialMessage) {
      const firstMsg: Message = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        chatId,
        senderEntryNumber: me,
        senderName: currentUserName,
        content: sanitizeMessageContent(initialMessage),
        ...(sparkPreview ? { sharedSpark: sparkPreview } : {}),
        readBy: [me],
        createdAt: nowISO,
      };

      await setDoc(doc(db, "messages", firstMsg.id), stripUndefined(firstMsg));
      saveChatMessages(chatId, mergeMessageLists(loadMessages(chatId), [firstMsg]));

      await addNotification({
        type: "message",
        recipientEntryNumber: them,
        actorEntryNumber: me,
        actorName: currentUserName,
        chatId,
        callTitle: firstMsg.content.slice(0, 80),
        createdAt: nowISO,
        read: false,
      });

      emitRealtimeEvent({ type: "message:new", chatId, message: firstMsg });
    }

    return newChat;
  } catch (err) {
    console.error("Failed to open/create chat:", err);
    throw new Error("Failed to create chat. Please try again.");
  }
}

/** Subscribe to real-time chats for a user - PRIMARY DATA SOURCE */
export function subscribeChatsRealtime(entryNumber: string | null | undefined, onUpdate: (chats: Chat[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  const normalized = normalizeEntry(entryNumber || "");
  if (!normalized) return () => {};

  // Use a ref to track the current callback
  const callbackRef = { current: onUpdate };
  callbackRef.current = onUpdate;

  try {
    const chatsQuery = query(
      collection(db, "chats"),
      where("participants", "array-contains", normalized)
    );

    const unsub = onSnapshot(
      chatsQuery,
      (snapshot) => {
        const remoteChats: Chat[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          if (!data || !Array.isArray(data.participants)) return;
          // Filter out soft-deleted chats
          if ((data as { status?: string }).status === "deleted") return;
          const lm = (data.lastMessage || {}) as Partial<Chat["lastMessage"]>;
          remoteChats.push({
            ...(data as Omit<Chat, "id">),
            id: (data.id as string) || d.id,
            updatedAt: toIsoString(data.updatedAt),
            lastMessage: {
              content: lm.content || "",
              senderEntryNumber: lm.senderEntryNumber || "",
              timestamp: toIsoString(lm.timestamp),
              readBy: Array.isArray(lm.readBy) ? lm.readBy : [],
            },
          });
        });

        remoteChats.sort((a, b) =>
          new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
        );

        // Remote Firestore is the source of truth (deletes sync properly)
        saveChatsList(remoteChats);
        // Use the current callback ref
        callbackRef.current(remoteChats);
      },
      (error) => {
        console.error("[Chats] Real-time listener error:", error);
        callbackRef.current(loadChats());
      }
    );

    return unsub;
  } catch (err) {
    console.error("[Chats] Failed to subscribe:", err);
    return () => {};
  }
}

// ============================================================
// MESSAGES (messages collection) - Firestore-first
// ============================================================

const MESSAGES_LISTENERS = new Map<string, () => void>();

/** Load messages for a chat from localStorage cache */
export function loadMessages(chatId: string): Message[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getUserKey("sparks_messages_v1"));
    const all = raw ? (JSON.parse(raw) as Record<string, Message[]>) : {};
    return all[chatId] || [];
  } catch {
    return [];
  }
}

/** Save messages to localStorage cache */
export function saveChatMessages(chatId: string, messages: Message[]): void {
  if (typeof window === "undefined") return;
  const raw = localStorage.getItem(getUserKey("sparks_messages_v1"));
  const all = raw ? (JSON.parse(raw) as Record<string, Message[]>) : {};
  all[chatId] = messages;
  localStorage.setItem(getUserKey("sparks_messages_v1"), JSON.stringify(all));
}

/** Subscribe to real-time messages for a chat - PRIMARY DATA SOURCE */
export function subscribeMessagesRealtime(chatId: string, onUpdate: (messages: Message[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  // Use a ref to track the current callback
  const callbackRef = { current: onUpdate };
  callbackRef.current = onUpdate;

  try {
    // Query by chatId only and sort client-side so it works even before composite index deploys
    const messagesQuery = query(
      collection(db, "messages"),
      where("chatId", "==", chatId)
    );

    const unsub = onSnapshot(
      messagesQuery,
      (snapshot) => {
        const remoteMsgs: Message[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          remoteMsgs.push({
            ...(data as Omit<Message, "id">),
            id: (data.id as string) || d.id,
            senderEntryNumber: normalizeEntry((data.senderEntryNumber as string) || ""),
            readBy: Array.isArray(data.readBy) ? (data.readBy as string[]) : [],
            createdAt: toIsoString(data.createdAt),
          });
        });

        remoteMsgs.sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );

        saveChatMessages(chatId, remoteMsgs);
        // Use the current callback ref
        callbackRef.current(remoteMsgs);
      },
      (error) => {
        console.error("[Messages] Real-time listener error:", error);
        callbackRef.current(loadMessages(chatId));
      }
    );

    return unsub;
  } catch (err) {
    console.error("[Messages] Failed to subscribe:", err);
    return () => {};
  }
}

/** Append a chat message - writes to Firestore FIRST */
export async function appendChatMessage(params: {
  chatId: string;
  senderEntryNumber: string;
  senderName: string;
  content: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  sharedSpark?: SparkPreview;
  replyTo?: MessageReplyPreview;
  /** Set to true for system-generated messages (welcome messages, auto-notifications) */
  bypassRateLimit?: boolean;
}): Promise<Message[]> {
  const {
    chatId,
    senderName,
    content,
    mediaUrl,
    mediaType,
    sharedSpark,
    replyTo,
    bypassRateLimit = false,
  } = params;
  const senderEntryNumber = normalizeEntry(params.senderEntryNumber);

  // Rate limiting for USER messages only - system messages bypass
  if (!bypassRateLimit && !checkChatRateLimit(chatId)) {
    throw new Error("Rate limit reached (30 messages/minute). Please wait a moment.");
  }

  const cleanContent = sanitizeMessageContent(content);
  if (!cleanContent && !mediaUrl && !sharedSpark) {
    return loadMessages(chatId);
  }

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const nowISO = new Date().toISOString();

  const newMsg: Message = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    chatId,
    senderEntryNumber,
    senderName,
    content: cleanContent,
    ...(mediaUrl ? { mediaUrl } : {}),
    ...(mediaType ? { mediaType } : {}),
    ...(sharedSpark ? { sharedSpark } : {}),
    ...(replyTo ? { replyTo } : {}),
    pending: isOffline,
    readBy: [senderEntryNumber],
    createdAt: nowISO,
  };

  if (!isOffline) {
    try {
      await setDoc(doc(db, "messages", newMsg.id), stripUndefined(newMsg));

      const chatRef = doc(db, "chats", chatId);
      const chatSnap = await getDocFromFirestore(chatRef);
      const lastContent =
        cleanContent ||
        (mediaType === "video"
          ? "Sent a video"
          : mediaType === "image"
          ? "Sent an image"
          : sharedSpark
          ? `Shared Spark: ${sharedSpark.title}`
          : "");

      if (chatSnap.exists()) {
        const chat = chatSnap.data() as Chat;
        const recipient = chat.participants.find((p) => normalizeEntry(p) !== senderEntryNumber);

        const unreadCount = { ...(chat.unreadCount || {}) };
        if (recipient) {
          unreadCount[recipient] = (unreadCount[recipient] || 0) + 1;
        }

        await setDoc(
          chatRef,
          stripUndefined({
            status: "active",
            lastMessage: {
              content: lastContent,
              senderEntryNumber,
              timestamp: nowISO,
              readBy: [senderEntryNumber],
            },
            unreadCount,
            updatedAt: nowISO,
          }),
          { merge: true }
        );

        if (recipient) {
          await addNotification({
            type: "message",
            recipientEntryNumber: recipient,
            actorEntryNumber: senderEntryNumber,
            actorName: senderName,
            chatId,
            callTitle: lastContent.slice(0, 80),
            createdAt: nowISO,
            read: false,
          });
        }
      }

      emitRealtimeEvent({ type: "message:new", chatId, message: newMsg });
    } catch (err) {
      console.error("Failed to send message:", err);
      throw new Error("Failed to send message. Please try again.");
    }
  } else {
    queueOfflineMessage(newMsg);
  }

  const nextMsgs = mergeMessageLists(loadMessages(chatId), [newMsg]);
  saveChatMessages(chatId, nextMsgs);

  return nextMsgs;
}

/** Mark chat as read - updates individual messages and chat unreadCount in Firestore */
export async function markChatAsRead(chatId: string, entryNumber: string): Promise<void> {
  const normalized = normalizeEntry(entryNumber);

  try {
    // Use a single batch operation to update all messages and the chat
    const msgsSnap = await getDocs(
      query(collection(db, "messages"), where("chatId", "==", chatId))
    );

    if (msgsSnap.empty) {
      // No messages, just update the chat
      const chatRef = doc(db, "chats", chatId);
      const chatSnap = await getDocFromFirestore(chatRef);
      if (chatSnap.exists()) {
        const chat = chatSnap.data() as Chat;
        const lastReadBy = Array.isArray(chat.lastMessage?.readBy) ? chat.lastMessage.readBy : [];
        if (!lastReadBy.includes(normalized) || (chat.unreadCount?.[normalized] || 0) > 0) {
          await setDoc(
            chatRef,
            stripUndefined({
              unreadCount: { ...(chat.unreadCount || {}), [normalized]: 0 },
              lastMessage: {
                ...chat.lastMessage,
                readBy: lastReadBy.includes(normalized) ? lastReadBy : [...lastReadBy, normalized],
              },
              updatedAt: new Date().toISOString(),
            }),
            { merge: true }
          );
        }
      }
    } else {
      const batch = writeBatch(db);
      let hasUnreadMessages = false;

      // Update all messages with readBy arrayUnion
      msgsSnap.forEach((d) => {
        const data = d.data() as Partial<Message>;
        const readBy = Array.isArray(data.readBy) ? data.readBy : [];
        if (!readBy.includes(normalized)) {
          batch.update(d.ref, { readBy: arrayUnion(normalized) });
          hasUnreadMessages = true;
        }
      });

      if (hasUnreadMessages) {
        // Update the chat document with final unread count = 0
        const chatRef = doc(db, "chats", chatId);
        const chatSnap = await getDocFromFirestore(chatRef);
        if (chatSnap.exists()) {
          const chat = chatSnap.data() as Chat;
          const lastReadBy = Array.isArray(chat.lastMessage?.readBy) ? chat.lastMessage.readBy : [];
          batch.update(chatRef, {
            unreadCount: { ...(chat.unreadCount || {}), [normalized]: 0 },
            lastMessage: {
              ...chat.lastMessage,
              readBy: lastReadBy.includes(normalized) ? lastReadBy : [...lastReadBy, normalized],
            },
            updatedAt: new Date().toISOString(),
          });
        }

        await batch.commit();
      } else {
        // No messages needed updating, just mark chat as read locally
      }
    }

    emitRealtimeEvent({ type: "message:read", chatId, readBy: normalized });
  } catch (err) {
    console.error("Failed to mark as read:", err);
  }

  // Optimistic local update
  const chats = loadChats();
  const updatedChats = chats.map((c) => {
    if (c.id !== chatId) return c;
    const lastReadBy = c.lastMessage.readBy.includes(normalized)
      ? c.lastMessage.readBy
      : [...c.lastMessage.readBy, normalized];
    return {
      ...c,
      lastMessage: { ...c.lastMessage, readBy: lastReadBy },
      unreadCount: { ...c.unreadCount, [normalized]: 0 },
    };
  });
  saveChatsList(updatedChats);
}

/** Toggle message reaction */
export async function toggleMessageReaction(
  chatId: string,
  messageId: string,
  emoji: string,
  entryNumber: string
): Promise<void> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  const reactionKey = `${messageId}_${emoji}_${normalizedEntry}`;
  const reactionRef = doc(db, "message_reactions", reactionKey);

  try {
    const snap = await getDocFromFirestore(reactionRef);
    const alreadyReacted = snap.exists();

    if (alreadyReacted) {
      await deleteDoc(reactionRef);
    } else {
      await setDoc(reactionRef, {
        messageId,
        chatId,
        emoji,
        userEntryNumber: normalizedEntry,
        createdAt: Timestamp.now(),
      });
    }
    // Local cache updated via listener
  } catch (err) {
    console.error("Failed to toggle reaction:", err);
    throw new Error("Failed to update reaction. Please try again.");
  }
}

/** Delete a message */
export async function deleteMessage(chatId: string, messageId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "messages", messageId));

    // Update chat's lastMessage if needed
    const chatRef = doc(db, "chats", chatId);
    const chatSnap = await getDocFromFirestore(chatRef);
    if (chatSnap.exists()) {
      const chat = chatSnap.data() as Chat;
      const messagesQuery = query(
        collection(db, "messages"),
        where("chatId", "==", chatId),
        orderBy("createdAt", "desc"),
        limit(1)
      );
      const msgsSnap = await getDocs(messagesQuery);
      const lastMsg = msgsSnap.docs[0]?.data() as Message | undefined;

      await setDoc(chatRef, {
        lastMessage: {
          content: lastMsg ? lastMsg.content || "Media / Spark" : "No messages left",
          senderEntryNumber: lastMsg ? lastMsg.senderEntryNumber : "",
          timestamp: lastMsg ? lastMsg.createdAt : chat.updatedAt,
          readBy: lastMsg ? lastMsg.readBy : [],
        },
      }, { merge: true });
    }
  } catch (err) {
    console.error("Failed to delete message:", err);
    throw new Error("Failed to delete message. Please try again.");
  }
}

/** Delete a chat */
export async function deleteChat(chatId: string): Promise<void> {
  if (typeof window === "undefined") return;

  try {
    // Mark chat as deleted in Firestore (don't actually delete to preserve history)
    await setDoc(doc(db, "chats", chatId), {
      status: "deleted",
      updatedAt: new Date().toISOString(),
    }, { merge: true });

    // Remove from local cache
    const chats = loadChats().filter((c) => c.id !== chatId);
    saveChatsList(chats);

    // Remove messages from local cache
    const raw = localStorage.getItem(getUserKey("sparks_messages_v1"));
    if (raw) {
      try {
        const all = JSON.parse(raw) as Record<string, Message[]>;
        delete all[chatId];
        localStorage.setItem(getUserKey("sparks_messages_v1"), JSON.stringify(all));
      } catch {
        // Ignore parse errors
      }
    }
    notifyChatsUpdated();
  } catch (err) {
    console.error("Failed to delete chat:", err);
  }
}

// ============================================================
// OFFLINE QUEUE
// ============================================================

function queueOfflineMessage(message: Message): void {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(getUserKey("sparks_offline_queue_v1"));
    const queue = raw ? (JSON.parse(raw) as Message[]) : [];
    queue.push(message);
    localStorage.setItem(getUserKey("sparks_offline_queue_v1"), JSON.stringify(queue));
  } catch {
    // Ignore storage quota errors
  }
}

export async function flushOfflineQueue(): Promise<number> {
  if (typeof window === "undefined" || !navigator.onLine) return 0;
  try {
    const raw = localStorage.getItem(getUserKey("sparks_offline_queue_v1"));
    const queue = raw ? (JSON.parse(raw) as Message[]) : [];
    if (queue.length === 0) return 0;

    for (const queued of queue) {
      await appendChatMessage({
        chatId: queued.chatId,
        senderEntryNumber: queued.senderEntryNumber,
        senderName: queued.senderName,
        content: queued.content,
        mediaUrl: queued.mediaUrl,
        mediaType: queued.mediaType,
        sharedSpark: queued.sharedSpark,
        replyTo: queued.replyTo,
      });
    }
    localStorage.removeItem(getUserKey("sparks_offline_queue_v1"));
    return queue.length;
  } catch {
    return 0;
  }
}

// ============================================================
// NOTIFICATIONS (notifications collection) - Firestore-first
// ============================================================

const NOTIFICATIONS_LISTENERS = new Map<string, () => void>();

/** Add notification - writes to Firestore FIRST */
export async function addNotification(notification: Omit<Notification, "id">): Promise<Notification> {
  const newNotification: Notification = {
    ...notification,
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };

  const recipient = notification.recipientEntryNumber;
  if (!recipient) return newNotification;

  try {
    // Check for duplicate
    const notifsQuery = query(
      collection(db, "notifications"),
      where("recipientEntryNumber", "==", recipient),
      where("type", "==", notification.type),
      where("actorEntryNumber", "==", notification.actorEntryNumber),
      where("read", "==", false),
      limit(1)
    );

    if (notification.sparkId) {
      // Can't add where clause for optional fields easily, check after
    }

    const snap = await getDocs(notifsQuery);
    let duplicate = false;
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as Notification;
      if (data.sparkId === notification.sparkId &&
          data.chatId === notification.chatId &&
          data.callId === notification.callId &&
          data.requestId === notification.requestId) {
        duplicate = true;
        break;
      }
    }

    if (!duplicate) {
      await setDoc(doc(db, "notifications", newNotification.id), stripUndefined(newNotification));
    }

    return newNotification;
  } catch (err) {
    console.error("Failed to add notification:", err);
    return newNotification;
  }
}

/** Load notifications from localStorage cache */
export function loadNotifications(): Notification[] {
  if (typeof window === "undefined") return [];
  try {
    const entry = getCurrentEntryNumber();
    if (!entry) return [];
    const raw = localStorage.getItem(getUserKey("sparks_notifications_v1"));
    return raw ? (JSON.parse(raw) as Notification[]) : [];
  } catch {
    return [];
  }
}

/** Save notifications to localStorage cache */
function saveNotificationsLocal(notifications: Notification[]): void {
  if (typeof window === "undefined") return;
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  localStorage.setItem(getUserKey("sparks_notifications_v1"), JSON.stringify(notifications));
  notifyNotificationsUpdated();
}

/** Subscribe to real-time notifications for current user - PRIMARY DATA SOURCE */
export function subscribeNotificationsRealtime(onUpdate: (notifications: Notification[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  const entry = getCurrentEntryNumber();
  if (!entry) return () => {};

  // Use a ref to track the current callback so we don't need to recreate the listener
  // This avoids issues with stale callbacks in cached listeners
  const callbackRef = { current: onUpdate };
  callbackRef.current = onUpdate;

  const listenerKey = `notifications_${entry}`;
  // If listener already exists, just update the callback ref
  if (NOTIFICATIONS_LISTENERS.has(listenerKey)) {
    return NOTIFICATIONS_LISTENERS.get(listenerKey)!;
  }

  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const notifsQuery = query(
      collection(db, "notifications"),
      where("recipientEntryNumber", "==", entry),
      orderBy("createdAt", "desc"),
      limit(100)
    );

    const unsub = onSnapshot(
      notifsQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteNotifs: Notification[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Omit<Notification, "id"> & { id?: string };
            remoteNotifs.push({ ...data, id: data.id || d.id });
          });

          // Update local cache
          saveNotificationsLocal(remoteNotifs);
          // Use the current callback ref
          callbackRef.current(remoteNotifs);
        }, 300);
      },
      (error) => {
        console.warn("Notifications real-time listener error:", error);
        callbackRef.current(loadNotifications());
      }
    );

    const cleanup = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
      NOTIFICATIONS_LISTENERS.delete(listenerKey);
    };

    NOTIFICATIONS_LISTENERS.set(listenerKey, cleanup);
    return cleanup;
  } catch {
    return () => {};
  }
}

/** Mark notification as read */
export async function markNotificationAsRead(notificationId: string): Promise<void> {
  try {
    await setDoc(doc(db, "notifications", notificationId), { read: true }, { merge: true });
  } catch (err) {
    console.error("Failed to mark notification as read:", err);
  }

  // Optimistic local update
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  const notifs = loadNotifications();
  const updated = notifs.map((n) =>
    n.id === notificationId ? { ...n, read: true } : n
  );
  saveNotificationsLocal(updated);
}

/** Mark all notifications as read */
export async function markAllNotificationsAsRead(): Promise<void> {
  const entry = getCurrentEntryNumber();
  if (!entry) return;

  try {
    const notifsQuery = query(
      collection(db, "notifications"),
      where("recipientEntryNumber", "==", entry),
      where("read", "==", false)
    );
    const snap = await getDocs(notifsQuery);
    const batch = writeBatch(db);
    snap.forEach((d) => batch.update(d.ref, { read: true }));
    await batch.commit();
  } catch (err) {
    console.error("Failed to mark all notifications as read:", err);
  }

  // Optimistic local update
  const notifs = loadNotifications();
  const updated = notifs.map((n) => ({ ...n, read: true }));
  saveNotificationsLocal(updated);
}

/** Delete a notification */
export async function deleteNotification(notificationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "notifications", notificationId));
  } catch (err) {
    console.error("Failed to delete notification:", err);
  }

  // Optimistic local update
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  const notifs = loadNotifications();
  const updated = notifs.filter((n) => n.id !== notificationId);
  saveNotificationsLocal(updated);
}

/** Delete notifications by requestId */
export async function deleteNotificationByRequestId(requestId: string): Promise<void> {
  if (!requestId) return;

  try {
    const notifsQuery = query(
      collection(db, "notifications"),
      where("requestId", "==", requestId)
    );
    const snap = await getDocs(notifsQuery);
    const batch = writeBatch(db);
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    console.error("Failed to delete notifications by requestId:", err);
  }

  // Optimistic local update
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  const notifs = loadNotifications();
  const updated = notifs.filter((n) => n.requestId !== requestId);
  saveNotificationsLocal(updated);
}

/** Delete all notifications for the current user */
export async function deleteAllNotifications(): Promise<void> {
  try {
    const entry = getCurrentEntryNumber();
    if (!entry) return;

    const notifsQuery = query(
      collection(db, "notifications"),
      where("recipientEntryNumber", "==", entry)
    );
    const snap = await getDocs(notifsQuery);
    if (snap.empty) return;

    const batch = writeBatch(db);
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    console.error("Failed to delete all notifications:", err);
  }

  // Optimistic local update - clear all notifications
  const currentEntry = getCurrentEntryNumber();
  if (!currentEntry) return;
  saveNotificationsLocal([]);
}

// ============================================================
// PROFILE PROPAGATION - sync name/avatar to Firestore for sparks/chats
// ============================================================

/**
 * Update all of a user's sparks in Firestore with name/avatar changes.
 * This ensures their posted sparks display the new name/avatar immediately.
 */
export async function syncSparkAuthorChangesToFirestore(params: {
  entryNumber: string;
  name?: string;
  avatarUrl?: string;
}): Promise<void> {
  if (typeof window === "undefined") return;
  const { entryNumber, name, avatarUrl } = params;
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized || (!name && avatarUrl === undefined)) return;

  try {
    // Get all the user's sparks from localStorage
    const sparks = loadSparks().filter((s) => s.authorEntryNumber === normalized);
    if (sparks.length === 0) return;

    // Batch update all sparks
    const batch = writeBatch(db);
    for (const spark of sparks) {
      const sparkRef = doc(db, "posts", spark.id);
      const updates: Record<string, unknown> = {};
      if (name !== undefined && name !== spark.authorName) {
        updates.authorName = name;
      }
      if (avatarUrl !== undefined) {
        updates.authorAvatarUrl = avatarUrl;
      }
      updates.updatedAt = new Date().toISOString();
      if (Object.keys(updates).length > 0) {
        batch.update(sparkRef, updates);
      }
    }

    if (sparks.some((s) => s.authorEntryNumber === normalized)) {
      await batch.commit();
    }
  } catch (err) {
    console.warn("[Profile Sync] Failed to sync spark author changes to Firestore:", err);
  }
}

/**
 * Update all chats where the user is a participant with name/avatar changes.
 * This ensures their name/avatar displays correctly in other users' chat lists.
 */
export async function syncChatParticipantChangesToFirestore(params: {
  entryNumber: string;
  name?: string;
  avatarUrl?: string;
}): Promise<void> {
  if (typeof window === "undefined") return;
  const { entryNumber, name, avatarUrl } = params;
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized || (!name && avatarUrl === undefined)) return;

  try {
    const chats = loadChats();
    const batch = writeBatch(db);

    for (const chat of chats) {
      // Check if this user is a participant
      if (!chat.participants.includes(normalized)) continue;

      const chatRef = doc(db, "chats", chat.id);
      const updates: Record<string, unknown> = {};

      // Update participantNames
      if (name !== undefined && chat.participantNames[normalized] !== name) {
        updates[`participantNames.${normalized}`] = name;
      }

      // Update participantAvatars
      if (avatarUrl !== undefined) {
        updates[`participantAvatars.${normalized}`] = avatarUrl;
      }

      updates.updatedAt = new Date().toISOString();

      if (Object.keys(updates).length > 0) {
        batch.update(chatRef, updates);
      }
    }

    // Check if any chats were updated by looking at localStorage cache
    const chatsNeedingUpdate = chats.filter((c) => c.participants.includes(normalized));
    if (chatsNeedingUpdate.length > 0) {
      // Get the batch size - Firestore allows max 500 operations per batch
      // For now, just commit what we have (unlikely to hit limit with name/avatar updates)
      await batch.commit();
    }
  } catch (err) {
    console.warn("[Profile Sync] Failed to sync chat participant changes to Firestore:", err);
  }
}

/**
 * Sync all user's chats to Firestore (for when join requests are accepted
 * and the user needs to be added as a participant).
 */
export async function syncChatsForNewParticipant(params: {
  entryNumber: string;
  chatIds: string[];
}): Promise<void> {
  if (typeof window === "undefined") return;
  const { entryNumber, chatIds } = params;
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized || chatIds.length === 0) return;

  try {
    const batch = writeBatch(db);

    for (const chatId of chatIds) {
      const chat = loadChats().find((c) => c.id === chatId);
      if (!chat) continue;
      if (!chat.participants.includes(normalized)) continue;

      const chatRef = doc(db, "chats", chatId);
      const updates: Record<string, unknown> = {
        updatedAt: new Date().toISOString(),
      };

      // Ensure the user is in participantNames
      if (!chat.participantNames[normalized]) {
        updates[`participantNames.${normalized}`] = normalized;
      }

      // Reset unread count for new participant
      if (!chat.unreadCount[normalized]) {
        updates[`unreadCount.${normalized}`] = 0;
      }

      batch.update(chatRef, updates);
    }

    await batch.commit();
  } catch (err) {
    console.warn("[Profile Sync] Failed to sync chats for new participant:", err);
  }
}

export function propagateUserProfileChange(params: {
  entryNumber: string;
  name?: string;
  avatarUrl?: string;
  bio?: string;
  coverUrl?: string;
}): void {
  if (typeof window === "undefined") return;
  const { entryNumber, name, avatarUrl, bio, coverUrl } = params;
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized || (!name && avatarUrl === undefined && bio === undefined && coverUrl === undefined)) return;

  // Only update local cache for immediate UI feedback
  // Firestore documents will be updated via their respective real-time listeners

  // Sparks - local cache update
  try {
    const sparks = loadSparks().map((s) =>
      s.authorEntryNumber === normalized
        ? {
            ...s,
            ...(name ? { authorName: name } : {}),
            ...(avatarUrl !== undefined ? { authorAvatarUrl: avatarUrl } : {}),
          }
        : s
    );
    localStorage.setItem("sparks_posts_v1_global", JSON.stringify(sparks));
  } catch {
    // Ignore
  }

  // Update all user's sparks in Firestore with the new name/avatar
  syncSparkAuthorChangesToFirestore({ entryNumber: normalized, name, avatarUrl });

  // Chats - local cache update
  try {
    const chats = loadChats().map((c) => {
      if (!c.participants.includes(normalized)) return c;
      return {
        ...c,
        ...(name ? { participantNames: { ...c.participantNames, [normalized]: name } } : {}),
        ...(avatarUrl !== undefined ? { participantAvatars: { ...c.participantAvatars, [normalized]: avatarUrl } } : {}),
      };
    });
    saveChatsList(chats);

    // Update all chats in Firestore
    syncChatParticipantChangesToFirestore({ entryNumber: normalized, name, avatarUrl });
  } catch {
    // Ignore
  }

  // Notifications - local cache only
  try {
    const entry = getCurrentEntryNumber();
    if (entry) {
      const raw = localStorage.getItem(getUserKey("sparks_notifications_v1"));
      if (raw) {
        const notifs = JSON.parse(raw) as Notification[];
        const updated = notifs.map((n) =>
          n.actorEntryNumber === normalized
            ? {
                ...n,
                ...(name ? { actorName: name } : {}),
                ...(avatarUrl !== undefined ? { actorAvatarUrl: avatarUrl } : {}),
              }
            : n
        );
        localStorage.setItem(getUserKey("sparks_notifications_v1"), JSON.stringify(updated));
      }
    }
  } catch {
    // Ignore
  }

  // Dispatch events for other tabs to pick up changes
  window.dispatchEvent(new Event("sparks:posts-updated"));
  window.dispatchEvent(new Event("sparks:notifications-updated"));
  window.dispatchEvent(new Event("sparks:user-updated"));
}

// ============================================================
// CACHE MANAGEMENT (cleanup and size limits for 2000 users)
// ============================================================

const MAX_NOTIFICATIONS = 500;
const MAX_MESSAGES_PER_CHAT = 100;
const CACHE_TTL_HOURS = 24;

/**
 * Clean up old or excessive cached data to prevent localStorage quota issues.
 * Call this periodically or on app startup.
 */
export function cleanupCaches(): void {
  if (typeof window === "undefined") return;

  const now = Date.now();
  const cutoff = new Date(now - CACHE_TTL_HOURS * 60 * 60 * 1000);

  // Clean notifications
  try {
    const notifs = loadNotifications();
    if (notifs.length > MAX_NOTIFICATIONS) {
      const cleaned = notifs.slice(0, MAX_NOTIFICATIONS);
      saveNotificationsLocal(cleaned);
    }
    // Remove old notifications by date
    const recent = notifs.filter(n => new Date(n.createdAt) > cutoff);
    if (recent.length !== notifs.length) {
      saveNotificationsLocal(recent.slice(0, MAX_NOTIFICATIONS));
    }
  } catch {}

  // Clean messages
  try {
    const raw = localStorage.getItem(getUserKey("sparks_messages_v1"));
    if (raw) {
      const all = JSON.parse(raw) as Record<string, Message[]>;
      let changed = false;
      for (const chatId of Object.keys(all)) {
        if (all[chatId].length > MAX_MESSAGES_PER_CHAT) {
          all[chatId] = all[chatId].slice(0, MAX_MESSAGES_PER_CHAT);
          changed = true;
        }
        all[chatId] = all[chatId].filter(m => new Date(m.createdAt) > cutoff);
        if (!all[chatId].length) {
          delete all[chatId];
          changed = true;
        }
      }
      if (changed) {
        localStorage.setItem(getUserKey("sparks_messages_v1"), JSON.stringify(all));
      }
    }
  } catch {}

  // Clean profile cache
  try {
    const raw = localStorage.getItem("sparksp_profile_cache_v1");
    if (raw) {
      const cache = JSON.parse(raw) as Record<string, any>;
      let changed = false;
      for (const entry of Object.keys(cache)) {
        if (new Date(cache[entry]?.joinedAt || 0) < cutoff) {
          // Keep recently joined users, remove very old entries
          if (cache[entry]?.joinedAt) {
            // Keep if joined recently
          } else {
            delete cache[entry];
            changed = true;
          }
        }
      }
      if (changed) {
        localStorage.setItem("sparksp_profile_cache_v1", JSON.stringify(cache));
      }
    }
  } catch {}
}

// Run cleanup on app load (non-blocking)
if (typeof window !== "undefined") {
  setTimeout(() => {
    try { cleanupCaches(); } catch {}
  }, 5000);
}

/**
 * Union two chat lists by id. The most recently updated version of each chat
 * wins, and entries missing from one side are kept.
 */
export function mergeChatLists(local: Chat[], remote: Chat[]): Chat[] {
  const byId = new Map<string, Chat>();
  for (const chat of local) byId.set(chat.id, chat);
  for (const chat of remote) {
    const existing = byId.get(chat.id);
    if (!existing) {
      byId.set(chat.id, chat);
      continue;
    }
    const existingTs = new Date(existing.updatedAt || 0).getTime();
    const remoteTs = new Date(chat.updatedAt || 0).getTime();
    if (remoteTs >= existingTs) {
      byId.set(chat.id, {
        ...existing,
        ...chat,
        unreadCount: { ...(chat.unreadCount || {}), ...(existing.unreadCount || {}) },
        participantNames: { ...(chat.participantNames || {}), ...(existing.participantNames || {}) },
        participantAvatars: { ...(chat.participantAvatars || {}), ...(existing.participantAvatars || {}) },
      });
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  );
}

/**
 * Union two message lists by id (deduped, ascending by createdAt).
 */
export function mergeMessageLists(local: Message[], remote: Message[]): Message[] {
  const byId = new Map<string, Message>();
  for (const m of local) byId.set(m.id, m);
  for (const m of remote) {
    const existing = byId.get(m.id);
    byId.set(m.id, existing ? { ...existing, ...m, pending: m.pending ?? existing.pending } : m);
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

/**
 * Union two call lists by id (deduped, most recent updatedAt wins).
 */
export function mergeCallsLists<T extends { id: string; createdAt: string; updatedAt: string }>(local: T[], remote: T[]): T[] {
  const byId = new Map<string, T>();
  for (const c of local) byId.set(c.id, c);
  for (const c of remote) {
    const existing = byId.get(c.id);
    if (!existing) {
      byId.set(c.id, c);
      continue;
    }
    const existingTs = new Date(existing.updatedAt || 0).getTime();
    const remoteTs = new Date(c.updatedAt || 0).getTime();
    if (remoteTs >= existingTs) {
      byId.set(c.id, c);
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

// ============================================================
// LEGACY PULL FUNCTIONS (for backward compatibility)
// ============================================================

/** Pull Sparks from Firestore and merge into localStorage */
export async function pullSparksFromFirestore(): Promise<Spark[]> {
  if (typeof window === "undefined") return loadSparks();
  try {
    const postsQuery = query(
      collection(db, "posts"),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    const snap = await Promise.race([
      getDocs(postsQuery),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!snap || snap.empty) return loadSparks();

    const remoteSparks: Spark[] = [];
    snap.forEach((d) => {
      const data = d.data() as Omit<Spark, "id"> & { id?: string };
      remoteSparks.push({ ...data, id: data.id || d.id });
    });

    // Merge: remote wins for same ID, but keep local-only ones
    const localSparks = loadSparks();
    const byId = new Map<string, Spark>();
    for (const s of localSparks) byId.set(s.id, s);
    for (const s of remoteSparks) {
      const existing = byId.get(s.id);
      if (!existing || new Date(s.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
        byId.set(s.id, s);
      }
    }
    const merged = Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    localStorage.setItem("sparks_posts_v1_global", JSON.stringify(merged));
    return merged;
  } catch {
    return loadSparks();
  }
}

/** Pull messages for a specific chat from Firestore and merge into localStorage */
export async function pullMessagesFromFirestore(chatId: string): Promise<Message[]> {
  if (typeof window === "undefined") return [];
  try {
    const msgsSnap = await Promise.race([
      getDocs(query(collection(db, "messages"), where("chatId", "==", chatId), orderBy("createdAt", "asc"))),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!msgsSnap || msgsSnap.empty) return loadMessages(chatId);

    const remoteMsgs: Message[] = [];
    msgsSnap.forEach((d) => {
      const data = d.data() as Omit<Message, "id"> & { id?: string };
      remoteMsgs.push({ ...data, id: data.id || d.id });
    });

    const merged = mergeMessageLists(loadMessages(chatId), remoteMsgs);
    saveChatMessages(chatId, merged);
    return merged;
  } catch {
    return loadMessages(chatId);
  }
}

/** Pull this user's conversations from Firestore and merge into localStorage */
export async function pullChatsFromFirestore(entryNumber: string): Promise<Chat[]> {
  if (typeof window === "undefined") return [];
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return [];
  try {
    const chatsSnap = await Promise.race([
      getDocs(query(collection(db, "chats"), where("participants", "array-contains", normalized))),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (!chatsSnap || chatsSnap.empty) return loadChats();

    const remoteChats: Chat[] = [];
    chatsSnap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      if (!data || !Array.isArray(data.participants)) return;
      if (data.status === "deleted") return;
      const lm = (data.lastMessage || {}) as Partial<Chat["lastMessage"]>;
      remoteChats.push({
        ...(data as Omit<Chat, "id">),
        id: (data.id as string) || d.id,
        updatedAt: toIsoString(data.updatedAt),
        lastMessage: {
          content: lm.content || "",
          senderEntryNumber: lm.senderEntryNumber || "",
          timestamp: toIsoString(lm.timestamp),
          readBy: Array.isArray(lm.readBy) ? lm.readBy : [],
        },
      });
    });

    // Hydrate each conversation's messages from Firestore as well.
    for (const chat of remoteChats) {
      try {
        const msgsSnap = await Promise.race([
          getDocs(query(collection(db, "messages"), where("chatId", "==", chat.id))),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
        ]);
        if (!msgsSnap || msgsSnap.empty) continue;
        const remoteMsgs: Message[] = [];
        msgsSnap.forEach((d) => {
          const data = d.data() as Omit<Message, "id"> & { id?: string };
          remoteMsgs.push({ ...data, id: data.id || d.id });
        });
        saveChatMessages(chat.id, mergeMessageLists(loadMessages(chat.id), remoteMsgs));
      } catch {
        // Keep local messages for this chat
      }
    }

    const merged = mergeChatLists(loadChats(), remoteChats);
    saveChatsList(merged);
    return merged;
  } catch {
    return loadChats();
  }
}

// ============================================================
// CHAT HELPERS
// ============================================================

export function startOrOpenSparkChat(params: {
  currentUserEntry: string;
  currentUserName: string;
  spark: Spark;
}): Promise<Chat> {
  return openOrCreateDirectChat({
    currentUserEntry: params.currentUserEntry,
    currentUserName: params.currentUserName,
    targetEntry: params.spark.authorEntryNumber,
    targetName: params.spark.authorName,
    spark: params.spark,
  });
}

// ============================================================
// MODERATION — Deletion Requests (admin -> operator approval)
// ============================================================

/** Submit a deletion request for a spark or call. Admin-only action. */
export async function requestSparkDeletion(
  targetType: 'spark' | 'call',
  targetId: string,
  targetTitle: string,
  targetAuthorEntryNumber: string,
  reason?: string
): Promise<DeletionRequest | null> {
  if (typeof window === "undefined") return null;

  try {
    const actorEntryNumber = getCurrentEntryNumber() || '';
    const actorRole = getCurrentUserRole();
    const actorName = getSession()?.name || actorEntryNumber;

    if (actorRole !== 'admin' && actorRole !== 'operator') {
      throw new Error("Only admins and operators can request deletions.");
    }

    // Operators don't need to request - they can delete directly
    if (actorRole === 'operator') {
      if (targetType === 'spark') {
        await deleteSpark(targetId);
      } else {
        // connect-storage imports this module, so load deleteCall lazily to avoid a cycle
        const { deleteCall: fsDeleteCall } = await import("./connect-storage");
        fsDeleteCall(targetId);
      }
      return null;
    }

    const now = new Date().toISOString();
    const requestId = `mod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const deletionRequest: DeletionRequest = {
      id: requestId,
      targetType,
      targetId,
      targetTitle,
      targetAuthorEntryNumber,
      requestedByEntryNumber: actorEntryNumber,
      requestedByName: actorName,
      reason,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    };

    // Write to Firestore
    await setDoc(doc(db, "moderation_requests", requestId), stripUndefined(deletionRequest));

    // Notify ALL operators
    const operators = await getOperatorEntries();
    for (const opEntry of operators) {
      if (opEntry !== actorEntryNumber) {
        await addNotification({
          type: 'deletion-request',
          recipientEntryNumber: opEntry,
          actorEntryNumber,
          actorName,
          actorAvatarUrl: getSession()?.avatarUrl,
          sparkId: targetType === 'spark' ? targetId : undefined,
          callId: targetType === 'call' ? targetId : undefined,
          callTitle: targetTitle,
          moderationId: requestId,
          createdAt: now,
          read: false,
        });
      }
    }

    return deletionRequest;
  } catch (err) {
    console.error("Failed to request deletion:", err);
    throw err;
  }
}

/** Get all operator entry numbers (bootstrap + Firestore) */
export async function getOperatorEntries(): Promise<string[]> {
  const entries = new Set<string>();

  // Add bootstrap operators
  BOOTSTRAP_OPERATOR_ENTRIES.forEach((e) => entries.add(e));

  // Add from Firestore
  try {
    const opsQuery = query(collection(db, "users"), where("role", "==", "operator"));
    const snap = await getDocs(opsQuery);
    snap.forEach((d) => entries.add(d.id));
  } catch {
    // Ignore errors, return what we have
  }

  return Array.from(entries);
}

/** Load all deletion requests from localStorage cache */
export function loadDeletionRequests(): DeletionRequest[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem("sparks_moderation_requests_v1");
    return raw ? (JSON.parse(raw) as DeletionRequest[]) : [];
  } catch {
    return [];
  }
}

/** Subscribe to real-time deletion requests for operators */
export function subscribeDeletionRequests(onUpdate: (requests: DeletionRequest[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  try {
    const requestsQuery = query(
      collection(db, "moderation_requests"),
      orderBy("createdAt", "desc"),
      limit(50)
    );

    const unsub = onSnapshot(
      requestsQuery,
      (snapshot) => {
        const remoteRequests: DeletionRequest[] = snapshot.docs.map((d) =>
          stripUndefined({ ...(d.data() as DeletionRequest), id: d.id })
        );
        remoteRequests.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        try {
          localStorage.setItem("sparks_moderation_requests_v1", JSON.stringify(remoteRequests));
        } catch {
          // Ignore
        }
        onUpdate(remoteRequests);
      },
      (error) => {
        console.error("[Moderation] Real-time listener error:", error);
        onUpdate(loadDeletionRequests());
      }
    );

    return unsub;
  } catch (error) {
    console.error("[Moderation] Failed to subscribe:", error);
    onUpdate(loadDeletionRequests());
    return () => {};
  }
}

/** Resolve a deletion request (approve/reject). Operator-only. */
export async function resolveDeletionRequest(
  requestId: string,
  action: 'approved' | 'rejected',
  actorEntryNumber: string
): Promise<boolean> {
  if (typeof window === "undefined") return false;

  try {
    const actorRole = getUserRoleFor(actorEntryNumber);
    if (actorRole !== 'operator') {
      throw new Error("Only operators can resolve deletion requests.");
    }

    const requestRef = doc(db, "moderation_requests", requestId);
    const snap = await getDocFromFirestore(requestRef);
    if (!snap.exists()) {
      throw new Error("Deletion request not found.");
    }

    const request = snap.data() as DeletionRequest;
    if (request.status !== 'pending') {
      throw new Error("This request has already been resolved.");
    }

    const now = new Date().toISOString();
    const actorName = getSession()?.name || actorEntryNumber;

    if (action === 'approved') {
      // Perform the actual deletion
      if (request.targetType === 'spark') {
        await deleteSpark(request.targetId);
      } else {
        const { deleteCall: fsDeleteCall } = await import("./connect-storage");
        fsDeleteCall(request.targetId);
      }

      await setDoc(requestRef, stripUndefined({
        status: 'approved',
        resolvedByEntryNumber: actorEntryNumber,
        resolvedAt: now,
        updatedAt: now,
      }), { merge: true });

      // Notify the requesting admin
      await addNotification({
        type: 'deletion-approved',
        recipientEntryNumber: request.requestedByEntryNumber,
        actorEntryNumber,
        actorName,
        actorAvatarUrl: getSession()?.avatarUrl,
        sparkId: request.targetType === 'spark' ? request.targetId : undefined,
        callId: request.targetType === 'call' ? request.targetId : undefined,
        callTitle: request.targetTitle,
        moderationId: requestId,
        createdAt: now,
        read: false,
      });
    } else {
      // Rejected
      await setDoc(requestRef, stripUndefined({
        status: 'rejected',
        resolvedByEntryNumber: actorEntryNumber,
        resolvedAt: now,
        updatedAt: now,
      }), { merge: true });

      // Notify the requesting admin
      await addNotification({
        type: 'deletion-request',
        recipientEntryNumber: request.requestedByEntryNumber,
        actorEntryNumber,
        actorName,
        actorAvatarUrl: getSession()?.avatarUrl,
        sparkId: request.targetType === 'spark' ? request.targetId : undefined,
        callId: request.targetType === 'call' ? request.targetId : undefined,
        callTitle: `${request.targetTitle} (rejected)`,
        moderationId: requestId,
        createdAt: now,
        read: false,
      });
    }

    return true;
  } catch (err) {
    console.error("Failed to resolve deletion request:", err);
    throw err;
  }
}

/** Load all chats for moderation (operator read-all-chats) — bypasses participant filter */
export async function loadChatsForModeration(): Promise<Chat[]> {
  if (typeof window === "undefined") return [];

  try {
    const chatsQuery = query(collection(db, "chats"));
    const snap = await getDocs(chatsQuery);
    const chats: Chat[] = [];
    snap.forEach((d) => {
      const data = d.data() as Record<string, unknown>;
      if (!data || !Array.isArray(data.participants)) return;
      if (data.status === "deleted") return;
      const lm = (data.lastMessage || {}) as Partial<Chat["lastMessage"]>;
      chats.push({
        ...(data as Omit<Chat, "id">),
        id: (data.id as string) || d.id,
        updatedAt: toIsoString(data.updatedAt),
        lastMessage: {
          content: lm.content || "",
          senderEntryNumber: lm.senderEntryNumber || "",
          timestamp: toIsoString(lm.timestamp),
          readBy: Array.isArray(lm.readBy) ? lm.readBy : [],
        },
      });
    });
    chats.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    return chats;
  } catch (err) {
    console.error("Failed to load chats for moderation:", err);
    return [];
  }
}

/** Subscribe to ALL chats for operator moderation view */
export function subscribeChatsForModeration(onUpdate: (chats: Chat[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  try {
    const chatsQuery = query(collection(db, "chats"));

    const unsub = onSnapshot(
      chatsQuery,
      async (snapshot) => {
        const remoteChats: Chat[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          if (!data || !Array.isArray(data.participants)) return;
          if (data.status === "deleted") return;
          const lm = (data.lastMessage || {}) as Partial<Chat["lastMessage"]>;
          remoteChats.push({
            ...(data as Omit<Chat, "id">),
            id: (data.id as string) || d.id,
            updatedAt: toIsoString(data.updatedAt),
            lastMessage: {
              content: lm.content || "",
              senderEntryNumber: lm.senderEntryNumber || "",
              timestamp: toIsoString(lm.timestamp),
              readBy: Array.isArray(lm.readBy) ? lm.readBy : [],
            },
          });
        });

        // Sort by updatedAt
        remoteChats.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());

        // Merge with local
        const merged = mergeChatLists(loadChats(), remoteChats);
        saveChatsList(merged);
        onUpdate(merged);
      },
      (error) => {
        console.error("[Moderation] Chats listener error:", error);
        onUpdate(loadChats());
      }
    );

    return unsub;
  } catch (error) {
    console.error("[Moderation] Failed to subscribe:", error);
    onUpdate(loadChats());
    return () => {};
  }
}

/** Get all messages for a chat (read-only, no mark-as-read) — for operator chat viewer.
 * Uses the local cache only; subscribeMessagesReadOnly fills it from Firestore. */
export function loadAllMessagesForChat(chatId: string): Message[] {
  return loadMessages(chatId);
}

/** Subscribe to messages for a chat (read-only mode - never marks as read) */
export function subscribeMessagesReadOnly(chatId: string, onUpdate: (messages: Message[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  try {
    const messagesQuery = query(
      collection(db, "messages"),
      where("chatId", "==", chatId)
    );

    const unsub = onSnapshot(
      messagesQuery,
      (snapshot) => {
        const remoteMsgs: Message[] = [];
        snapshot.forEach((d) => {
          const data = d.data() as Record<string, unknown>;
          remoteMsgs.push({
            ...(data as Omit<Message, "id">),
            id: (data.id as string) || d.id,
            senderEntryNumber: normalizeEntry((data.senderEntryNumber as string) || ""),
            readBy: Array.isArray(data.readBy) ? (data.readBy as string[]) : [],
            createdAt: toIsoString(data.createdAt),
          });
        });

        remoteMsgs.sort(
          (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );

        saveChatMessages(chatId, remoteMsgs);
        onUpdate(remoteMsgs);
      },
      (error) => {
        console.error("[Moderation] Messages listener error:", error);
        onUpdate(loadAllMessagesForChat(chatId));
      }
    );

    return unsub;
  } catch (err) {
    console.error("[Moderation] Failed to subscribe to messages:", err);
    onUpdate(loadAllMessagesForChat(chatId));
    return () => {};
  }
}