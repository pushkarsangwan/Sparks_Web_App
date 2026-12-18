import { Chat, Comment, Message, MessageReplyPreview, Spark, SparkPreview } from "@/types/index";
import { SEED_SPARKS } from "./constants";
import { emitRealtimeEvent } from "./realtime";
import { doc, setDoc, collection, getDocs, query, orderBy, limit, where, onSnapshot } from "firebase/firestore";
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

// Global posts key - shared across all users
const GLOBAL_POSTS_KEY = "sparks_posts_v1_global";
// Global comments key - shared across all users
const GLOBAL_COMMENTS_KEY = "sparks_comments_v1_global";

function notifySparksUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("sparks:posts-updated"));
  }
}

/** Sync a single Spark to Firestore for cross-device visibility */
export function syncSparkToFirestore(spark: Spark): void {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  try {
    void setDoc(doc(db, "posts", spark.id), spark, { merge: true }).catch(() => {});
  } catch {
    // Ignore when offline or rules restrict
  }
}

/** Pull Sparks from Firestore and merge with local */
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
    saveSparks(merged);
    return merged;
  } catch {
    return loadSparks();
  }
}

/** Subscribe to real-time Sparks updates from Firestore */
export function subscribeSparksRealtime(onUpdate: (sparks: Spark[]) => void): () => void {
  if (typeof window === "undefined") return () => {};
  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const postsQuery = query(
      collection(db, "posts"),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    const unsub = onSnapshot(
      postsQuery,
      (snapshot) => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          const remoteSparks: Spark[] = [];
          snapshot.forEach((d) => {
            const data = d.data() as Omit<Spark, "id"> & { id?: string };
            remoteSparks.push({ ...data, id: data.id || d.id });
          });

          // Merge with local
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
          saveSparks(merged);
          onUpdate(merged);
        }, 500);
      },
      () => {
        // Silently fall back to localStorage when offline / rules restrict
      }
    );
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  } catch {
    return () => {};
  }
}

export function loadSparks(): Spark[] {
  if (typeof window === "undefined") return SEED_SPARKS;
  try {
    const raw = localStorage.getItem(GLOBAL_POSTS_KEY);
    if (!raw) {
      localStorage.setItem(GLOBAL_POSTS_KEY, JSON.stringify(SEED_SPARKS));
      return SEED_SPARKS;
    }
    return JSON.parse(raw) as Spark[];
  } catch {
    return SEED_SPARKS;
  }
}

export function saveSparks(sparks: Spark[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(GLOBAL_POSTS_KEY, JSON.stringify(sparks));
  notifySparksUpdated();
}

export function addSpark(
  sparkInput: Omit<
    Spark,
    "id" | "likes" | "commentsCount" | "sharesCount" | "savesCount" | "createdAt" | "updatedAt"
  >
): Spark {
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
  const current = loadSparks();
  const updated = [newSpark, ...current];
  saveSparks(updated);

  // Sync to Firestore for cross-device visibility
  syncSparkToFirestore(newSpark);

  return newSpark;
}

export function toggleSparkLike(sparkId: string, entryNumber: string): Spark[] {
  const sparks = loadSparks();
  let likedSpark: Spark | undefined;
  const updated = sparks.map((spark) => {
    if (spark.id !== sparkId) return spark;
    const alreadyLiked = spark.likes.includes(entryNumber);
    const likes = alreadyLiked
      ? spark.likes.filter((id) => id !== entryNumber)
      : [...spark.likes, entryNumber];
    likedSpark = { ...spark, likes, updatedAt: new Date().toISOString() };
    return likedSpark;
  });
  saveSparks(updated);

  // Notify the spark author when someone else likes their spark
  if (likedSpark && likedSpark.authorEntryNumber !== entryNumber) {
    const session = getSessionSafe();
    addNotification({
      type: "like",
      recipientEntryNumber: likedSpark.authorEntryNumber,
      actorEntryNumber: entryNumber,
      actorName: session?.name || entryNumber,
      sparkId: likedSpark.id,
      sparkTitle: likedSpark.title,
      createdAt: new Date().toISOString(),
      read: false,
    });
  }
  return updated;
}

/* ---------------------------------------------------------------------------
 * Comments — stored in one global map keyed by spark id so every user sees
 * every thread, exactly like the global sparks feed.
 * ------------------------------------------------------------------------- */

function loadAllComments(): Record<string, Comment[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(GLOBAL_COMMENTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Comment[]>) : {};
  } catch {
    return {};
  }
}

