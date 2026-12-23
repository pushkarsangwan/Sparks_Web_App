"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Session } from "@/types/index";
import { getSession } from "@/lib/auth";
import {
  loadSparks,
  loadNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
  deleteNotification,
  deleteAllNotifications,
  subscribeNotificationsRealtime,
} from "@/lib/storage";
import type { Notification } from "@/types/index";
import { Bell, Heart, MessageCircle, Sparkles, Trash2, CheckCheck, UserPlus, UserMinus, Shield, Clock, Check, X, UserCheck } from "lucide-react";
import {
  updateJoinRequest,
  loadCallById,
  canAcceptMore,
} from "@/lib/connect-storage";
import { toast } from "sonner";

export default function NotificationsPage() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [processingAccept, setProcessingAccept] = useState<Set<string>>(new Set());
  const [processingIgnore, setProcessingIgnore] = useState<Set<string>>(new Set());

  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);
    setNotifications(loadNotifications());

    // Set up real-time Firestore listener for cross-device sync (PRIMARY DATA SOURCE)
    const unsubNotifs = subscribeNotificationsRealtime((remoteNotifs) => {
      setNotifications(remoteNotifs);
    });

    return () => {
      unsubNotifs();
    };
  }, [router]);

  const handleNotificationClick = useCallback(
    (notification: Notification) => {
      if (!session) return;

      // Mark as read - real-time listener will update state
      markNotificationAsRead(notification.id);

      // Navigate based on type
      if (notification.type === "message") {
        router.push("/chat");
      } else if (notification.type === "like" || notification.type === "comment" || notification.type === "spark-edited") {
        if (notification.sparkId) {
          router.push(`/sparks/${notification.sparkId}`);
        }
      } else if (notification.type === "join-request") {
        // Go to Connect page where the call is displayed
        if (notification.callId) router.push("/connect#my-calls");
      } else if (notification.type === "request-accepted" || notification.type === "request-ignored") {
        if (notification.callId) router.push("/connect#my-requests");
      } else if (notification.type === "call-expired") {
        if (notification.callId) router.push("/connect#my-calls");
      } else if (notification.type === "deletion-request" || notification.type === "deletion-approved") {
        // For deletion notifications, route to operator console (in Settings modal)
        // or to the spark/call that was moderated
        if (notification.sparkId) {
          router.push(`/sparks/${notification.sparkId}`);
        } else if (notification.callId) {
          router.push("/connect#my-calls");
        }
      } else if (notification.type === "account-banned") {
        // Route to login/profile - account is banned
        router.push("/");
      } else if (notification.type === "role-change") {
        // Route to profile page to see new role
        router.push("/profile");
      }
    },
    [router, session]
  );

  const handleMarkAllRead = useCallback(() => {
    markAllNotificationsAsRead();
    // Real-time listener will update state
  }, []);

  const handleDelete = useCallback((id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    deleteNotification(id);
    // Real-time listener will update state
  }, []);

  const handleDeleteAll = useCallback(() => {
    if (notifications.length === 0) return;
    if (window.confirm("Delete all notifications? This cannot be undone.")) {
      deleteAllNotifications();
      setNotifications([]);
      toast.success("All notifications deleted");
    }
  }, [notifications.length]);

  // Handle Accept/Ignore for join requests directly from notification
  const handleAcceptRequest = useCallback(
    async (notification: Notification, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!notification.requestId || !notification.callId) return;

      const call = loadCallById(notification.callId);
      if (!call) {
        toast.error("Call not found");
        return;
      }

      if (!canAcceptMore(call)) {
        toast.error("Call is full");
        return;
      }

      // Optimistic UI: disable button immediately
      const requestId = notification.requestId;
      if (processingAccept.has(requestId)) return; // Already processing
      setProcessingAccept(prev => new Set(prev).add(requestId));

      // Optimistic remove - will be synced by real-time listener
      setNotifications(prev => prev.filter(n => n.id !== notification.id));

      try {
        // Await the actual update so Firestore sync completes before UI refresh
        updateJoinRequest(requestId, "accepted");
        toast.success("Request accepted");

        // Refresh from storage after sync completes
        setTimeout(() => {
          setNotifications(loadNotifications());
          setProcessingAccept(prev => {
            const next = new Set(prev);
            next.delete(requestId);
            return next;
          });
        }, 300);
      } catch (err) {
        console.error("Failed to accept request:", err);
        toast.error("Failed to accept request");
        // Restore notification on error
        setNotifications(loadNotifications());
        setProcessingAccept(prev => {
          const next = new Set(prev);
          next.delete(requestId);
          return next;
        });
      }
    },
    []
  );

  const handleIgnoreRequest = useCallback(
    async (notification: Notification, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!notification.requestId || !notification.callId) return;

      // Optimistic UI: disable button immediately
      const requestId = notification.requestId;
      if (processingIgnore.has(requestId)) return; // Already processing
      setProcessingIgnore(prev => new Set(prev).add(requestId));

      // Optimistic remove - will be synced by real-time listener
      setNotifications(prev => prev.filter(n => n.id !== notification.id));

      try {
        updateJoinRequest(requestId, "ignored");
        toast.info("Request ignored");

        // Refresh from storage after sync completes
        setTimeout(() => {
          setNotifications(loadNotifications());
          setProcessingIgnore(prev => {
            const next = new Set(prev);
            next.delete(requestId);
            return next;
          });
        }, 300);
      } catch (err) {
        console.error("Failed to ignore request:", err);
        toast.error("Failed to ignore request");
        // Restore notification on error
        setNotifications(loadNotifications());
        setProcessingIgnore(prev => {
          const next = new Set(prev);
          next.delete(requestId);
          return next;
        });
      }
    },
    []
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const getIconForType = (type: Notification["type"]) => {
    switch (type) {
      case "like":
        return <Heart className="w-4 h-4" />;
      case "comment":
        return <MessageCircle className="w-4 h-4" />;
      case "message":
        return <MessageCircle className="w-4 h-4" />;
      case "follow":
        return <Sparkles className="w-4 h-4" />;
      case "join-request":
        return <UserPlus className="w-4 h-4" />;
      case "request-accepted":
        return <Check className="w-4 h-4" />;
      case "request-ignored":
        return <UserMinus className="w-4 h-4" />;
      case "call-expired":
        return <Clock className="w-4 h-4" />;
      case "spark-edited":
        return <Sparkles className="w-4 h-4" />;
      case "deletion-request":
        return <Shield className="w-4 h-4" />;
      case "deletion-approved":
        return <CheckCheck className="w-4 h-4" />;
      case "account-banned":
        return <Shield className="w-4 h-4" />;
      case "role-change":
        return <UserCheck className="w-4 h-4" />;
      default:
        return <Bell className="w-4 h-4" />;
    }
  };

  const getIconColor = (type: Notification["type"]) => {
    switch (type) {
      case "like":
        return "text-[var(--accent)]";
      case "comment":
        return "text-[var(--accent-secondary)]";
      case "message":
        return "text-[var(--spark-gold)]";
      case "join-request":
        return "text-[var(--spark-gold)]";
      case "request-accepted":
        return "text-[var(--success)]";
      case "request-ignored":
        return "text-[var(--error)]";
      case "call-expired":
        return "text-[var(--error)]";
      case "spark-edited":
        return "text-[var(--spark-gold)]";
      case "deletion-request":
        return "text-[var(--error)]";
      case "deletion-approved":
        return "text-[var(--success)]";
      case "account-banned":
        return "text-[var(--error)]";
      case "role-change":
        return "text-[var(--success)]";
      default:
        return "text-[var(--fg-muted)]";
    }
  };

  const formatTime = (iso: string) => {
    const diffMs = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return "now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return new Date(iso).toLocaleDateString();
  };

  if (!session) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">Loading...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <h2 className="text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
          Notifications
        </h2>
        <div className="flex items-center gap-2 sm:gap-3">
          {unreadCount > 0 && (
            <>
              <span className="text-xs text-[var(--accent)] font-medium whitespace-nowrap">
                {unreadCount} unread
              </span>
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1 text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mark all read</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleDeleteAll}
            className="inline-flex items-center gap-1 text-xs text-[var(--fg-muted)] hover:text-[var(--error)] transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Delete All</span>
          </button>
        </div>
      </div>

      {notifications.length === 0 ? (
        <div className="text-center py-10 text-[var(--fg-muted)]">
          <Bell className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p>No notifications yet.</p>
          <p className="text-xs mt-1">Likes, comments and messages will show up here.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((notification) => {
            // Resolve actor name + avatar from the live spark if still available
            const actorSpark = loadSparks().find(
              (s) => s.authorEntryNumber === notification.actorEntryNumber
            );
            const actorName = actorSpark?.authorName || notification.actorName;

            // Get spark title
            const spark = loadSparks().find((s) => s.id === notification.sparkId);
            const sparkTitle = spark?.title || notification.callTitle || "a Spark";

            const actionText =
              notification.type === "like"
                ? "liked your Spark"
                : notification.type === "comment"
                ? "commented on your Spark"
                : notification.type === "message"
                ? "sent you a message"
                : notification.type === "follow"
                ? "followed you"
                : notification.type === "join-request"
                ? "requested to join your Call"
                : notification.type === "request-accepted"
                ? "accepted your request to join"
                : notification.type === "request-ignored"
                ? "ignored your request"
                : notification.type === "call-expired"
                ? "expired due to no requests"
                : notification.type === "spark-edited"
                ? "edited your Spark (admin)"
                : notification.type === "deletion-request"
                ? "requested deletion of your Spark"
                : notification.type === "deletion-approved"
                ? "approved deletion of your Spark"
                : notification.type === "account-banned"
                ? "your account has been suspended"
                : notification.type === "role-change"
                ? "promoted you to Admin"
                : "sent a notification";

            // Title to display
            const displayTitle =
              notification.type === "like" || notification.type === "comment" || notification.type === "spark-edited"
                ? sparkTitle
                : notification.type === "message"
                ? notification.callTitle || ""
                : notification.type === "deletion-request" || notification.type === "deletion-approved"
                ? notification.callTitle || sparkTitle || "a Spark"
                : notification.callTitle || "";

            return (
              <div key={notification.id} className="relative group">
                <button
                  onClick={() => handleNotificationClick(notification)}
                  onMouseEnter={() => {
                    if (!notification.read) {
                      markNotificationAsRead(notification.id);
                      setNotifications(loadNotifications());
                    }
                  }}
                  className={`w-full text-left p-3 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border transition-all cursor-pointer ${
                    notification.read
                      ? "border-[var(--border)] hover:border-[var(--border-hover)]"
                      : "border-[var(--accent)]/35 bg-[var(--accent-dim)]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`p-2 rounded-lg ${
                        notification.read ? "bg-[var(--surface)]" : "bg-[var(--accent-dim)]"
                      }`}
                    >
                      <span className={getIconColor(notification.type)}>
                        {getIconForType(notification.type)}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-sm font-medium text-[var(--fg)]">{actorName}</span>
                        {!notification.read && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] flex-shrink-0" />
                        )}
                        <span className="text-[10px] text-[var(--fg-muted)] ml-auto shrink-0">
                          {formatTime(notification.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-[var(--fg-secondary)]">{actionText}</p>
                      <p className="text-xs text-[var(--fg-muted)] mt-1 line-clamp-1">
                        {displayTitle}
                      </p>
                    </div>
                  </div>
                </button>
                {/* Action buttons for join-request notifications (show for all join-requests with requestId) */}
                {notification.type === "join-request" && notification.requestId && (
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={(e) => handleAcceptRequest(notification, e)}
                      disabled={processingAccept.has(notification.requestId)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[var(--success)] hover:bg-[var(--success)]/90 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      aria-label="Accept join request"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => handleIgnoreRequest(notification, e)}
                      disabled={processingIgnore.has(notification.requestId)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[var(--fg-muted)] hover:text-[var(--error)] bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--error)]/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      aria-label="Ignore join request"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
                {/* Delete button on hover */}
                <button
                  type="button"
                  onClick={(e) => handleDelete(notification.id, e)}
                  className="absolute top-2 right-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 p-1 rounded text-[var(--fg-muted)] hover:text-[var(--error)] hover:bg-[var(--surface)] transition-all cursor-pointer"
                  aria-label="Delete notification"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
