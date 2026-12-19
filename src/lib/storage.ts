import { Chat, Comment, Message, MessageReplyPreview, Spark, SparkPreview, Notification } from "@/types/index";
import { SEED_SPARKS } from "./constants";
import { emitRealtimeEvent } from "./realtime";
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
const RATE_LIMIT_PER_MIN = 30;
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
  const windowStart = now - 60_000;
  const prev = (rateLimitBuckets.get(chatId) || []).filter((ts) => ts > windowStart);
  if (prev.length >= RATE_LIMIT_PER_MIN) {
    rateLimitBuckets.set(chatId, prev);
    return false;
  }
  prev.push(now);
  rateLimitBuckets.set(chatId, prev);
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

const SPARKS_LISTENERS = new Map<string, () => void>();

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
    await setDoc(doc(db, "posts", newSpark.id), newSpark);
  } catch (err) {
    console.error("Failed to write spark to Firestore:", err);
    throw new Error("Failed to create spark. Please try again.");
  }

  // Local cache will be updated via real-time listener
  // For immediate UI feedback, also update localStorage optimistically
  if (typeof window !== "undefined") {
    const current = loadSparks();
    const updated = [newSpark, ...current];
    localStorage.setItem("sparks_posts_v1_global", JSON.stringify(updated));
    window.dispatchEvent(new Event("sparks:posts-updated"));
  }

  return newSpark;
}

/** Toggle spark like - uses transaction for atomicity */
export async function toggleSparkLike(sparkId: string, entryNumber: string): Promise<{ liked: boolean; likesCount: number }> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  const likeDocRef = doc(db, "likes", `${sparkId}_${normalizedEntry}`);
  const sparkRef = doc(db, "posts", sparkId);

  try {
    return await runTransaction(db, async (transaction) => {
      // Read the like document and spark document in transaction
      const likeSnap = await transaction.get(likeDocRef);
      const sparkSnap = await transaction.get(sparkRef);

      if (!sparkSnap.exists()) {
        throw new Error("Spark not found");
      }

      const alreadyLiked = likeSnap.exists();
      const sparkData = sparkSnap.data() as Spark;

      // Get current likes array
      const currentLikes = sparkData.likes || [];

      // Compute new state
      const newLikes = alreadyLiked
        ? currentLikes.filter((l) => l !== normalizedEntry)
        : [...currentLikes, normalizedEntry];
      const newLikesCount = newLikes.length;

      // Write the like document
      if (alreadyLiked) {
        transaction.delete(likeDocRef);
      } else {
        transaction.set(likeDocRef, {
          sparkId,
          userEntryNumber: normalizedEntry,
          createdAt: Timestamp.now(),
        });
      }

      // Update the spark document with new likes array (count is derived from array length)
      transaction.update(sparkRef, {
        likes: newLikes,
        updatedAt: Timestamp.now(),
      });

      // Prepare notification data (execute outside transaction)
      const shouldNotify = sparkData.authorEntryNumber !== normalizedEntry;
      const authorEntryNumber = sparkData.authorEntryNumber;
      const sparkTitle = sparkData.title;
      const actorName = (getSessionSafe()?.name) || normalizedEntry;

      return {
        liked: !alreadyLiked,
        likesCount: newLikesCount,
        shouldNotify,
        authorEntryNumber,
        sparkTitle,
        actorName
      };
    }).then(async (result) => {
      // Send notification outside transaction
      if (result.shouldNotify) {
        await addNotification({
          type: "like",
          recipientEntryNumber: result.authorEntryNumber,
          actorEntryNumber: normalizedEntry,
          actorName: result.actorName,
          sparkId,
          callTitle: result.sparkTitle,
          createdAt: new Date().toISOString(),
          read: false,
        });
      }
      return { liked: result.liked, likesCount: result.likesCount };
    });
  } catch (err) {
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

/** Subscribe to real-time Sparks updates from Firestore - PRIMARY DATA SOURCE */
export function subscribeSparksRealtime(onUpdate: (sparks: Spark[]) => void): () => void {
  if (typeof window === "undefined") return () => {};

  const listenerKey = "sparks_global";
  if (SPARKS_LISTENERS.has(listenerKey)) {
    return SPARKS_LISTENERS.get(listenerKey)!;
  }

  // Ensure Firestore is seeded before subscribing
  seedFirestoreIfNeeded();

  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const postsQuery = query(
      collection(db, "posts"),
      orderBy("createdAt", "desc"),
      limit(100)
    );

    let remoteSparks: Spark[] = [];

    /**
     * Merge remote sparks with local localStorage cache.
     * Remote data takes precedence for existing sparks,
     * but local-only additions are preserved.
     */
    const mergeAndNotify = () => {
      const localSparks = loadSparks();
      const mergedSparks: Spark[] = [];
      const seenIds = new Set<string>();

      // First, process remote sparks (remote takes precedence for updates)
      for (const remote of remoteSparks) {
        seenIds.add(remote.id);
        const local = localSparks.find(l => l.id === remote.id);

        mergedSparks.push({
          ...remote,
          // likesCount computed from likes array length
          commentsCount: local?.commentsCount ?? remote.commentsCount ?? 0,
          sharesCount: local?.sharesCount ?? remote.sharesCount ?? 0,
          savesCount: local?.savesCount ?? remote.savesCount ?? 0,
        });
      }

      // Preserve any local sparks not in remote (local-only additions)
      for (const local of localSparks) {
        if (!seenIds.has(local.id)) {
          mergedSparks.push(local);
        }
      }

      // Sort by createdAt descending
      mergedSparks.sort((a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      // Update localStorage cache
      try {
        localStorage.setItem("sparks_posts_v1_global", JSON.stringify(mergedSparks));
      } catch {
        // Ignore storage errors
      }

      // Notify subscribers
      onUpdate(mergedSparks);
    };

    const unsubPosts = onSnapshot(
      postsQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          remoteSparks = [];
          snapshot.forEach((doc) => {
            const data = doc.data() as Omit<Spark, "id"> & { id?: string };
            remoteSparks.push({ ...data, id: data.id || doc.id });
          });
          mergeAndNotify();
        }, 100);
      },
      (error) => {
        console.warn("Sparks real-time listener error:", error);
        // Gracefully fall back to localStorage cache on error
        try {
          const localSparks = loadSparks();
          onUpdate(localSparks);
        } catch {
          onUpdate(SEED_SPARKS);
        }
      }
    );

    const cleanup = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubPosts();
      SPARKS_LISTENERS.delete(listenerKey);
    };

    SPARKS_LISTENERS.set(listenerKey, cleanup);
    // Start listening immediately - don't wait
    return cleanup;
  } catch (error) {
    console.warn("Failed to subscribe to sparks realtime:", error);
    // Fall back to localStorage on any error
    try {
      onUpdate(loadSparks());
    } catch {
      onUpdate(SEED_SPARKS);
    }
    return () => {};
  }
}