function saveAllComments(all: Record<string, Comment[]>): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(GLOBAL_COMMENTS_KEY, JSON.stringify(all));
}

export function loadComments(sparkId: string): Comment[] {
  const all = loadAllComments();
  return (all[sparkId] || []).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export function addComment(params: {
  sparkId: string;
  authorEntryNumber: string;
  authorName: string;
  authorAvatarUrl?: string;
  content: string;
}): Comment | null {
  const { sparkId, authorEntryNumber, authorName, authorAvatarUrl, content } = params;
  const clean = content.replace(/<[^>]*>/g, "").trim().slice(0, 1000);
  if (!clean) return null;

  const sparks = loadSparks();
  const target = sparks.find((s) => s.id === sparkId);
  if (!target) return null;

  const newComment: Comment = {
    id: `comment-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sparkId,
    authorEntryNumber,
    authorName,
    authorAvatarUrl,
    content: clean,
    likes: [],
    createdAt: new Date().toISOString(),
  };

  const all = loadAllComments();
  all[sparkId] = [...(all[sparkId] || []), newComment];
  saveAllComments(all);

  // Keep the denormalised count on the spark in sync
  const updatedSparks = sparks.map((s) =>
    s.id === sparkId
      ? { ...s, commentsCount: (all[sparkId] || []).length, updatedAt: new Date().toISOString() }
      : s
  );
  saveSparks(updatedSparks);

  // Notify the spark author when someone else comments
  if (target.authorEntryNumber !== authorEntryNumber) {
    addNotification({
      type: "comment",
      recipientEntryNumber: target.authorEntryNumber,
      actorEntryNumber: authorEntryNumber,
      actorName: authorName,
      sparkId,
      sparkTitle: target.title,
      createdAt: new Date().toISOString(),
      read: false,
    });
  }

  return newComment;
}

export function deleteComment(sparkId: string, commentId: string): Comment[] {
  const all = loadAllComments();
  const next = (all[sparkId] || []).filter((c) => c.id !== commentId);
  all[sparkId] = next;
  saveAllComments(all);

  const sparks = loadSparks();
  const updated = sparks.map((s) =>
    s.id === sparkId ? { ...s, commentsCount: next.length } : s
  );
  saveSparks(updated);
  return next;
}

export function toggleCommentLike(sparkId: string, commentId: string, entryNumber: string): Comment[] {
  const all = loadAllComments();
  const list = (all[sparkId] || []).map((c) => {
    if (c.id !== commentId) return c;
    const liked = c.likes.includes(entryNumber);
    return { ...c, likes: liked ? c.likes.filter((id) => id !== entryNumber) : [...c.likes, entryNumber] };
  });
  all[sparkId] = list;
  saveAllComments(all);
  return list;
}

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

export function loadChats(): Chat[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getUserKey("sparks_chats_v1"));
    const parsed = raw ? (JSON.parse(raw) as Chat[]) : [];
    return parsed.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  } catch {
    return [];
  }
}

export function saveChatsList(chats: Chat[]): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(getUserKey("sparks_chats_v1"), JSON.stringify(chats));
  notifyChatsUpdated();
}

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

export function saveChatMessages(chatId: string, messages: Message[]): void {
  if (typeof window === "undefined") return;
  const raw = localStorage.getItem(getUserKey("sparks_messages_v1"));
  const all = raw ? (JSON.parse(raw) as Record<string, Message[]>) : {};
  all[chatId] = messages;
  localStorage.setItem(getUserKey("sparks_messages_v1"), JSON.stringify(all));
}

/**
 * Union two chat lists by id. The most recently updated version of each chat
 * wins, and entries missing from one side are kept — a sync response can
 * never delete or blank out conversations the user already has.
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
        // Keep unread counts if the remote copy has none for this user.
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
 * Union two message lists by id (deduped, ascending by createdAt). Local
 * messages that have not synced yet are preserved; remote copies win for the
 * same id so reactions/read state and pending flags stay current.
 */
export function mergeMessageLists(local: Message[], remote: Message[]): Message[] {
  const byId = new Map<string, Message>();
  for (const m of local) byId.set(m.id, m);
  for (const m of remote) {
    const existing = byId.get(m.id);
    // Keep a locally pending message if the remote copy is identical minus flag
    byId.set(m.id, existing ? { ...existing, ...m, pending: m.pending ?? existing.pending } : m);
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

/**
 * Pull messages for a specific chat from Firestore and merge them into localStorage.
 * Used when opening a chat to ensure we have the latest messages from other devices.
 */
export async function pullMessagesFromFirestore(chatId: string): Promise<Message[]> {
  if (typeof window === "undefined") return [];
  try {
    const { collection, getDocs, query, where, orderBy } = await import("firebase/firestore");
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

/**
 * Pull this user's conversations (and their messages) from Firestore and
 * merge them into localStorage. Used after login so history that lives on
 * another browser/device reappears instead of looking empty. Best-effort:
 * failures leave local data untouched.
 */
export async function pullChatsFromFirestore(entryNumber: string): Promise<Chat[]> {
  if (typeof window === "undefined") return [];
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized) return [];
  try {
    const { collection, getDocs, query, where } = await import("firebase/firestore");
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

/** Subscribe to real-time chats updates from Firestore for a user */
export function subscribeChatsRealtime(entryNumber: string, onUpdate: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  try {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const chatsQuery = query(
      collection(db, "chats"),
      where("participants", "array-contains", entryNumber)
    );
    const unsub = onSnapshot(
      chatsQuery,
      () => {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(onUpdate, 500);
      },
      () => {
        // Silently fall back to localStorage when offline / rules restrict
      }
    );
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  } catch {
    return () => {};
  }
}

/** Subscribe to real-time messages updates from Firestore for a chat */
export function subscribeMessagesRealtime(chatId: string, onUpdate: (messages: Message[]) => void): () => void {
  if (typeof window === "undefined") return () => {};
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

          // Merge with local
          const localMsgs = loadMessages(chatId);
          const merged = mergeMessageLists(localMsgs, remoteMsgs);
          saveChatMessages(chatId, merged);
          onUpdate(merged);
        }, 500);
      },
      () => {
        // Silently fall back to localStorage when offline / rules restrict
      }
    );
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  } catch {
    return () => {};
  }
}

/** Push a rebuilt chat list to Firestore (merge, never delete). */
export function syncChatsListToFirestore(chats: Chat[]): void {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  for (const chat of chats) syncChatToFirestore(chat);
}

export function syncChatToFirestore(chat: Chat, message?: Message): void {
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  try {
    void setDoc(doc(db, "chats", chat.id), chat, { merge: true }).catch(() => {});
    if (message) {
      const cleanMsg = { ...message };
      delete cleanMsg.pending;
      void setDoc(doc(db, "messages", message.id), cleanMsg, { merge: true }).catch(
        () => {}
      );
    }
  } catch {
    // Ignore when offline or rules restrict
  }
}

export function openOrCreateDirectChat(params: {
  currentUserEntry: string;
  currentUserName: string;
  targetEntry: string;
  targetName: string;
  spark?: Spark | SparkPreview;
  initialMessage?: string;
}): Chat {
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
  const chats = loadChats();
  const now = new Date().toISOString();

  const existing = chats.find((c) => c.id === chatId);
  const sparkPreview: SparkPreview | undefined = spark
    ? {
        id: spark.id,
        title: spark.title,
        category: spark.category,
        authorName: spark.authorName,
      }
    : undefined;

  if (existing) {
    if (sparkPreview && initialMessage) {
      appendChatMessage({
        chatId: existing.id,
        senderEntryNumber: currentUserEntry,
        senderName: currentUserName,
        content: initialMessage,
        sharedSpark: sparkPreview,
      });
    } else if (sparkPreview && (!existing.referencedSpark || existing.referencedSpark.id !== sparkPreview.id)) {
      const updatedChats = chats.map((c) =>
        c.id === chatId ? { ...c, referencedSpark: sparkPreview, updatedAt: now } : c
      );
      saveChatsList(updatedChats);
      return { ...existing, referencedSpark: sparkPreview, updatedAt: now };
    }
    return loadChats().find((c) => c.id === chatId) || existing;
  }

  // If no initial message was provided, open the direct chat cleanly without sending any automatic sample message
  if (!initialMessage) {
    const newChat: Chat = {
      id: chatId,
      participants,
      participantNames: {
        [currentUserEntry]: currentUserName,
        [targetEntry]: targetName,
      },
      participantAvatars: {},
      lastMessage: {
        content: sparkPreview ? `Conversation about "${sparkPreview.title}"` : "No messages yet",
        senderEntryNumber: "",
        timestamp: now,
        readBy: [currentUserEntry],
      },
      unreadCount: {
        [currentUserEntry]: 0,
        [targetEntry]: 0,
      },
      referencedSpark: sparkPreview,
      updatedAt: now,
    };

    saveChatsList([newChat, ...chats]);
    saveChatMessages(chatId, []);
    syncChatToFirestore(newChat);
    return newChat;
  }

  const firstMsg: Message = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    chatId,
    senderEntryNumber: currentUserEntry,
    senderName: currentUserName,
    content: sanitizeMessageContent(initialMessage),
    sharedSpark: sparkPreview,
    readBy: [currentUserEntry],
    createdAt: now,
  };

  const newChat: Chat = {
    id: chatId,
    participants,
    participantNames: {
      [currentUserEntry]: currentUserName,
      [targetEntry]: targetName,
    },
    participantAvatars: {},
    lastMessage: {
      content: firstMsg.content,
      senderEntryNumber: currentUserEntry,
      timestamp: now,
      readBy: [currentUserEntry],
    },
    unreadCount: {
      [currentUserEntry]: 0,
      [targetEntry]: 1,
    },
    referencedSpark: sparkPreview,
    updatedAt: now,
  };

  saveChatsList([newChat, ...chats]);
  saveChatMessages(chatId, [firstMsg]);
  syncChatToFirestore(newChat, firstMsg);
  emitRealtimeEvent({ type: "message:new", chatId, message: firstMsg });
  return newChat;
}

export function deleteChat(chatId: string): void {
  if (typeof window === "undefined") return;
  const chats = loadChats().filter((c) => c.id !== chatId);
  saveChatsList(chats);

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
}

export function deleteMessage(chatId: string, messageId: string): Message[] {
  const msgs = loadMessages(chatId).filter((m) => m.id !== messageId);
  saveChatMessages(chatId, msgs);

  // Update last message in chat list
  const chats = loadChats();
  const target = chats.find((c) => c.id === chatId);
  if (target) {
    const last = msgs[msgs.length - 1];
    const updatedChats = chats.map((c) =>
      c.id === chatId
        ? {
            ...c,
            lastMessage: {
              content: last ? last.content || "Media / Spark" : "No messages left",
              senderEntryNumber: last ? last.senderEntryNumber : "",
              timestamp: last ? last.createdAt : c.updatedAt,
              readBy: last ? last.readBy : [],
            },
          }
        : c
    );
    saveChatsList(updatedChats);
  }

  return msgs;
}

/** Toggle an emoji reaction on a message. Returns the updated message list. */
export function toggleMessageReaction(
  chatId: string,
  messageId: string,
  emoji: string,
  entryNumber: string
): Message[] {
  const msgs = loadMessages(chatId).map((m) => {
    if (m.id !== messageId) return m;
    const reactions = { ...(m.reactions || {}) };
    const current = reactions[emoji] || [];
    if (current.includes(entryNumber)) {
      const next = current.filter((e) => e !== entryNumber);
      if (next.length === 0) {
        delete reactions[emoji];
      } else {
        reactions[emoji] = next;
      }
    } else {
      reactions[emoji] = [...current, entryNumber];
    }
    return { ...m, reactions };
  });
  saveChatMessages(chatId, msgs);
  return msgs;
}

export function startOrOpenSparkChat(params: {
  currentUserEntry: string;
  currentUserName: string;
  spark: Spark;
}): Chat {
  return openOrCreateDirectChat({
    currentUserEntry: params.currentUserEntry,
    currentUserName: params.currentUserName,
    targetEntry: params.spark.authorEntryNumber,
    targetName: params.spark.authorName,
    spark: params.spark,
  });
}

export function markChatAsRead(chatId: string, entryNumber: string): void {
  const chats = loadChats();
  const target = chats.find((c) => c.id === chatId);
  if (!target) return;

  const updatedMsgs = loadMessages(chatId).map((m) =>
    m.readBy.includes(entryNumber)
      ? m
      : { ...m, readBy: [...m.readBy, entryNumber] }
  );
  saveChatMessages(chatId, updatedMsgs);

  const updatedChats = chats.map((c) => {
    if (c.id !== chatId) return c;
    const lastReadBy = c.lastMessage.readBy.includes(entryNumber)
      ? c.lastMessage.readBy
      : [...c.lastMessage.readBy, entryNumber];
    return {
      ...c,
      lastMessage: { ...c.lastMessage, readBy: lastReadBy },
      unreadCount: { ...c.unreadCount, [entryNumber]: 0 },
    };
  });
  saveChatsList(updatedChats);
  emitRealtimeEvent({ type: "message:read", chatId, readBy: entryNumber });
}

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

export function flushOfflineQueue(): number {
  if (typeof window === "undefined" || !navigator.onLine) return 0;
  try {
    const raw = localStorage.getItem(getUserKey("sparks_offline_queue_v1"));
    const queue = raw ? (JSON.parse(raw) as Message[]) : [];
    if (queue.length === 0) return 0;

    const chats = loadChats();
    for (const queued of queue) {
      const msgs = loadMessages(queued.chatId).map((m) =>
        m.id === queued.id ? { ...m, pending: false } : m
      );
      saveChatMessages(queued.chatId, msgs);
      const chat = chats.find((c) => c.id === queued.chatId);
      if (chat) {
        syncChatToFirestore(chat, { ...queued, pending: false });
      }
      emitRealtimeEvent({
        type: "message:new",
        chatId: queued.chatId,
        message: { ...queued, pending: false },
      });
    }
    localStorage.removeItem(getUserKey("sparks_offline_queue_v1"));
    return queue.length;
  } catch {
    return 0;
  }
}

export function appendChatMessage(params: {
  chatId: string;
  senderEntryNumber: string;
  senderName: string;
  content: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  sharedSpark?: SparkPreview;
  replyTo?: MessageReplyPreview;
}): Message[] {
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
  const now = new Date().toISOString();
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
    createdAt: now,
  };

  const nextMsgs = [...loadMessages(chatId), newMsg];
  saveChatMessages(chatId, nextMsgs);

  const previewText =
    cleanContent ||
    (mediaType === "video"
      ? "Sent a video"
      : mediaType === "image"
      ? "Sent an image"
      : sharedSpark
      ? `Shared Spark: ${sharedSpark.title}`
      : "");

  let updatedChat: Chat | null = null;
  const chats = loadChats().map((c) => {
    if (c.id !== chatId) return c;
    const next: Chat = {
      ...c,
      lastMessage: {
        content: previewText,
        senderEntryNumber,
        timestamp: now,
        readBy: [senderEntryNumber],
      },
      updatedAt: now,
    };
    updatedChat = next;
    return next;
  });
  saveChatsList(chats);

  if (isOffline) {
    queueOfflineMessage(newMsg);
  } else {
    if (updatedChat) {
      syncChatToFirestore(updatedChat, newMsg);
    }
    emitRealtimeEvent({ type: "message:new", chatId, message: newMsg });
  }

  // Notify the recipient so it shows up in the Notifications feed
  const chatForNotify = updatedChat as Chat | null;
  const recipient = chatForNotify?.participants.find((p) => p !== senderEntryNumber);
  if (recipient) {
    addNotification({
      type: "message",
      recipientEntryNumber: recipient,
      actorEntryNumber: senderEntryNumber,
      actorName: senderName,
      chatId,
      sparkTitle: previewText.slice(0, 80),
      createdAt: now,
      read: false,
    });
  }

  return nextMsgs;
}

export function deleteSpark(sparkId: string): void {
  if (typeof window === "undefined") return;
  const sparks = loadSparks().filter((s) => s.id !== sparkId);
  saveSparks(sparks);

  // Also remove from saved IDs
  const saved = loadSavedSparkIds().filter((id) => id !== sparkId);
  if (typeof window !== "undefined") {
    localStorage.setItem(getUserKey("sparks_saved_ids_v1"), JSON.stringify(saved));
  }
}

/**
 * Edit an existing Spark's title/body/category. Engagement data (likes,
 * comments, shares, saves, timestamps, author) is preserved untouched.
 * Only the author may edit their own Spark.
 */
export function updateSpark(
  sparkId: string,
  updates: { title?: string; body?: string; category?: string },
  editorEntryNumber: string
): Spark | null {
  if (typeof window === "undefined") return null;
  const sparks = loadSparks();
  const target = sparks.find((s) => s.id === sparkId);
  if (!target) return null;
  if (target.authorEntryNumber !== editorEntryNumber) {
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

  const edited: Spark = {
    ...target,
    ...(nextTitle !== undefined ? { title: nextTitle.slice(0, 120) } : {}),
    ...(nextBody !== undefined ? { body: nextBody.trim().slice(0, 5000) } : {}),
    ...(nextCategory ? { category: nextCategory } : {}),
    updatedAt: new Date().toISOString(),
  };

  saveSparks(sparks.map((s) => (s.id === sparkId ? edited : s)));
  return edited;
}

/**
 * Propagate a profile change (display name / avatar) to every denormalised
 * copy in local storage so existing Sparks, comments, chats, messages and
 * notifications reflect it immediately instead of keeping stale names.
 */
export function propagateUserProfileChange(params: {
  entryNumber: string;
  name?: string;
  avatarUrl?: string;
}): void {
  if (typeof window === "undefined") return;
  const { entryNumber, name, avatarUrl } = params;
  const normalized = entryNumber.trim().toUpperCase();
  if (!normalized || (!name && avatarUrl === undefined)) return;

  // --- Sparks (author name/avatar on every card they published) -----------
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
    localStorage.setItem(GLOBAL_POSTS_KEY, JSON.stringify(sparks));
  } catch {
    // Ignore individual section failures
  }

  // --- Comments -----------------------------------------------------------
  try {
    const all = loadAllComments();
    let changed = false;
    for (const [sparkId, list] of Object.entries(all)) {
      const next = list.map((c) => {
        if (c.authorEntryNumber !== normalized) return c;
        changed = true;
        return {
          ...c,
          ...(name ? { authorName: name } : {}),
          ...(avatarUrl !== undefined ? { authorAvatarUrl: avatarUrl } : {}),
        };
      });
      if (changed) all[sparkId] = next;
    }
    if (changed) saveAllComments(all);
  } catch {
    // Ignore
  }

  // --- Chat list participant names + last message --------------------------
  try {
    const entry = getCurrentEntryNumber();
    const chatsKey = entry ? `${"sparks_chats_v1"}_${entry}` : "sparks_chats_v1";
    const rawChats = localStorage.getItem(chatsKey);
    if (rawChats) {
      const chats = JSON.parse(rawChats) as Chat[];
      const nextChats = chats.map((c) => {
        if (!c.participants?.includes(normalized)) return c;
        const names = { ...(c.participantNames || {}) };
        const avatars = { ...(c.participantAvatars || {}) };
        if (name) names[normalized] = name;
        if (avatarUrl !== undefined) avatars[normalized] = avatarUrl;
        return { ...c, participantNames: names, participantAvatars: avatars };
      });
      localStorage.setItem(chatsKey, JSON.stringify(nextChats));
    }
  } catch {
    // Ignore
  }

  // --- Message sender names ------------------------------------------------
  try {
    const msgKey = getUserKey("sparks_messages_v1");
    const rawMsgs = localStorage.getItem(msgKey);
    if (rawMsgs && name) {
      const all = JSON.parse(rawMsgs) as Record<string, Message[]>;
      let changed = false;
      for (const [chatId, list] of Object.entries(all)) {
        const next = list.map((m) => {
          if (m.senderEntryNumber !== normalized) return m;
          changed = true;
          return { ...m, senderName: name };
        });
        if (changed) all[chatId] = next;
      }
      if (changed) localStorage.setItem(msgKey, JSON.stringify(all));
    }
  } catch {
    // Ignore
  }

  // --- Notification actor names -------------------------------------------
  try {
    const rawNotifs = localStorage.getItem(GLOBAL_NOTIFICATIONS_KEY);
    if (rawNotifs) {
      const map = JSON.parse(rawNotifs) as Record<string, Notification[]>;
      let changed = false;
      for (const [recipient, list] of Object.entries(map)) {
        const next = list.map((n) => {
          if (n.actorEntryNumber !== normalized) return n;
          changed = true;
          return {
            ...n,
            ...(name ? { actorName: name } : {}),
            ...(avatarUrl !== undefined ? { actorAvatarUrl: avatarUrl } : {}),
          };
        });
        if (changed) map[recipient] = next;
      }
      if (changed) localStorage.setItem(GLOBAL_NOTIFICATIONS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore
  }

  notifySparksUpdated();
  notifyChatsUpdated();
  notifyNotificationsUpdated();
}

/* ---------------------------------------------------------------------------
 * Notifications — stored in one global map keyed by RECIPIENT entry number so
 * actions taken by user A (like/comment/message) land in user B's feed even
 * though localStorage is shared per-browser. Falls back to the legacy
 * per-user key if the global map has no bucket yet.
 * ------------------------------------------------------------------------- */

const GLOBAL_NOTIFICATIONS_KEY = "sparks_notifications_v2_global";

function loadGlobalNotificationMap(): Record<string, Notification[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(GLOBAL_NOTIFICATIONS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, Notification[]>) : {};
  } catch {
    return {};
  }
}

function saveGlobalNotificationMap(map: Record<string, Notification[]>): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(GLOBAL_NOTIFICATIONS_KEY, JSON.stringify(map));
  notifyNotificationsUpdated();
}

/** Migrates any legacy per-user notifications into the global map once. */
function migrateLegacyNotifications(): void {
  if (typeof window === "undefined") return;
  try {
    const legacyRaw = localStorage.getItem(getUserKey("sparks_notifications_v1"));
    if (!legacyRaw) return;
    const legacy = JSON.parse(legacyRaw) as Notification[];
    const entry = getCurrentEntryNumber();
    if (!entry || legacy.length === 0) {
      localStorage.removeItem(getUserKey("sparks_notifications_v1"));
      return;
    }
    const map = loadGlobalNotificationMap();
    map[entry] = [...legacy, ...(map[entry] || [])];
    saveGlobalNotificationMap(map);
    localStorage.removeItem(getUserKey("sparks_notifications_v1"));
  } catch {
    // Ignore migration errors
  }
}

export function loadNotifications(): Notification[] {
  if (typeof window === "undefined") return [];
  migrateLegacyNotifications();
  const entry = getCurrentEntryNumber();
  if (!entry) return [];
  const map = loadGlobalNotificationMap();
  return (map[entry] || []).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function saveNotifications(notifications: Notification[]): void {
  if (typeof window === "undefined") return;
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  const map = loadGlobalNotificationMap();
  map[entry] = notifications;
  saveGlobalNotificationMap(map);
}

export function addNotification(notification: Omit<Notification, "id">): Notification {
  const newNotification: Notification = {
    ...notification,
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  const recipient = notification.recipientEntryNumber;
  if (!recipient) return newNotification;
  const map = loadGlobalNotificationMap();
  // Avoid stacking duplicate unread notifications for the same action
  const existing = map[recipient] || [];
  const duplicate = existing.find(
    (n) =>
      !n.read &&
      n.type === notification.type &&
      n.actorEntryNumber === notification.actorEntryNumber &&
      n.sparkId === notification.sparkId &&
      n.chatId === notification.chatId &&
      n.callId === notification.callId
  );
  if (duplicate) {
    return duplicate;
  }
  map[recipient] = [newNotification, ...existing].slice(0, 100);
  saveGlobalNotificationMap(map);
  return newNotification;
}

export function markNotificationAsRead(notificationId: string): void {
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  const map = loadGlobalNotificationMap();
  map[entry] = (map[entry] || []).map((n) =>
    n.id === notificationId ? { ...n, read: true } : n
  );
  saveGlobalNotificationMap(map);
}

export function markAllNotificationsAsRead(): void {
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  const map = loadGlobalNotificationMap();
  map[entry] = (map[entry] || []).map((n) => ({ ...n, read: true }));
  saveGlobalNotificationMap(map);
}

export function deleteNotification(notificationId: string): void {
  const entry = getCurrentEntryNumber();
  if (!entry) return;
  const map = loadGlobalNotificationMap();
  map[entry] = (map[entry] || []).filter((n) => n.id !== notificationId);
  saveGlobalNotificationMap(map);
}

export function deleteNotificationByRequestId(requestId: string): void {
  if (typeof window === "undefined" || !requestId) return;
  const map = loadGlobalNotificationMap();
  let changed = false;
  for (const entry in map) {
    if (Array.isArray(map[entry])) {
      const initialCount = map[entry].length;
      map[entry] = map[entry].filter((n) => n.requestId !== requestId);
      if (map[entry].length !== initialCount) {
        changed = true;
      }
    }
  }
  if (changed) {
    saveGlobalNotificationMap(map);
  }
}

export interface Notification {
  id: string;
  type: "like" | "comment" | "follow" | "message" | "join-request" | "request-accepted" | "request-ignored" | "call-expired";
  recipientEntryNumber: string;
  actorEntryNumber: string;
  actorName: string;
  actorAvatarUrl?: string;
  sparkId?: string;
  sparkTitle?: string;
  callId?: string;
  callTitle?: string;
  chatId?: string;
  requestId?: string; // For join-request: the JoinRequest ID to act on
  createdAt: string;
  read: boolean;
}