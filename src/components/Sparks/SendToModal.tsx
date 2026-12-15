"use client";

import { useState, useEffect, useCallback } from "react";
import { Spark, Chat, Session } from "@/types/index";
import { loadChats } from "@/lib/storage";
import { Button } from "@/components/UI/Button";
import { Avatar } from "@/components/UI/Avatar";
import { MessageSquare, X, ChevronRight, Sparkles } from "lucide-react";

interface SendToModalProps {
  spark: Spark;
  currentSession: Session;
  onClose: () => void;
  onSend: (chat: Chat) => void;
}

export function SendToModal({ spark, currentSession, onClose, onSend }: SendToModalProps) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [showAuthorOption, setShowAuthorOption] = useState(true);

  useEffect(() => {
    const loadedChats = loadChats();
    setChats(loadedChats);

    // Check if we already have a chat with the spark author
    const hasAuthorChat = loadedChats.some(
      (chat) => chat.participants.includes(spark.authorEntryNumber)
    );
    setShowAuthorOption(!hasAuthorChat);

    const handler = () => setChats(loadChats());
    window.addEventListener("sparks:chats-updated", handler);
    return () => window.removeEventListener("sparks:chats-updated", handler);
  }, [spark.authorEntryNumber]);

  const filteredChats = chats.filter((chat) => {
    const otherEntry = chat.participants.find((p) => p !== currentSession.entryNumber);
    const otherName = otherEntry ? chat.participantNames[otherEntry] || otherEntry : "Unknown";
    return otherName.toLowerCase().includes(searchQuery.toLowerCase());
  });

  const handleSelectChat = (chat: Chat) => {
    setSelectedChatId(chat.id);
  };

  const handleSelectAuthor = () => {
    setSelectedChatId(`author-${spark.authorEntryNumber}`);
  };

  const handleSend = () => {
    if (!selectedChatId) return;

    if (selectedChatId.startsWith("author-")) {
      // Create a synthetic chat object for the author
      const authorChat: Chat = {
        id: selectedChatId,
        participants: [currentSession.entryNumber, spark.authorEntryNumber],
        participantNames: {
          [currentSession.entryNumber]: currentSession.name,
          [spark.authorEntryNumber]: spark.authorName,
        },
        participantAvatars: {
          [currentSession.entryNumber]: currentSession.avatarUrl || "",
          [spark.authorEntryNumber]: spark.authorAvatarUrl || "",
        },
        lastMessage: {
          content: "No messages yet",
          senderEntryNumber: "",
          timestamp: new Date().toISOString(),
          readBy: [currentSession.entryNumber],
        },
        unreadCount: {
          [currentSession.entryNumber]: 0,
          [spark.authorEntryNumber]: 0,
        },
        updatedAt: new Date().toISOString(),
      };
      onSend(authorChat);
    } else {
      const chat = chats.find((c) => c.id === selectedChatId);
      if (chat) {
        onSend(chat);
      }
    }
    onClose();
  };

  const formatTime = (iso: string) => {
    const date = new Date(iso);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 animate-in fade-in duration-200">
      <div className="bg-[var(--bg-elevated)] rounded-[var(--radius-xl)] border border-[var(--border)] w-full max-w-md max-h-[80vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-200">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="text-lg font-semibold text-[var(--fg)]">Send to Chat</h3>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search */}
        <div className="px-4 py-3 border-b border-[var(--border)]">
          <div className="relative">
            <MessageSquare className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--fg-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              className="w-full pl-10 pr-4 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-dim)]"
            />
          </div>
        </div>

        {/* Spark Preview */}
        <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--bg)]/50">
          <p className="text-xs font-medium text-[var(--fg-muted)] mb-1">Sharing:</p>
          <div className="flex items-center gap-3 p-3 bg-[var(--surface)] rounded-[var(--radius-sm)] border border-[var(--border)]">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <span className="text-xl">✨</span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[var(--fg)] truncate">{spark.title}</p>
              <p className="text-xs text-[var(--fg-muted)] truncate">{spark.body.slice(0, 80)}...</p>
            </div>
          </div>
        </div>

        {/* Chat List */}
        <div className="flex-1 overflow-y-auto p-4">
          {/* Spark Author Option - show at top if we don't already have a chat with them */}
          {showAuthorOption && !searchQuery && (
            <button
              onClick={handleSelectAuthor}
              className={`w-full text-left p-3 rounded-[var(--radius-md)] flex items-center gap-3 transition-all ${
                selectedChatId === `author-${spark.authorEntryNumber}`
                  ? "bg-primary/10 border border-primary ring-1 ring-primary/20"
                  : "bg-[var(--surface)] border border-[var(--border)] hover:border-primary/30 hover:bg-[var(--bg-elevated)]"
              } cursor-pointer`}
            >
              <Avatar name={spark.authorName} src={spark.authorAvatarUrl} size="md" online={selectedChatId === `author-${spark.authorEntryNumber}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-[var(--fg)] truncate">{spark.authorName}</p>
                  <span className="text-[10px] text-[var(--accent-secondary)] bg-[var(--accent-secondary)]/10 px-1.5 py-0.5 rounded-full">
                    Spark Author
                  </span>
                </div>
                <p className="text-xs text-[var(--fg-muted)] truncate mt-0.5">Start a new chat about this spark</p>
              </div>
              {selectedChatId === `author-${spark.authorEntryNumber}` && (
                <ChevronRight className="w-5 h-5 text-primary shrink-0" />
              )}
            </button>
          )}

          {filteredChats.length === 0 && !showAuthorOption && !searchQuery ? (
            <div className="text-center py-8 text-[var(--fg-muted)]">
              <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-50" />
              <p className="text-sm">No direct messages yet</p>
            </div>
          ) : filteredChats.length === 0 && searchQuery ? (
            <div className="text-center py-8 text-[var(--fg-muted)]">
              <MessageSquare className="w-10 h-10 mx-auto mb-3 opacity-50" />
              <p className="text-sm">No chats match your search</p>
              <button
                onClick={() => setSearchQuery("")}
                className="text-xs text-[var(--accent-secondary)] hover:underline mt-2 inline-block cursor-pointer"
              >
                Clear search
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredChats.map((chat) => {
                const otherEntry = chat.participants.find((p) => p !== currentSession.entryNumber);
                const otherName = otherEntry ? chat.participantNames[otherEntry] || otherEntry : "Unknown";
                const otherAvatar = otherEntry ? chat.participantAvatars?.[otherEntry] : undefined;
                const isSelected = selectedChatId === chat.id;
                const unread = chat.unreadCount?.[currentSession.entryNumber] || 0;
                const lastMsg = chat.lastMessage?.content || "No messages yet";

                return (
                  <button
                    key={chat.id}
                    onClick={() => handleSelectChat(chat)}
                    className={`w-full text-left p-3 rounded-[var(--radius-md)] flex items-center gap-3 transition-all ${
                      isSelected
                        ? "bg-primary/10 border border-primary ring-1 ring-primary/20"
                        : "bg-[var(--surface)] border border-[var(--border)] hover:border-primary/30 hover:bg-[var(--bg-elevated)]"
                    } cursor-pointer`}
                  >
                    <Avatar name={otherName} src={otherAvatar} size="md" online={isSelected} />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-[var(--fg)] truncate">{otherName}</p>
                        <span className="text-[10px] text-[var(--fg-muted)] shrink-0">
                          {formatTime(chat.lastMessage?.timestamp || chat.updatedAt)}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--fg-muted)] truncate mt-0.5">{lastMsg}</p>
                    </div>

                    {isSelected && (
                      <ChevronRight className="w-5 h-5 text-primary shrink-0" />
                    )}

                    {unread > 0 && (
                      <span className="shrink-0 inline-flex items-center justify-center min-w-5 h-5 px-1.5 rounded-full bg-[var(--error)] text-white text-[10px] font-bold">
                        {unread}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--bg)]/50 flex items-center justify-end gap-3">
          <Button variant="ghost" onClick={onClose} size="sm">
            Cancel
          </Button>
          <Button
            onClick={handleSend}
            disabled={!selectedChatId}
            size="sm"
            style={{ background: "linear-gradient(135deg, var(--primary) 0%, var(--primary-glow) 100%)" }}
          >
            Send to {chats.find((c) => c.id === selectedChatId) ? "Chat" : "Selected Chat"}
          </Button>
        </div>
      </div>
    </div>
  );
}