/** Delete a spark */
export async function deleteSpark(sparkId: string): Promise<void> {
  if (typeof window === "undefined") return;

  try {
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

    // Local cache updated via listener
  } catch (err) {
    console.error("Failed to delete spark:", err);
    throw new Error("Failed to delete spark. Please try again.");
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
    if (spark.authorEntryNumber !== editorEntryNumber) {
      throw new Error("You can only edit your own Sparks.");
    }

    const nextTitle = updates.title?.trim();
    const nextBody = updates.body;
    const nextCategory = updates.category?.trim();

    if (nextTitle !== undefined && !nextTitle) {
      throw new Error("Title cannot be empty.");
    }
    if (nextBody !== undefined && !nextBody.trim()) {
      throw new Error("Spark content cannot be empty.");
    }

    const updateData: Record<string, unknown> = { updatedAt: Timestamp.now() };
    if (nextTitle !== undefined) updateData.title = nextTitle.slice(0, 120);
    if (nextBody !== undefined) updateData.body = nextBody.trim().slice(0, 5000);
    if (nextCategory) updateData.category = nextCategory;

    await setDoc(sparkRef, updateData, { merge: true });

    // Local cache updated via listener
    return { ...spark, ...updateData, updatedAt: new Date().toISOString() } as Spark;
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
    await setDoc(doc(db, "comments", newComment.id), newComment);

    // Update spark's commentsCount
    const commentsQuery = query(collection(db, "comments"), where("sparkId", "==", sparkId));
    const commentsSnap = await getDocs(commentsQuery);
    await setDoc(doc(db, "posts", sparkId), {
      commentsCount: commentsSnap.size,
      updatedAt: now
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
          onUpdate(remoteComments);
        }, 300);
      },
      (error) => {
        console.warn("Comments real-time listener error:", error);
        onUpdate(loadComments(sparkId));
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
      updatedAt: Timestamp.now()
    }, { merge: true });
  } catch (err) {
    console.error("Failed to delete comment:", err);
    throw new Error("Failed to delete comment. Please try again.");
  }
}

