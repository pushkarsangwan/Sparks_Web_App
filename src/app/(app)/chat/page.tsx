"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Chat, Session } from "@/types/index";
import {
  loadChats,
  loadSparks,
  startOrOpenSparkChat,
  deleteChat,
  subscribeChatsRealtime,
  subscribeMessagesRealtime,
  mergeMessageLists,
} from "@/lib/storage";
import { subscribeChatRealtime, emitRealtimeEvent } from "@/lib/realtime";
import { getSession } from "@/lib/auth";
import { ChatCard } from "@/components/Chat/ChatCard";
import { ChatWindow } from "@/components/Chat/ChatWindow";

export default function ChatPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const chatIdParam = searchParams?.get("chatId");
  const [session, setSession] = useState<Session | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  // Distinguish "still loading" from "genuinely empty" so a slow sync never
  // shows a scary permanent-looking empty state over real history.
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const mountedRef = useRef(true);
  const unsubChatsRef = useRef<() => void>(() => {});
  const unsubMessagesRefs = useRef<Map<string, () => void>>(new Map());

  // Handle URL param - select chat when ?chatId= is present
  useEffect(() => {
    if (!chatIdParam) return;
    setSelectedChatId(chatIdParam);
    setIsExpanded(true);
    // Ensure chats list includes the chat from localStorage
    setChats(loadChats());
  }, [chatIdParam]);

  useEffect(() => {
    mountedRef.current = true;
    const s = getSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);

    // Initial load from localStorage
    const local = loadChats();
    setChats(local);
    setLoading(false);

    // Subscribe to chat list via storage.ts (unified system) - returns merged chats directly
    unsubChatsRef.current = subscribeChatsRealtime(s.entryNumber, (mergedChats) => {
      if (!mountedRef.current) return;
      setChats(mergedChats);
      setSyncing(false);
      // Auto-select chat if URL has chatId param
      if (chatIdParam && mergedChats.some(c => c.id === chatIdParam)) {
        setSelectedChatId(chatIdParam);
        setIsExpanded(true);
      }
    });

    // Set up message listeners for all chats (keeps local cache warm)
    const setupMessageListeners = (chatList: Chat[]) => {
      // Clean up old listeners
      unsubMessagesRefs.current.forEach(unsub => unsub());
      unsubMessagesRefs.current.clear();

      // Set up listeners for all chats (could limit to recent ones for performance)
      chatList.forEach(chat => {
        if (!unsubMessagesRefs.current.has(chat.id)) {
          const unsub = subscribeMessagesRealtime(chat.id, () => {
            // Messages updated via real-time listener
          });
          unsubMessagesRefs.current.set(chat.id, unsub);
        }
      });
    };

    // Initial setup
    setupMessageListeners(local);

    // Listen for session changes (user switching accounts in same tab)
    const handleSessionChange = () => {
      const newSession = getSession();
      if (newSession) {
        setSession(newSession);
        // Re-establish chats listener for new user
        unsubChatsRef.current();
        const localNew = loadChats();
        setChats(localNew);
        setLoading(false);
        unsubChatsRef.current = subscribeChatsRealtime(newSession.entryNumber, (merged) => {
          if (mountedRef.current) {
            setChats(merged);
            setSyncing(false);
            setupMessageListeners(merged);
          }
        });
      }
    };
    window.addEventListener("sparks:user-updated", handleSessionChange);

    return () => {
      mountedRef.current = false;
      unsubChatsRef.current();
      unsubMessagesRefs.current.forEach(unsub => unsub());
      unsubMessagesRefs.current.clear();
      window.removeEventListener("sparks:user-updated", handleSessionChange);
    };
  }, [router, chatIdParam]);

  const handleSelectChat = useCallback((chat: Chat) => {
    setSelectedChatId(chat.id);
    setIsExpanded(true);
  }, []);

  const handleCloseChat = useCallback(() => {
    setSelectedChatId(null);
    setIsExpanded(false);
  }, []);

  const handleDeleteChat = useCallback((chatId: string) => {
    deleteChat(chatId);
    setChats(loadChats());
    setSelectedChatId(null);
  }, []);

  const selectedChat = useMemo(() => {
    return chats.find((c) => c.id === selectedChatId) || null;
  }, [chats, selectedChatId]);

  const handleSparkChat = useCallback(async (sparkId: string) => {
    if (!session) return;
    const sparks = loadSparks();
    const spark = sparks.find((s) => s.id === sparkId);
    if (!spark) return;

    const chat = await startOrOpenSparkChat({
      currentUserEntry: session.entryNumber,
      currentUserName: session.name,
      spark,
    });

    setChats((prev) => [chat, ...prev.filter((c) => c.id !== chat.id)]);
    setSelectedChatId(chat.id);
  }, [session]);

  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);

  if (!session) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">Loading session...</p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col">
      {/* Mobile: if detail view shown, show it instead of list */}
      {isMobile && selectedChat ? (
        <>
          <ChatWindow
            chat={selectedChat}
            currentEntryNumber={session.entryNumber}
            currentUserName={session.name}
            onClose={handleCloseChat}
            onDeleteChat={handleDeleteChat}
          />
          <button
            type="button"
            onClick={handleCloseChat}
            className="md:hidden fixed top-4 left-4 z-50 p-2 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border)] text-[var(--fg)] hover:bg-[var(--surface)] cursor-pointer"
            aria-label="Back to chats"
          >
            ← Back
          </button>
        </>
      ) : (
        <div className="flex-1 flex overflow-hidden">
          {/* Chat List - Collapsible Sidebar */}
          <div
            className={`border-r border-[var(--border)] bg-[var(--bg-elevated)] flex flex-col transition-all duration-300 ease-in-out ${
              isExpanded ? 'w-16' : 'w-full max-w-xs lg:max-w-[320px]'
            }`}
          >
            {/* Header */}
            <div className="px-3 py-3 border-b border-[var(--border)] flex items-center justify-between">
              {!isExpanded && (
                <h2 className="text-lg font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
                  Chats
                </h2>
              )}
              <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                aria-label={isExpanded ? "Expand chat list" : "Collapse chat list"}
                className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer flex-shrink-0"
              >
                {isExpanded ? (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                  </svg>
                )}
              </button>
            </div>

            {/* Chat Items */}
            <div className="flex-1 overflow-y-auto">
              {loading ? (
                <div className="p-4 text-center text-[var(--fg-muted)]">
                  <div className="w-6 h-6 mx-auto mb-2 rounded-full border-2 border-[var(--spark-gold)]/30 border-t-[var(--spark-gold)] animate-spin" />
                  <p className="text-sm">Loading conversations...</p>
                </div>
              ) : chats.length === 0 ? (
                <div className={`p-4 text-center text-[var(--fg-muted)] ${isExpanded && 'hidden'}`}>
                  <p className="text-sm mb-2">
                    {syncing ? "Checking for your conversations..." : "No direct messages yet."}
                  </p>
                  <p className="text-xs">Swipe on a Spark to start a chat.</p>
                </div>
              ) : (
                <>
                  {!isExpanded && syncing && (
                    <p className="px-4 py-1.5 text-[11px] text-[var(--fg-muted)]">
                      Syncing conversations…
                    </p>
                  )}
                  {chats.map((chat) => {
                    const otherEntry =
                      chat.participants.find((p) => p !== session?.entryNumber) ||
                      chat.participants[0] ||
                      "";
                    const otherName = chat.participantNames[otherEntry] || otherEntry || "Student";
                    const otherAvatar =
                      chat.participantAvatars?.[otherEntry];
                    const unread = chat.unreadCount?.[session?.entryNumber || ""] || 0;

                    return (
                      <button
                        key={chat.id}
                        onClick={() => handleSelectChat(chat)}
                        className={`w-full p-2.5 rounded-none border-none bg-transparent transition-all flex items-center gap-2.5 ${
                          selectedChatId === chat.id
                            ? "bg-[var(--accent-secondary)]/10 ring-1 ring-[var(--accent-secondary)]/30 ring-inset"
                            : "hover:bg-[var(--surface)]"
                        }`}
                        title={isExpanded ? otherName : ""}
                      >
                        <div className="relative flex-shrink-0">
                          <div className="w-10 h-10 rounded-full overflow-hidden border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center">
                            {otherAvatar ? (
                              <img
                                src={otherAvatar}
                                alt={otherName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-[var(--fg-muted)] text-xs font-medium">
                                {otherName.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                          {unread > 0 && (
                            <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-[var(--error)] text-white text-[10px] font-bold flex items-center justify-center">
                              {unread > 9 ? "9+" : unread}
                            </span>
                          )}
                          <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-green-500 border-2 border-[var(--bg-elevated)]" />
                        </div>
                        {!isExpanded && (
                          <div className="min-w-0 flex-1 text-left overflow-hidden">
                            <p className="text-sm font-medium text-[var(--fg)] truncate">{otherName}</p>
                            <p className="text-xs text-[var(--fg-muted)] truncate">
                              {chat.lastMessage.content}
                            </p>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          </div>

          {/* Chat Window or Empty state */}
          {selectedChat ? (
            <ChatWindow
              chat={selectedChat}
              currentEntryNumber={session.entryNumber}
              currentUserName={session.name}
              onClose={handleCloseChat}
              onDeleteChat={handleDeleteChat}
              mode="embedded"
            />
          ) : (
            <div className="hidden lg:flex flex-1 items-center justify-center bg-[var(--bg)]">
              <div className="text-center">
                <h3 className="text-lg font-medium text-[var(--fg)] mb-2">
                  Select a chat
                </h3>
                <p className="text-[var(--fg-muted)] text-sm">
                  Tap on a chat to start messaging.
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}