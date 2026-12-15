"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  CornerUpLeft,
  MoreVertical,
  Paperclip,
  Send,
  Smile,
  Sparkles,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { Chat, Message, MessageReplyPreview } from "@/types/index";
import {
  appendChatMessage,
  deleteChat,
  deleteMessage,
  flushOfflineQueue,
  loadMessages,
  markChatAsRead,
  toggleMessageReaction,
  mergeMessageLists,
  saveChatMessages,
  pullMessagesFromFirestore,
} from "@/lib/storage";
import { emitRealtimeEvent, subscribeChatRealtime } from "@/lib/realtime";
import { Avatar } from "@/components/UI/Avatar";
import { Button } from "@/components/UI/Button";
import { getPublicProfile, getSession } from "@/lib/auth";

interface ChatWindowProps {
  chat: Chat;
  currentEntryNumber: string;
  currentUserName: string;
  onClose?: () => void;
  onMessagesChange?: () => void;
  onDeleteChat?: (chatId: string) => void;
  onOpenProfile?: (entryNumber: string, name: string) => void;
  mode?: "embedded" | "drawer";
}

const EMOJI_CATEGORIES: Array<{ label: string; emojis: string[] }> = [
  {
    label: "Popular",
    emojis: [
      "🔥", "✨", "🚀", "💡", "😄", "👏", "🙌", "❤️", "👀", "✅",
      "🎉", "👍", "👎", "💯", "⭐", "🎯", "🤝", "⚡",
    ],
  },
  {
    label: "Smileys",
    emojis: [
      "😀", "😂", "🤣", "😊", "😎", "🥳", "🤔", "😍", "😅", "😭",
      "😇", "🤩", "😴", "🤯", "😬", "🙃", "🫠", "🤝",
    ],
  },
  {
    label: "People",
    emojis: [
      "👋", "✌️", "🤞", "💪", "🦾", "🧠", "🎓", "🧑‍💻", "🙋‍♂️", "🙋‍♀️",
      "🙏", "🫶", "🫡", "✍️", "🫂", "👀",
    ],
  },
  {
    label: "Tech & Study",
    emojis: [
      "💻", "📱", "⚙️", "🛠️", "📝", "📖", "📚", "🔬", "🧪", "🎨",
      "📊", "📁", "🔌", "🖥️", "⌨️", "📡",
    ],
  },
  {
    label: "Campus",
    emojis: [
      "🏆", "🍕", "☕", "🎮", "🎵", "📌", "📍", "🔍", "💬", "🔔",
      "🟢", "🔴", "🏫", "🏀", "🎸", "🌙",
    ],
  },
];

