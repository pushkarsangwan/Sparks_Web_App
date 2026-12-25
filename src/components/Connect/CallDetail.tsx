"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  MapPin,
  Calendar,
  Clock,
  Timer,
  Users,
  User as UserIcon,
  MessageCircle,
  Check,
  XCircle,
  Send,
  AlertCircle,
  GraduationCap,
} from "lucide-react";
import { Call, JoinRequest, Session } from "@/types/index";
import {
  loadCallById,
  loadRequestsForCall,
  updateJoinRequest,
  createJoinRequest,
  cancelJoinRequest,
  openOrCreateDirectChat,
  isCallFull,
  canAcceptMore,
  canMessageInCall,
} from "@/lib/connect-storage";
import { toast } from "sonner";
import { getTimeUntilExpiry, getPresetLocationById, getCategoryConfig } from "@/lib/connect";
import { Avatar } from "@/components/UI/Avatar";
import { SeatsBar, getCategoryMeta } from "./CallCard";

interface CallDetailProps {
  callId: string;
  session: Session;
  onClose: () => void;
}

function formatDateTime(iso?: string): string {
  if (!iso) return "";
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function CallDetail({ callId, session, onClose }: CallDetailProps) {
  const router = useRouter();
  const [call, setCall] = useState<Call | null>(null);
  const [requests, setRequests] = useState<JoinRequest[]>([]);
  const [myRequest, setMyRequest] = useState<JoinRequest | null>(null);
  const [requestError, setRequestError] = useState<string>("");
  const [isRequesting, setIsRequesting] = useState(false);
  // Optimistic UI: track processing requests to prevent duplicate clicks
  const [processingAccept, setProcessingAccept] = useState<Set<string>>(new Set());
  const [processingIgnore, setProcessingIgnore] = useState<Set<string>>(new Set());

  const refresh = useCallback(() => {
    const found = loadCallById(callId);
    setCall(found);
    if (found) {
      const reqs = loadRequestsForCall(callId);
      setRequests(reqs);
      setMyRequest(reqs.find((r) => r.requesterEntryNumber === session.entryNumber) || null);
    }
  }, [callId, session.entryNumber]);

  useEffect(() => {
    refresh();
    const handler = () => refresh();
    window.addEventListener("sparks:connect-calls-updated", handler);
    window.addEventListener("sparks:connect-requests-updated", handler);
    return () => {
      window.removeEventListener("sparks:connect-calls-updated", handler);
      window.removeEventListener("sparks:connect-requests-updated", handler);
    };
  }, [refresh]);

  if (!call) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
        <div className="bg-[var(--bg-elevated)] rounded-[var(--radius-lg)] border border-[var(--border)] p-8 text-center">
          <AlertCircle className="w-8 h-8 mx-auto mb-2 text-[var(--error)]" />
          <p className="text-sm text-[var(--fg-secondary)]">Call not found or has been deleted.</p>
        </div>
      </div>
    );
  }

  const meta = getCategoryMeta(call.category);
  const isCreator = call.authorEntryNumber === session.entryNumber;
  const full = isCallFull(call);
  const timeLeft = getTimeUntilExpiry(call.expiresAt);
  const expired = timeLeft.expired || call.status === "expired";

  const pendingRequests = requests.filter((r) => r.status === "pending");
  const acceptedRequests = requests.filter((r) => r.status === "accepted");

  const locationName = call.location
    ? call.location.customName || call.location.presetName || ""
    : call.destination || "";

  // Build privacy-safe location label (hide room numbers for non-participants)
  const showRoom = isCreator || (myRequest && myRequest.status === "accepted");
  const locationDisplay = (() => {
    if (!call.location) return "";
    const preset = call.location.presetId ? getPresetLocationById(call.location.presetId) : undefined;
    let label = call.location.customName || call.location.presetName || "";
    if (preset && showRoom && call.location.roomNumber) {
      label += ` · Room ${call.location.roomNumber}`;
      if (call.location.extraFields?.hostelWing) label += ` (${call.location.extraFields.hostelWing} Wing)`;
      if (call.location.extraFields?.sabBlock) label += ` · Block ${call.location.extraFields.sabBlock}`;
      if (call.location.extraFields?.sabFloor) label += ` · Floor ${call.location.extraFields.sabFloor}`;
    }
    return label;
  })();

  const handleRequestJoin = async () => {
    if (!session || isRequesting) return;
    setIsRequesting(true);
    setRequestError("");
    const result = createJoinRequest(callId, session.entryNumber, session.name, session.avatarUrl);
    if ("error" in result) {
      setRequestError(result.error);
    } else {
      setMyRequest(result);
    }
    setIsRequesting(false);
    refresh();
  };

  const handleCancelRequest = () => {
    if (!myRequest) return;
    cancelJoinRequest(myRequest.id, session.entryNumber);
    setMyRequest(null);
    refresh();
  };

  const handleAcceptRequest = async (requestId: string) => {
    // Optimistic UI: disable button immediately and remove from pending list
    if (processingAccept.has(requestId)) return; // Already processing
    setProcessingAccept(prev => new Set(prev).add(requestId));

    // Optimistically update local state - filter out the request from pending
    setRequests(prev => prev.filter(r => r.id !== requestId));

    try {
      await updateJoinRequest(requestId, "accepted");
      refresh();
    } catch (err) {
      console.error("Failed to accept request:", err);
    } finally {
      // Re-enable after a short delay
      setTimeout(() => {
        setProcessingAccept(prev => {
          const next = new Set(prev);
          next.delete(requestId);
          return next;
        });
      }, 300);
    }
  };

  const handleIgnoreRequest = async (requestId: string) => {
    // Optimistic UI: disable button immediately and remove from pending list
    if (processingIgnore.has(requestId)) return; // Already processing
    setProcessingIgnore(prev => new Set(prev).add(requestId));

    // Optimistically update local state - filter out the request from pending
    setRequests(prev => prev.filter(r => r.id !== requestId));

    try {
      await updateJoinRequest(requestId, "ignored");
      refresh();
    } catch (err) {
      console.error("Failed to ignore request:", err);
    } finally {
      // Re-enable after a short delay
      setTimeout(() => {
        setProcessingIgnore(prev => {
          const next = new Set(prev);
          next.delete(requestId);
          return next;
        });
      }, 300);
    }
  };

  const handleMessageCreator = async () => {
    if (!canMessageInCall(call, session.entryNumber)) {
      toast.error("You can only message the creator after your join request is accepted.");
      return;
    }
    try {
      const chat = await openOrCreateDirectChat({
        currentUserEntry: session.entryNumber,
        currentUserName: session.name,
        targetEntry: call.authorEntryNumber,
        targetName: call.authorName,
      });
      onClose();
      // Ensure the chat is created before navigation
      router.push(`/chat?chatId=${encodeURIComponent(chat.id)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open chat.");
    }
  };

  const handleMessageParticipant = async (participantEntry: string, participantName: string) => {
    if (!canMessageInCall(call, session.entryNumber)) {
      toast.error("You can only message participants after your join request is accepted.");
      return;
    }
    try {
      const chat = await openOrCreateDirectChat({
        currentUserEntry: session.entryNumber,
        currentUserName: session.name,
        targetEntry: participantEntry,
        targetName: participantName,
      });
      onClose();
      // Ensure the chat is created before navigation
      router.push(`/chat?chatId=${encodeURIComponent(chat.id)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not open chat.");
    }
  };

  const canRequest = !isCreator && !myRequest && !full && !expired && call.status === "active";
  // Study-notes category: direct message without join request (capacity === 0 means unlimited)
  const canDirectMessage = !isCreator && !myRequest && !expired && call.category === "study-notes";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-elevated)]/90 backdrop-blur-lg animate-popIn p-4"
      onClick={onClose}
    >
      <div
        className="relative z-10 w-full max-w-2xl max-h-[90vh] rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar name={call.authorName} src={call.authorAvatarUrl} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--fg)] truncate">
                {isCreator ? "You" : call.authorName}
              </p>
              <p className="text-xs text-[var(--fg-muted)] font-mono truncate">
                {call.authorEntryNumber}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border"
              style={{
                borderColor: `${meta.color}45`,
                backgroundColor: `${meta.color}18`,
                color: meta.color,
              }}
            >
              <Users className="w-3 h-3" />
              {meta.name}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Title & status */}
          <div>
            <h2 className="font-[family-name:var(--font-space-grotesk)] text-xl font-semibold text-[var(--fg)] leading-snug mb-2">
              {call.title}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {expired && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--error)]/10 text-[var(--error)]">
                  EXPIRED
                </span>
              )}
              {!expired && full && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--accent-dim)] text-[var(--accent)]">
                  FULL
                </span>
              )}
              {!expired && !full && call.status === "active" && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--success)]/10 text-[var(--success)]">
                  ACTIVE
                </span>
              )}
            </div>
          </div>

          {/* Description */}
          {call.description && (
            <p className="text-sm text-[var(--fg-secondary)] leading-relaxed whitespace-pre-wrap">
              {call.description}
            </p>
          )}

          {/* Category-specific fields */}
          <div className="rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] p-3.5 space-y-2.5">
            {call.category === "trips" && call.destination && (
              <DetailRow icon={<MapPin className="w-3.5 h-3.5" />} label="Destination" value={call.destination} />
            )}
            {call.category === "meetups" && call.purpose && (
              <DetailRow icon={<Users className="w-3.5 h-3.5" />} label="Purpose" value={call.purpose} />
            )}
            {call.category === "event-preparation" && (
              <>
                {call.eventName && (
                  <DetailRow icon={<Calendar className="w-3.5 h-3.5" />} label="Event" value={call.eventName} />
                )}
                {call.helpNeeded && (
                  <DetailRow icon={<Users className="w-3.5 h-3.5" />} label="Help needed" value={call.helpNeeded} />
                )}
              </>
            )}
            {call.category === "party-invites" && call.purpose && (
              <DetailRow icon={<Users className="w-3.5 h-3.5" />} label="Type of gathering" value={call.purpose} />
            )}
            {call.category === "temporary-recruitment" && (
              <>
                {call.taskDescription && (
                  <DetailRow icon={<Users className="w-3.5 h-3.5" />} label="Task" value={call.taskDescription} />
                )}
                {call.skillsRequired && (
                  <DetailRow icon={<UserIcon className="w-3.5 h-3.5" />} label="Skills required" value={call.skillsRequired} />
                )}
                {call.compensation && (
                  <DetailRow icon={<Check className="w-3.5 h-3.5" />} label="In return" value={call.compensation} />
                )}
                {call.duration && (
                  <DetailRow icon={<Clock className="w-3.5 h-3.5" />} label="Duration" value={call.duration} />
                )}
              </>
            )}
            {call.category === "study-notes" && (
              <>
                {call.resourceRequired && (
                  <DetailRow icon={<GraduationCap className="w-3.5 h-3.5" />} label="Resource required" value={call.resourceRequired} />
                )}
                {call.subjectCourse && (
                  <DetailRow icon={<GraduationCap className="w-3.5 h-3.5" />} label="Subject / Course" value={call.subjectCourse} />
                )}
              </>
            )}
            {locationDisplay && (
              <DetailRow icon={<MapPin className="w-3.5 h-3.5" />} label="Location" value={locationDisplay} />
            )}
            {call.dateTime && (
              <DetailRow icon={<Calendar className="w-3.5 h-3.5" />} label="Date & Time" value={formatDateTime(call.dateTime)} />
            )}
          </div>

          {/* Additional details */}
          {call.additionalDetails && (
            <div>
              <h4 className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-1.5">
                Additional Details
              </h4>
              <p className="text-sm text-[var(--fg-secondary)] leading-relaxed whitespace-pre-wrap">
                {call.additionalDetails}
              </p>
            </div>
          )}

          {/* Expiry info */}
          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs text-[var(--fg-secondary)]">
              <Timer className="w-3.5 h-3.5 text-[var(--spark-gold)]" />
              {expired ? (
                <span>This call has expired</span>
              ) : (
                <span>
                  Expires in <strong className="text-[var(--fg)]">{timeLeft.hours}h {timeLeft.minutes}m</strong>
                </span>
              )}
            </div>
            <span className="text-[10px] text-[var(--fg-muted)]">
              Posted {formatDateTime(call.createdAt)}
            </span>
          </div>

          {/* Seats progress */}
          <div className="space-y-1.5">
            <SeatsBar filled={call.acceptedCount} total={call.capacity} />
          </div>

          {/* Request error */}
          {requestError && (
            <div className="rounded-[var(--radius-sm)] bg-[var(--error)]/10 border border-[var(--error)]/30 px-3 py-2 text-xs text-[var(--error)]">
              {requestError}
            </div>
          )}

          {/* Action area for non-creators */}
          {!isCreator && (
            <div className="space-y-2">
              {myRequest ? (
                <div className="rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[var(--fg)]">Your request status</p>
                      <p
                        className={`text-sm font-medium mt-0.5 ${
                          myRequest.status === "accepted"
                            ? "text-[var(--success)]"
                            : myRequest.status === "pending"
                            ? "text-[var(--spark-gold)]"
                            : "text-[var(--fg-muted)]"
                        }`}
                      >
                        {myRequest.status === "accepted"
                          ? "✓ Accepted — you can message the creator"
                          : myRequest.status === "pending"
                          ? "⏳ Pending creator approval"
                          : "Request was not accepted"}
                      </p>
                    </div>
                    {myRequest.status === "pending" && !expired && (
                      <button
                        type="button"
                        onClick={handleCancelRequest}
                        className="px-3 py-1.5 rounded-full text-xs font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--error)] hover:border-[var(--error)]/40 transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                  {myRequest.status === "accepted" && canMessageInCall(call, session.entryNumber) && (
                    <button
                      type="button"
                      onClick={handleMessageCreator}
                      className="mt-3 w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-[var(--radius-sm)] text-xs font-semibold bg-[var(--accent-secondary)]/15 text-[var(--accent-secondary)] border border-[var(--accent-secondary)]/30 hover:bg-[var(--accent-secondary)]/25 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Message {call.authorName}
                    </button>
                  )}
                </div>
              ) : canRequest ? (
                <button
                  type="button"
                  onClick={handleRequestJoin}
                  disabled={isRequesting}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[var(--radius-sm)] text-sm font-semibold bg-[#FCD34D] hover:bg-[#FDE047] text-[#991B1B] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Send className="w-4 h-4" />
                  {isRequesting ? "Sending request..." : "Request to Join"}
                </button>
              ) : canDirectMessage ? (
                // Study-notes: Direct message button without join request
                <button
                  type="button"
                  onClick={handleMessageCreator}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[var(--radius-sm)] text-sm font-semibold bg-[var(--accent-secondary)] hover:bg-[var(--accent-secondary)]/25 text-[var(--accent-secondary)] border border-[var(--accent-secondary)]/30 transition-all cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4" />
                  Message {call.authorName}
                </button>
              ) : (
                <div className="rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] px-3.5 py-2.5 text-center">
                  <p className="text-xs text-[var(--fg-muted)]">
                    {expired
                      ? "This call has expired"
                      : full
                      ? "This call is full"
                      : "Unable to request"}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Creator management panel */}
          {isCreator && (
            <div className="space-y-4">
              {/* Pending requests */}
              <div>
                <h4 className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-2 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  Pending Requests ({pendingRequests.length})
                </h4>
                {pendingRequests.length === 0 ? (
                  <p className="text-xs text-[var(--fg-muted)] px-1 py-2">
                    No pending requests yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {pendingRequests.map((req) => {
                        const isProcessingAccept = processingAccept.has(req.id);
                        const isProcessingIgnore = processingIgnore.has(req.id);
                        const isProcessing = isProcessingAccept || isProcessingIgnore;
                        return (
                          <div
                            key={req.id}
                            className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar name={req.requesterName} src={req.requesterAvatarUrl} size="xs" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[var(--fg)] truncate">
                                  {req.requesterName}
                                </p>
                                <p className="text-[10px] font-mono text-[var(--fg-muted)] truncate">
                                  {req.requesterEntryNumber}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleAcceptRequest(req.id)}
                                disabled={!canAcceptMore(call) || isProcessing}
                                className="px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed dark:bg-[#FCD34D] dark:text-[#991B1B] dark:hover:bg-[#FDE047] light:bg-[var(--error)] light:text-white light:hover:bg-[var(--error)]/90"
                                title={canAcceptMore(call) ? "Accept request" : "Call is full"}
                              >
                                <span className="inline-flex items-center gap-1">
                                  <Check className="w-3 h-3" />
                                  {isProcessingAccept ? "Processing..." : "Accept"}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleIgnoreRequest(req.id)}
                                disabled={isProcessing}
                                className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-[var(--border-hover)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <span className="inline-flex items-center gap-1">
                                  <XCircle className="w-3 h-3" />
                                  {isProcessingIgnore ? "Processing..." : "Ignore"}
                                </span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* Accepted participants */}
              <div>
                <h4 className="text-xs font-semibold text-[var(--fg-muted)] uppercase tracking-wide mb-2 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                  Accepted Participants ({acceptedRequests.length}/{call.capacity})
                </h4>
                {acceptedRequests.length === 0 ? (
                  <p className="text-xs text-[var(--fg-muted)] px-1 py-2">
                    No participants yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {acceptedRequests.map((req) => {
                        const canMsg = canMessageInCall(call, session.entryNumber);
                        return (
                          <div
                            key={req.id}
                            className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Avatar name={req.requesterName} src={req.requesterAvatarUrl} size="xs" />
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-[var(--fg)] truncate">
                                  {req.requesterName}
                                </p>
                                <p className="text-[10px] font-mono text-[var(--fg-muted)] truncate">
                                  {req.requesterEntryNumber}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleMessageParticipant(req.requesterEntryNumber, req.requesterName)}
                              disabled={!canMsg}
                              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                canMsg
                                  ? "text-[var(--fg-muted)] hover:text-[var(--accent-secondary)] hover:bg-[var(--surface-hover)]"
                                  : "opacity-40 cursor-not-allowed"
                              }`}
                              title={canMsg ? "Message participant" : "Only accepted participants can message"}
                            >
                              <MessageCircle className="w-4 h-4" />
                            </button>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DetailRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="text-[var(--fg-muted)] mt-0.5 shrink-0">{icon}</span>
      <div className="min-w-0">
        <p className="text-[10px] uppercase tracking-wide text-[var(--fg-muted)]">{label}</p>
        <p className="text-sm text-[var(--fg)] leading-snug">{value}</p>
      </div>
    </div>
  );
}