/** Toggle comment like - uses transaction for atomicity */
export async function toggleCommentLike(sparkId: string, commentId: string, entryNumber: string): Promise<void> {
  const normalizedEntry = entryNumber.trim().toUpperCase();
  const likeDocRef = doc(db, "comment_likes", `${commentId}_${normalizedEntry}`);
  const commentRef = doc(db, "comments", commentId);

  try {
    await runTransaction(db, async (transaction) => {
      // Read the like document and comment document in transaction
      const likeSnap = await transaction.get(likeDocRef);
      const commentSnap = await transaction.get(commentRef);

      if (!commentSnap.exists()) {
        throw new Error("Comment not found");
      }

      const alreadyLiked = likeSnap.exists();
      const commentData = commentSnap.data() as Comment;

      // Get current likes array
      const currentLikes = commentData.likes || [];

      // Compute new state
      const newLikes = alreadyLiked
        ? currentLikes.filter((l) => l !== normalizedEntry)
        : [...currentLikes, normalizedEntry];

      // Write the like document
      if (alreadyLiked) {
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

/** Open or create direct chat - writes to Firestore FIRST */
export async function openOrCreateDirectChat(params: {
  currentUserEntry: string;
  currentUserName: string;
  targetEntry: string;
  targetName: string;
  spark?: Spark | SparkPreview;
  initialMessage?: string;
}): Promise<Chat> {
  const {
    currentUserEntry,
    currentUserName,
    targetEntry,
    targetName,
    spark,
    initialMessage,
  } = params;

  const participants = enforceOneToOneChat([currentUserEntry, targetEntry]);
  const chatId = buildOneToOneChatId(participants[0], participants[1]);
  const now = Timestamp.now();
  const nowISO = now.toDate().toISOString();

  const sparkPreview: SparkPreview | undefined = spark
    ? {
        id: spark.id,
        title: spark.title,
        category: spark.category,
        authorName: spark.authorName,
      }
    : undefined;

  try {
    // Check if chat exists in Firestore
    const chatRef = doc(db, "chats", chatId);
    const chatSnap = await getDocFromFirestore(chatRef);

    if (chatSnap.exists()) {
      const existingChat = chatSnap.data() as Chat;

      // If there's an initial message, send it
      if (sparkPreview && initialMessage) {
        await appendChatMessage({
          chatId: existingChat.id,
          senderEntryNumber: currentUserEntry,
          senderName: currentUserName,
          content: initialMessage,
          sharedSpark: sparkPreview,
        });
      } else if (sparkPreview && (!existingChat.referencedSpark || existingChat.referencedSpark.id !== sparkPreview.id)) {
        // Update referenced spark
        await setDoc(chatRef, {
          referencedSpark: sparkPreview,
          updatedAt: now
        }, { merge: true });
      }

      return existingChat;
    }

    // Create new chat
    const newChat: Chat = {
      id: chatId,
      participants,
      participantNames: {
        [currentUserEntry]: currentUserName,
        [targetEntry]: targetName,
      },
      participantAvatars: {},
      lastMessage: {
        content: initialMessage
          ? sanitizeMessageContent(initialMessage)
          : (sparkPreview ? `Conversation about "${sparkPreview.title}"` : "No messages yet"),
        senderEntryNumber: initialMessage ? currentUserEntry : "",
        timestamp: nowISO,
        readBy: [currentUserEntry],
      },
      unreadCount: {
        [currentUserEntry]: 0,
        [targetEntry]: initialMessage ? 1 : 0,
      },
      referencedSpark: sparkPreview,
      updatedAt: nowISO,
    };

    // Write to Firestore FIRST
    await setDoc(chatRef, newChat);

    // If there's an initial message, create it
    if (initialMessage) {
      const firstMsg: Message = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        chatId,
        senderEntryNumber: currentUserEntry,
        senderName: currentUserName,
        content: sanitizeMessageContent(initialMessage),
        sharedSpark: sparkPreview,
        readBy: [currentUserEntry],
        createdAt: nowISO,
      };

      await setDoc(doc(db, "messages", firstMsg.id), firstMsg);

      // Update chat with message
      await setDoc(chatRef, {
        lastMessage: {
          content: firstMsg.content,
          senderEntryNumber: currentUserEntry,
          timestamp: nowISO,
          readBy: [currentUserEntry],
        },
        unreadCount: {
          [currentUserEntry]: 0,
          [targetEntry]: 1,
        },
        updatedAt: nowISO,
      }, { merge: true });

      // Notify recipient
      await addNotification({
        type: "message",
        recipientEntryNumber: targetEntry,
        actorEntryNumber: currentUserEntry,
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
export function subscribeChatsRealtime(entryNumber: string, onUpdate: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const listenerKey = `chats_${entryNumber}`;
  if (CHATS_LISTENERS.has(listenerKey)) {
    return CHATS_LISTENERS.get(listenerKey)!;
  }

  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const normalized = entryNumber.trim().toUpperCase();
    const chatsQuery = query(
      collection(db, "chats"),
      where("participants", "array-contains", normalized)
    );

    const unsub = onSnapshot(
      chatsQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteChats: Chat[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Omit<Chat, "id"> & { id?: string };
            if (!data || !Array.isArray(data.participants)) return;
            remoteChats.push({ ...data, id: data.id || d.id });
          });

          // Sort by updatedAt desc
          remoteChats.sort((a, b) =>
            new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
          );

          // Update local cache
          saveChatsList(remoteChats);
          onUpdate();
        }, 300);
      },
      (error) => {
        console.warn("Chats real-time listener error:", error);
        onUpdate();
      }
    );

    const cleanup = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
      CHATS_LISTENERS.delete(listenerKey);
    };

    CHATS_LISTENERS.set(listenerKey, cleanup);
    return cleanup;
  } catch {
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

  const listenerKey = `messages_${chatId}`;
  if (MESSAGES_LISTENERS.has(listenerKey)) {
    return MESSAGES_LISTENERS.get(listenerKey)!;
  }

  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const messagesQuery = query(
      collection(db, "messages"),
      where("chatId", "==", chatId),
      orderBy("createdAt", "asc")
    );

    const unsub = onSnapshot(
      messagesQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteMsgs: Message[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Omit<Message, "id"> & { id?: string };
            remoteMsgs.push({ ...data, id: data.id || d.id });
          });

          // Update local cache
          saveChatMessages(chatId, remoteMsgs);
          onUpdate(remoteMsgs);
        }, 300);
      },
      (error) => {
        console.warn("Messages real-time listener error:", error);
        onUpdate(loadMessages(chatId));
      }
    );

    const cleanup = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
      MESSAGES_LISTENERS.delete(listenerKey);
    };

    MESSAGES_LISTENERS.set(listenerKey, cleanup);
    return cleanup;
  } catch {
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
}): Promise<Message[]> {
  const {
    chatId,
    senderEntryNumber,
    senderName,
    content,
    mediaUrl,
    mediaType,
    sharedSpark,
    replyTo,
  } = params;

  if (!checkChatRateLimit(chatId)) {
    throw new Error("Rate limit reached (30 messages/minute). Please wait a moment.");
  }

  const cleanContent = sanitizeMessageContent(content);
  if (!cleanContent && !mediaUrl && !sharedSpark) {
    return loadMessages(chatId);
  }

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const now = Timestamp.now();
  const nowISO = now.toDate().toISOString();

  const newMsg: Message = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    chatId,
    senderEntryNumber,
    senderName,
    content: cleanContent,
    mediaUrl,
    mediaType,
    sharedSpark,
    replyTo,
    pending: isOffline,
    readBy: [senderEntryNumber],
    createdAt: nowISO,
  };

  if (!isOffline) {
    try {
      // Write message to Firestore FIRST
      await setDoc(doc(db, "messages", newMsg.id), newMsg);

      // Update chat's lastMessage and unreadCount
      const chatRef = doc(db, "chats", chatId);
      const chatSnap = await getDocFromFirestore(chatRef);

      if (chatSnap.exists()) {
        const chat = chatSnap.data() as Chat;
        const recipient = chat.participants.find((p) => p !== senderEntryNumber);

        const unreadCount = { ...chat.unreadCount };
        if (recipient) {
          unreadCount[recipient] = (unreadCount[recipient] || 0) + 1;
        }

        await setDoc(chatRef, {
          lastMessage: {
            content: cleanContent ||
              (mediaType === "video" ? "Sent a video" :
               mediaType === "image" ? "Sent an image" :
               sharedSpark ? `Shared Spark: ${sharedSpark.title}` : ""),
            senderEntryNumber,
            timestamp: nowISO,
            readBy: [senderEntryNumber],
          },
          unreadCount,
          updatedAt: nowISO,
        }, { merge: true });

        // Notify recipient
        if (recipient) {
          await addNotification({
            type: "message",
            recipientEntryNumber: recipient,
            actorEntryNumber: senderEntryNumber,
            actorName: senderName,
            chatId,
            callTitle: (cleanContent || (mediaType === "video" ? "Sent a video" : mediaType === "image" ? "Sent an image" : sharedSpark ? `Shared Spark: ${sharedSpark.title}` : "")).slice(0, 80),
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
    // Queue for offline
    queueOfflineMessage(newMsg);
  }

  // Optimistic local update
  const nextMsgs = [...loadMessages(chatId), newMsg];
  saveChatMessages(chatId, nextMsgs);

  return nextMsgs;
}

/** Mark chat as read - updates Firestore */
export async function markChatAsRead(chatId: string, entryNumber: string): Promise<void> {
  const normalized = entryNumber.trim().toUpperCase();

  try {
    // Update all unread messages in this chat
    const messagesQuery = query(
      collection(db, "messages"),
      where("chatId", "==", chatId),
      where("readBy", "array-contains", normalized)
    );

    // Actually we need to find messages where readBy does NOT contain the user
    // Firestore doesn't support "not-in" for arrays easily, so we'll update the chat's unreadCount
    const chatRef = doc(db, "chats", chatId);
    const chatSnap = await getDocFromFirestore(chatRef);

    if (chatSnap.exists()) {
      const chat = chatSnap.data() as Chat;
      if ((chat.unreadCount?.[normalized] || 0) > 0) {
        await setDoc(chatRef, {
          unreadCount: { ...chat.unreadCount, [normalized]: 0 },
          lastMessage: {
            ...chat.lastMessage,
            readBy: [...(chat.lastMessage.readBy || []), normalized],
          },
        }, { merge: true });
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
      updatedAt: Timestamp.now()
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
      await setDoc(doc(db, "notifications", newNotification.id), newNotification);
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

  const listenerKey = `notifications_${entry}`;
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
          onUpdate(remoteNotifs);
        }, 300);
      },
      (error) => {
        console.warn("Notifications real-time listener error:", error);
        onUpdate(loadNotifications());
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

// ============================================================
// PROFILE PROPAGATION - simplified (Firestore is source of truth)
// ============================================================

export function propagateUserProfileChange(params: {
  entryNumber: string;
  name?: string;
  avatarUrl?: string;
}): void {
  if (typeof window === "undefined") return;
  const { entryNumber, name, avatarUrl } = params;
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized || (!name && avatarUrl === undefined)) return;

  // Only update local cache for immediate UI feedback
  // Firestore documents will be updated via their respective real-time listeners

  // Sparks - local cache only (real-time listener will sync from Firestore)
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

  window.dispatchEvent(new Event("sparks:posts-updated"));
  window.dispatchEvent(new Event("sparks:notifications-updated"));
}

// ============================================================
// MERGE HELPERS (for backward compatibility)
// ============================================================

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
      const data = d.data() as Omit<Chat, "id"> & { id?: string };
      if (!data || !Array.isArray(data.participants)) return;
      remoteChats.push({ ...data, id: data.id || d.id });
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