export function ChatWindow({
  chat,
  currentEntryNumber,
  currentUserName,
  onClose,
  onMessagesChange,
  onDeleteChat,
  onOpenProfile,
  mode = "embedded",
}: ChatWindowProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [emojiTab, setEmojiTab] = useState(0);
  const [typingUser, setTypingUser] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [error, setError] = useState("");
  const [replyingTo, setReplyingTo] = useState<MessageReplyPreview | null>(null);
  const [openMenuMsgId, setOpenMenuMsgId] = useState<string | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [swipingMsgId, setSwipingMsgId] = useState<string | null>(null);
  const [swipeOffset, setSwipeOffset] = useState(0);

  const [pendingMedia, setPendingMedia] = useState<{
    url: string;
    type: "image" | "video";
    name: string;
  } | null>(null);
  const [expandedMedia, setExpandedMedia] = useState<{
    url: string;
    type: "image" | "video";
  } | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const touchStartX = useRef<number | null>(null);
  const typingStopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteTypingClearTimer = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const otherEntry =
    chat.participants.find((p) => p !== currentEntryNumber) ||
    chat.participants[0] ||
    "";
  const otherName = chat.participantNames[otherEntry] || otherEntry || "Student";
  const otherAvatar =
    chat.participantAvatars?.[otherEntry] || getPublicProfile(otherEntry)?.avatarUrl;

  useEffect(() => {
    let mounted = true;
    let unsubscribe: (() => void) | null = null;

    const loadAndSyncMessages = () => {
      const session = getSession();
      if (!session) return;

      // Initial load from localStorage
      setMessages(loadMessages(chat.id));
      markChatAsRead(chat.id, currentEntryNumber);
      setReplyingTo(null);
      setOpenMenuMsgId(null);
      setShowDeleteConfirm(false);
      onMessagesChange?.();

      // Pull messages from Firestore for cross-device sync
      pullMessagesFromFirestore(chat.id).then((mergedMsgs) => {
        if (mounted) {
          setMessages(mergedMsgs);
          onMessagesChange?.();
        }
      });
    };

    const updateOnlineState = () => {
      const offlineNow = typeof navigator !== "undefined" && !navigator.onLine;
      setIsOffline(offlineNow);
      if (!offlineNow) {
        const flushed = flushOfflineQueue();
        if (flushed > 0) {
          setMessages(loadMessages(chat.id));
          onMessagesChange?.();
        }
      }
    };
    updateOnlineState();
    window.addEventListener("online", updateOnlineState);
    window.addEventListener("offline", updateOnlineState);

    const setupRealtimeSubscription = () => {
      // Clean up existing subscription
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }

      const session = getSession();
      if (!session) return;

      // Set up new realtime subscription
      unsubscribe = subscribeChatRealtime({
        chatId: chat.id,
        entryNumber: currentEntryNumber,
        onEvent: (event) => {
          if (!mounted) return;

          if (event.type === "message:new") {
            // Save the incoming message to local storage first (for cross-browser/device sync)
            // The event.message contains the full message from the sender
            if (event.message) {
              const existingMsgs = loadMessages(chat.id);
              const alreadyExists = existingMsgs.some((m) => m.id === event.message!.id);
              if (!alreadyExists) {
                const merged = mergeMessageLists(existingMsgs, [event.message]);
                saveChatMessages(chat.id, merged);
              }
            }
            setMessages(loadMessages(chat.id));
            markChatAsRead(chat.id, currentEntryNumber);
            onMessagesChange?.();
          } else if (
            event.type === "typing:start" &&
            event.entryNumber !== currentEntryNumber
          ) {
            setTypingUser(event.name || otherName);
            if (remoteTypingClearTimer.current) {
              clearTimeout(remoteTypingClearTimer.current);
            }
            remoteTypingClearTimer.current = setTimeout(() => {
              setTypingUser(null);
            }, 2200);
          } else if (
            event.type === "typing:stop" &&
            event.entryNumber !== currentEntryNumber
          ) {
            setTypingUser(null);
          } else if (event.type === "message:read") {
            setMessages(loadMessages(chat.id));
            onMessagesChange?.();
          }
        },
        onFirestoreMessages: (remoteMsgs) => {
          if (remoteMsgs.length > 0) {
            setMessages((prev) =>
              remoteMsgs.length >= prev.length ? remoteMsgs : prev
            );
          }
        },
      });
    };

    // Initial load and setup
    loadAndSyncMessages();
    setupRealtimeSubscription();

    // Listen for session changes (user switching accounts in same tab)
    const handleSessionChange = () => {
      loadAndSyncMessages();
      setupRealtimeSubscription();
    };
    window.addEventListener("sparks:user-updated", handleSessionChange);

    return () => {
      mounted = false;
      window.removeEventListener("online", updateOnlineState);
      window.removeEventListener("offline", updateOnlineState);
      window.removeEventListener("sparks:user-updated", handleSessionChange);
      if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
      if (remoteTypingClearTimer.current) {
        clearTimeout(remoteTypingClearTimer.current);
      }
      if (unsubscribe) unsubscribe();
    };
  }, [chat.id, currentEntryNumber, otherName, onMessagesChange]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (error) setError("");

    emitRealtimeEvent({
      type: "typing:start",
      chatId: chat.id,
      entryNumber: currentEntryNumber,
      name: currentUserName,
    });
    if (typingStopTimer.current) clearTimeout(typingStopTimer.current);
    typingStopTimer.current = setTimeout(() => {
      emitRealtimeEvent({
        type: "typing:stop",
        chatId: chat.id,
        entryNumber: currentEntryNumber,
      });
    }, 2000);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isVideo = file.type.startsWith("video/");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPendingMedia({
          url: reader.result,
          type: isVideo ? "video" : "image",
          name: file.name,
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleSend = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!draft.trim() && !pendingMedia) return;

    try {
      const updated = appendChatMessage({
        chatId: chat.id,
        senderEntryNumber: currentEntryNumber,
        senderName: currentUserName,
        content: draft,
        mediaUrl: pendingMedia?.url,
        mediaType: pendingMedia?.type,
        replyTo: replyingTo || undefined,
      });
      setMessages(updated);
      setDraft("");
      setPendingMedia(null);
      setReplyingTo(null);
      setShowEmoji(false);
      setError("");
      emitRealtimeEvent({
        type: "typing:stop",
        chatId: chat.id,
        entryNumber: currentEntryNumber,
      });
      onMessagesChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message.");
    }
  };

  const triggerReply = (msg: Message) => {
    setReplyingTo({
      id: msg.id,
      senderName: msg.senderName,
      content:
        msg.content ||
        (msg.mediaType === "video"
          ? "Video attachment"
          : msg.mediaType === "image"
          ? "Image attachment"
          : msg.sharedSpark
          ? `Spark: ${msg.sharedSpark.title}`
          : "Message"),
    });
    setOpenMenuMsgId(null);
    inputRef.current?.focus();
  };

  const handleDeleteMsg = (messageId: string) => {
    const updated = deleteMessage(chat.id, messageId);
    setMessages(updated);
    setOpenMenuMsgId(null);
    onMessagesChange?.();
  };

  const handleDeleteCurrentChat = () => {
    if (onDeleteChat) {
      onDeleteChat(chat.id);
    } else {
      deleteChat(chat.id);
      onMessagesChange?.();
      onClose?.();
    }
    setShowDeleteConfirm(false);
  };

  const containerClasses =
    mode === "drawer"
      ? "fixed inset-0 z-50 md:inset-auto md:right-5 md:bottom-5 md:top-5 md:w-[370px] flex flex-col bg-[var(--bg-elevated)] md:border md:border-[var(--border)] md:rounded-[var(--radius-lg)] shadow-2xl overflow-hidden"
      : "fixed inset-0 z-50 md:static md:z-auto flex flex-col bg-[var(--bg-elevated)] md:border md:border-[var(--border)] md:rounded-[var(--radius-md)] min-h-[460px] md:h-[580px] overflow-hidden";

  return (
    <section aria-label={`Chat with ${otherName}`} className={containerClasses}>
      {/* Header */}
      <header className="px-4 py-3 border-b border-[var(--border)] bg-[var(--bg-elevated)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to chats"
              className="md:hidden p-1.5 -ml-1 rounded-lg text-[var(--fg-secondary)] hover:bg-[var(--surface)] cursor-pointer"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenProfile?.(otherEntry, otherName)}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
          >
            <Avatar name={otherName} size="sm" online />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--fg)] truncate">
                {otherName}
              </p>
              <p className="text-[11px] text-[var(--accent-secondary)] truncate">
                {typingUser ? `${typingUser} is typing...` : "Online · 1:1 DM"}
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1">
          {isOffline && (
            <span
              title="Offline — messages will queue locally"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--warning)]/15 text-[var(--warning)] text-[10px] font-medium"
            >
              <WifiOff className="w-3 h-3" />
              Offline
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            title="Delete chat"
            aria-label="Delete chat"
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--error)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Delete Chat Confirmation Banner */}
      {showDeleteConfirm && (
        <div className="px-4 py-2.5 bg-[var(--error)]/10 border-b border-[var(--error)]/30 flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-[var(--fg)]">
            Delete this chat permanently?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDeleteConfirm(false)}
              className="px-2.5 py-1 rounded bg-[var(--surface)] text-[var(--fg-secondary)] hover:text-[var(--fg)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteCurrentChat}
              className="px-2.5 py-1 rounded bg-[var(--error)] text-white font-semibold hover:opacity-90 cursor-pointer"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      {/* Referenced Spark Context */}
      {chat.referencedSpark && (
        <div className="px-4 py-2 bg-[var(--surface)]/70 border-b border-[var(--border)] flex items-center gap-2 text-xs">
          <Sparkles className="w-3.5 h-3.5 text-[var(--spark-text)] shrink-0" />
          <span className="text-[var(--fg-secondary)] truncate">
            Spark:{" "}
            <strong className="text-[var(--fg)] font-medium">
              {chat.referencedSpark.title}
            </strong>
          </span>
        </div>
      )}

      {/* Messages Feed */}
      <div
        className="flex-1 overflow-y-auto p-4 space-y-3 bg-[var(--bg)]/40"
        onClick={() => setOpenMenuMsgId(null)}
      >
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 py-10">
            <Sparkles className="w-7 h-7 text-[var(--spark-text)] mb-2 opacity-80" />
            <p className="text-sm font-medium text-[var(--fg)]">
              Start the conversation with {otherName.split(" ")[0]}
            </p>
            <p className="text-xs text-[var(--fg-muted)] mt-1 max-w-[260px]">
              {chat.referencedSpark
                ? `No message sent yet. Write your own first message about "${chat.referencedSpark.title}".`
                : "Send the first message below."}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderEntryNumber === currentEntryNumber;
            const readByRecipient = msg.readBy.includes(otherEntry);
            const isSwiping = swipingMsgId === msg.id;

            return (
              <div
                key={msg.id}
                onTouchStart={(e) => {
                  touchStartX.current = e.touches[0].clientX;
                  setSwipingMsgId(msg.id);
                }}
                onTouchMove={(e) => {
                  if (touchStartX.current === null || !isSwiping) return;
                  const delta = e.touches[0].clientX - touchStartX.current;
                  if (delta > 0) {
                    setSwipeOffset(Math.min(delta, 56));
                  }
                }}
                onTouchEnd={() => {
                  if (isSwiping && swipeOffset > 38) {
                    triggerReply(msg);
                  }
                  touchStartX.current = null;
                  setSwipingMsgId(null);
                  setSwipeOffset(0);
                }}
                style={{
                  transform:
                    isSwiping && swipeOffset > 0
                      ? `translateX(${swipeOffset}px)`
                      : undefined,
                }}
                className={`group/msg relative flex items-end gap-1.5 transition-transform ${
                  isMine ? "justify-end" : "justify-start"
                }`}
              >
                {!isMine && <Avatar name={msg.senderName} size="xs" />}

                {/* Desktop 3-dots menu button (in front of own messages) */}
                {isMine && (
                  <div className="relative self-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuMsgId(
                          openMenuMsgId === msg.id ? null : msg.id
                        );
                      }}
                      aria-label="Message options"
                      className="hidden sm:inline-flex opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1 rounded-full text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-opacity cursor-pointer"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>

                    {openMenuMsgId === msg.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 bottom-7 z-30 w-28 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-lg py-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => triggerReply(msg)}
                          className="w-full px-3 py-1.5 text-left text-[var(--fg)] hover:bg-[var(--surface)] flex items-center gap-2 cursor-pointer"
                        >
                          <CornerUpLeft className="w-3 h-3" />
                          Reply
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMsg(msg.id)}
                          className="w-full px-3 py-1.5 text-left text-[var(--error)] hover:bg-[var(--surface)] flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div
                  className={`max-w-[78%] rounded-[var(--radius-md)] px-3.5 py-2.5 text-sm space-y-2 ${
                    isMine
                      ? "bg-[var(--accent-secondary)]/18 border border-[var(--accent-secondary)]/35 text-[var(--fg)]"
                      : "bg-[var(--surface)] border border-[var(--border)] text-[var(--fg)]"
                  }`}
                >
                  {msg.replyTo && (
                    <div className="rounded-[var(--radius-sm)] bg-[var(--bg)]/50 border-l-2 border-[var(--spark-gold)] px-2.5 py-1.5 text-xs">
                      <p className="font-semibold text-[var(--spark-text)] text-[11px]">
                        {msg.replyTo.senderName}
                      </p>
                      <p className="text-[var(--fg-secondary)] line-clamp-1">
                        {msg.replyTo.content}
                      </p>
                    </div>
                  )}

                  {msg.sharedSpark && (
                    <div className="rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] p-2.5 text-xs">
                      <p className="text-[10px] font-semibold text-[var(--spark-text)] flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        {msg.sharedSpark.category}
                      </p>
                      <p className="font-semibold text-[var(--fg)] mt-0.5">
                        {msg.sharedSpark.title}
                      </p>
                    </div>
                  )}

                  {msg.mediaUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMedia({
                          url: msg.mediaUrl!,
                          type: msg.mediaType || "image",
                        })
                      }
                      className="block rounded-[var(--radius-sm)] overflow-hidden border border-[var(--border)] max-w-[220px] cursor-pointer"
                    >
                      {msg.mediaType === "video" ? (
                        <video
                          src={msg.mediaUrl}
                          className="w-full max-h-40 object-cover"
                        />
                      ) : (
                        <img
                          src={msg.mediaUrl}
                          alt="Attached media"
                          className="w-full max-h-44 object-cover"
                        />
                      )}
                    </button>
                  )}

                  {msg.content && (
                    <p className="leading-relaxed break-words">{msg.content}</p>
                  )}

                  <div className="flex items-center justify-end gap-1 text-[10px] text-[var(--fg-muted)]">
                    <span>
                      {new Date(msg.createdAt).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {isMine &&
                      (msg.pending ? (
                        <Clock
                          aria-label="Queued offline"
                          className="w-3 h-3 text-[var(--warning)]"
                        />
                      ) : readByRecipient ? (
                        <CheckCheck
                          aria-label="Read"
                          className="w-3.5 h-3.5 text-[var(--accent-secondary)]"
                        />
                      ) : (
                        <Check
                          aria-label="Sent"
                          className="w-3 h-3 text-[var(--fg-muted)]"
                        />
                      ))}
                  </div>
                </div>

                {/* Desktop 3-dots menu button (in front of received messages) */}
                {!isMine && (
                  <div className="relative self-center">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuMsgId(
                          openMenuMsgId === msg.id ? null : msg.id
                        );
                      }}
                      aria-label="Message options"
                      className="hidden sm:inline-flex opacity-0 group-hover/msg:opacity-100 focus:opacity-100 p-1 rounded-full text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-opacity cursor-pointer"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>

                    {openMenuMsgId === msg.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute left-0 bottom-7 z-30 w-28 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-lg py-1 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => triggerReply(msg)}
                          className="w-full px-3 py-1.5 text-left text-[var(--fg)] hover:bg-[var(--surface)] flex items-center gap-2 cursor-pointer"
                        >
                          <CornerUpLeft className="w-3 h-3" />
                          Reply
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Replying-To Banner */}
      {replyingTo && (
        <div className="px-4 py-2 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-2 text-xs">
          <div className="min-w-0 border-l-2 border-[var(--spark-gold)] pl-2.5">
            <p className="font-semibold text-[var(--spark-text)]">
              Replying to {replyingTo.senderName}
            </p>
            <p className="text-[var(--fg-secondary)] truncate">
              {replyingTo.content}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReplyingTo(null)}
            aria-label="Cancel reply"
            className="p-1 text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Media Preview Bar */}
      {pendingMedia && (
        <div className="px-4 py-2 border-t border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {pendingMedia.type === "video" ? (
              <video
                src={pendingMedia.url}
                className="w-10 h-10 rounded object-cover"
              />
            ) : (
              <img
                src={pendingMedia.url}
                alt={pendingMedia.name}
                className="w-10 h-10 rounded object-cover"
              />
            )}
            <span className="text-xs text-[var(--fg-secondary)] truncate">
              {pendingMedia.name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPendingMedia(null)}
            aria-label="Remove attachment"
            className="p-1 text-[var(--fg-muted)] hover:text-[var(--error)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Expanded Categorized Emoji Pack Popover */}
      {showEmoji && (
        <div className="border-t border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center gap-1 px-2.5 pt-2 border-b border-[var(--border)] overflow-x-auto">
            {EMOJI_CATEGORIES.map((cat, idx) => (
              <button
                key={cat.label}
                type="button"
                onClick={() => setEmojiTab(idx)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded-t transition-colors whitespace-nowrap cursor-pointer ${
                  emojiTab === idx
                    ? "bg-[var(--bg-elevated)] text-[var(--spark-text)] border-b-2 border-[var(--spark-gold)]"
                    : "text-[var(--fg-muted)] hover:text-[var(--fg)]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
          <div className="p-2.5 grid grid-cols-9 gap-1 max-h-36 overflow-y-auto">
            {EMOJI_CATEGORIES[emojiTab].emojis.map((emoji, i) => (
              <button
                key={`${emoji}-${i}`}
                type="button"
                onClick={() => handleDraftChange(`${draft}${emoji}`)}
                className="p-1.5 rounded hover:bg-[var(--surface-hover)] text-lg leading-none flex items-center justify-center cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p className="px-4 py-1.5 text-[11px] text-[var(--error)] bg-[var(--error)]/10">
          {error}
        </p>
      )}

      {/* Input Bar */}
      <form
        onSubmit={handleSend}
        className="p-3 border-t border-[var(--border)] bg-[var(--bg-elevated)] flex items-center gap-2 shrink-0"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          onChange={handleFileSelect}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => setShowEmoji((prev) => !prev)}
          aria-label="Toggle emoji picker"
          className={`p-2 rounded-[var(--radius-sm)] transition-colors cursor-pointer ${
            showEmoji
              ? "bg-[var(--surface)] text-[var(--spark-text)]"
              : "text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)]"
          }`}
        >
          <Smile className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Attach image or video"
          className="p-2 rounded-[var(--radius-sm)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
        >
          <Paperclip className="w-4 h-4" />
        </button>

        <input
          ref={inputRef}
          type="text"
          value={draft}
          maxLength={2000}
          onChange={(e) => handleDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              inputRef.current?.blur();
              setShowEmoji(false);
            }
          }}
          placeholder="Type a message..."
          className="flex-1 px-3.5 py-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:border-[var(--accent-secondary)]"
        />
        <Button type="submit" variant="primary" size="sm" aria-label="Send message">
          <Send className="w-4 h-4" />
        </Button>
      </form>

      {/* Media Lightbox */}
      {expandedMedia && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setExpandedMedia(null)}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setExpandedMedia(null)}
            aria-label="Close media preview"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          {expandedMedia.type === "video" ? (
            <video
              src={expandedMedia.url}
              controls
              autoPlay
              className="max-w-full max-h-[85vh] rounded-lg"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <img
              src={expandedMedia.url}
              alt="Expanded attachment"
              className="max-w-full max-h-[85vh] rounded-lg object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          )}
        </div>
      )}
    </section>
  );
}
