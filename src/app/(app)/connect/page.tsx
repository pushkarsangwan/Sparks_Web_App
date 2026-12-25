"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Search, MapPin, X, Users } from "lucide-react";
import { Call, CallCategory, Session, JoinRequest } from "@/types/index";
import { getSession, getCurrentUserRole, canDeleteAnyPost } from "@/lib/auth";
import { CALL_CATEGORIES, PRESET_LOCATIONS, searchPresetLocations } from "@/lib/connect";
import {
  loadActiveCalls,
  loadCallsByAuthor,
  loadRequestsByRequester,
  processExpiredCalls,
  subscribeCallsRealtime,
  subscribeRequestsRealtime,
} from "@/lib/connect-storage";
import { CallCard, getCategoryMeta, SeatsBarInline } from "@/components/Connect/CallCard";
import { CallDetail } from "@/components/Connect/CallDetail";
import { CreateCallForm } from "@/components/Connect/CreateCallForm";

type TabView = "browse" | "my-calls" | "my-requests";

export default function ConnectPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [session, setSession] = useState<Session | null>(null);
  const [calls, setCalls] = useState<Call[]>([]);
  const [tab, setTab] = useState<TabView>("browse");
  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<CallCategory | null>(null);
  const [locationFilter, setLocationFilter] = useState("");
  const [showLocationFilter, setShowLocationFilter] = useState(false);
  const [locationQuery, setLocationQuery] = useState("");
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingCallId, setEditingCallId] = useState<string | null>(null);
  const [myRequests, setMyRequests] = useState<JoinRequest[]>([]);
  const unsubCallsRef = useRef<() => void>(() => {});

  // Session + initial load + Firestore real-time listeners (mounted ONCE)
  useEffect(() => {
    const s = getSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);

    const hash = window.location.hash.replace("#", "");
    if (hash === "my-calls" || hash === "my-requests" || hash === "browse") {
      setTab(hash);
    }

    // Run expiry processing on page load
    processExpiredCalls();

    const categoryParam = searchParams?.get("category") as CallCategory | null;
    if (categoryParam && CALL_CATEGORIES.some((c) => c.id === categoryParam)) {
      setSelectedCategory(categoryParam);
    }

    // Initial load from localStorage (fast render)
    setCalls(loadActiveCalls());
    setMyRequests(loadRequestsByRequester(s.entryNumber));

    // Set up real-time Firestore listeners (kept alive for page lifetime)
    const unsubCalls = subscribeCallsRealtime((activeCalls) => {
      setCalls(activeCalls);
    });
    const unsubReqs = subscribeRequestsRealtime((requests) => {
      setMyRequests(requests.filter((r) => r.requesterEntryNumber === s.entryNumber));
    });

    return () => {
      unsubCalls();
      unsubReqs();
    };
  }, [router, searchParams]);

  // Refresh calls on updates + periodic expiry sweep
  const refreshCalls = useCallback(() => {
    setCalls(loadActiveCalls());
    if (session) {
      setMyRequests(loadRequestsByRequester(session.entryNumber));
    }
  }, [session]);

  useEffect(() => {
    const handler = () => refreshCalls();
    window.addEventListener("sparks:connect-calls-updated", handler);
    window.addEventListener("sparks:connect-requests-updated", handler);
    window.addEventListener("storage", handler);

    // Periodic expiry sweep — guarantees the halfway rule runs even while idle
    const sweep = setInterval(() => processExpiredCalls(), 60_000);
    return () => {
      window.removeEventListener("sparks:connect-calls-updated", handler);
      window.removeEventListener("sparks:connect-requests-updated", handler);
      window.removeEventListener("storage", handler);
      clearInterval(sweep);
    };
  }, [refreshCalls, session]);

  const filteredCalls = useMemo(() => {
    let filtered = calls;

    if (selectedCategory) {
      filtered = filtered.filter((c) => c.category === selectedCategory);
    }

    if (locationFilter.trim()) {
      const lower = locationFilter.toLowerCase().trim();
      filtered = filtered.filter(
        (c) =>
          c.location?.presetName?.toLowerCase().includes(lower) ||
          c.location?.customName?.toLowerCase().includes(lower)
      );
    }

    if (search.trim()) {
      const lower = search.toLowerCase().trim();
      filtered = filtered.filter(
        (c) =>
          c.title.toLowerCase().includes(lower) ||
          c.description?.toLowerCase().includes(lower) ||
          c.additionalDetails?.toLowerCase().includes(lower) ||
          c.destination?.toLowerCase().includes(lower) ||
          c.purpose?.toLowerCase().includes(lower) ||
          c.eventName?.toLowerCase().includes(lower) ||
          c.taskDescription?.toLowerCase().includes(lower) ||
          c.resourceRequired?.toLowerCase().includes(lower)
      );
    }

    return filtered;
  }, [calls, selectedCategory, locationFilter, search]);

  const myCalls = useMemo(() => {
    if (!session) return [];
    return loadCallsByAuthor(session.entryNumber).filter((c) => c.status !== "deleted");
  }, [session, calls]);

  const filteredLocationResults = useMemo(() => {
    return searchPresetLocations(locationQuery);
  }, [locationQuery]);

  if (!session) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">Loading session...</p>
      </div>
    );
  }

  const handleCreateCall = () => {
    setEditingCallId(null);
    setShowCreateForm(true);
  };

  const handleEditCall = (callId: string) => {
    setEditingCallId(callId);
    setShowCreateForm(true);
  };

  const handleDeleteCall = (callId: string, authorEntryNumber?: string) => {
    if (!session) return;
    const role = getCurrentUserRole();
    const call = loadActiveCalls().find(c => c.id === callId);
    const authorEntry = authorEntryNumber || call?.authorEntryNumber || "";
    const deleteDecision = canDeleteAnyPost(role, authorEntry, session.entryNumber);

    if (!deleteDecision.allowed && !deleteDecision.needsApproval) {
      alert("You can only delete your own Calls.");
      return;
    }

    if (deleteDecision.needsApproval) {
      // Admin on someone else's call → request deletion
      if (confirm("Request operator to delete this call?")) {
        import("@/lib/storage").then(m =>
          m.requestSparkDeletion('call', callId, call?.title || 'Call', authorEntry, "Requested by admin")
        ).then(() => alert("Deletion request sent to operator"))
          .catch((err: any) => alert(err.message || "Failed to request deletion"));
      }
      return;
    }

    if (confirm("Delete this Call? This cannot be undone.")) {
      try {
        deleteCallById(callId);
        refreshCalls();
      } catch (err) {
        alert(err instanceof Error ? err.message : "An unexpected error occurred");
      }
    }
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Header */}
      <div className="flex items-center justify-between mb-2 px-1">
        <div>
          <h2 className="text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
            Sparks Connect
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Find people from your college for trips, meetups, events, tasks & resources
          </p>
        </div>
        <button
          type="button"
          onClick={handleCreateCall}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-sm)] bg-[#FCD34D] hover:bg-[#FDE047] text-[#991B1B] text-sm font-semibold transition-all cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          Create a Call
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 px-1 border-b border-[var(--border)]">
        {(
          [
            { id: "browse", label: "Browse Calls" },
            { id: "my-calls", label: `My Calls (${myCalls.length})` },
            {
              id: "my-requests",
              label: `My Requests (${myRequests.filter((r) => r.status === "pending").length})`,
            },
          ] as { id: TabView; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3 py-2 text-sm font-medium transition-colors border-b-2 -mb-px cursor-pointer ${
              tab === t.id
                ? "border-[var(--accent)] text-[var(--accent)]"
                : "border-transparent text-[var(--fg-muted)] hover:text-[var(--fg)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* BROWSE TAB */}
      {tab === "browse" && (
        <>
          {/* Search + location filter */}
          <div className="flex gap-2 px-1">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search calls..."
              className="flex-1 px-3 py-2.5 rounded-[var(--radius-sm)] bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-secondary)]"
            />
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowLocationFilter((v) => !v)}
                className={`h-full px-3 rounded-[var(--radius-sm)] border text-sm transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  locationFilter
                    ? "border-[var(--accent-secondary)] bg-[var(--accent-secondary)]/10 text-[var(--accent-secondary)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                }`}
                title="Filter by location"
              >
                <MapPin className="w-4 h-4" />
                {locationFilter && <span className="max-w-[100px] truncate">{locationFilter}</span>}
              </button>

              {showLocationFilter && (
                <div className="absolute right-0 top-full mt-1.5 w-72 rounded-[var(--radius-sm)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-xl overflow-hidden z-20">
                  <div className="p-2 border-b border-[var(--border)]">
                    <input
                      type="text"
                      value={locationQuery}
                      onChange={(e) => setLocationQuery(e.target.value)}
                      placeholder="Search locations..."
                      className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-secondary)]"
                      autoFocus
                    />
                  </div>
                  <div className="max-h-56 overflow-y-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setLocationFilter("");
                        setShowLocationFilter(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs text-[var(--fg-muted)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      Clear location filter
                    </button>
                    {filteredLocationResults.map((loc) => (
                      <button
                        key={loc.id}
                        type="button"
                        onClick={() => {
                          setLocationFilter(loc.name);
                          setShowLocationFilter(false);
                        }}
                        className="w-full text-left px-3 py-2 text-xs text-[var(--fg)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer flex items-center gap-2"
                      >
                        <MapPin className="w-3 h-3 text-[var(--fg-muted)]" />
                        {loc.name}
                      </button>
                    ))}
                  </div>
                  <div className="p-2 border-t border-[var(--border)]">
                    <button
                      type="button"
                      onClick={() => {
                        const custom = prompt("Enter custom location to filter by:");
                        if (custom?.trim()) {
                          setLocationFilter(custom.trim());
                          setShowLocationFilter(false);
                        }
                      }}
                      className="w-full py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--fg-secondary)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                    >
                      Filter by custom location...
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Category chips */}
          <div className="flex flex-wrap gap-1.5 px-1">
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                !selectedCategory
                  ? "bg-[var(--accent-dim)] text-[var(--accent)] border border-[var(--accent)]/30"
                  : "bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
              }`}
            >
              All
            </button>
            {CALL_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(selectedCategory === cat.id ? null : cat.id)}
                className="px-3 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer border"
                style={
                  selectedCategory === cat.id
                    ? {
                        borderColor: `${cat.color}80`,
                        backgroundColor: `${cat.color}20`,
                        color: cat.color,
                      }
                    : {
                        borderColor: "var(--border)",
                        backgroundColor: "var(--surface)",
                        color: "var(--fg-muted)",
                      }
                }
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Active location filter banner */}
          {locationFilter && (
            <div className="mx-1 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--accent-secondary)]/10 border border-[var(--accent-secondary)]/30 text-xs text-[var(--accent-secondary)]">
              <MapPin className="w-3.5 h-3.5" />
              Filtering by: {locationFilter}
              <button
                type="button"
                onClick={() => setLocationFilter("")}
                className="hover:opacity-70 cursor-pointer"
                aria-label="Clear location filter"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Calls list */}
          <div className="space-y-3 hover-dim-group">
            {filteredCalls.length === 0 ? (
              <div className="text-center py-12 text-[var(--fg-muted)]">
                <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
                <p className="text-sm">
                  No active Calls found{search || selectedCategory || locationFilter ? " matching your filters" : ""}.
                </p>
                <button
                  type="button"
                  onClick={handleCreateCall}
                  className="mt-3 text-xs text-[var(--spark-text)] hover:underline cursor-pointer"
                >
                  Create the first Call →
                </button>
              </div>
            ) : (
              filteredCalls.map((call) => (
                <CallCard
                  key={call.id}
                  call={call}
                  currentEntryNumber={session.entryNumber}
                  onClick={(c) => setSelectedCallId(c.id)}
                />
              ))
            )}
          </div>
        </>
      )}

      {/* MY CALLS TAB */}
      {tab === "my-calls" && (
        <div className="space-y-3 hover-dim-group">
          {myCalls.length === 0 ? (
            <div className="text-center py-12 text-[var(--fg-muted)]">
              <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p className="text-sm">You haven&apos;t posted any Calls yet.</p>
              <button
                type="button"
                onClick={handleCreateCall}
                className="mt-3 text-xs text-[var(--spark-text)] hover:underline cursor-pointer"
              >
                Create your first Call →
              </button>
            </div>
          ) : (
            myCalls.map((call) => (
              <MyCallCard
                key={call.id}
                call={call}
                onOpen={() => setSelectedCallId(call.id)}
                onEdit={() => handleEditCall(call.id)}
                onDelete={() => handleDeleteCall(call.id, call.authorEntryNumber)}
              />
            ))
          )}
        </div>
      )}

      {/* MY REQUESTS TAB */}
      {tab === "my-requests" && <MyRequestsView session={session} onOpenCall={(id) => setSelectedCallId(id)} />}

      {/* Detail modal */}
      {selectedCallId && (
        <CallDetail
          callId={selectedCallId}
          session={session}
          onClose={() => {
            setSelectedCallId(null);
            refreshCalls();
          }}
        />
      )}

      {/* Create/Edit modal */}
      {showCreateForm && (
        <CreateCallForm
          session={session}
          editingCallId={editingCallId || undefined}
          onClose={() => {
            setShowCreateForm(false);
            setEditingCallId(null);
            refreshCalls();
          }}
        />
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * My Call card — with edit/delete actions
 * ------------------------------------------------------------------------- */

import { deleteCall as deleteCallById } from "@/lib/connect-storage";
import { Pencil, Trash2, Timer } from "lucide-react";
import { getTimeUntilExpiry } from "@/lib/connect";

function MyCallCard({
  call,
  onOpen,
  onEdit,
  onDelete,
}: {
  call: Call;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const timeLeft = getTimeUntilExpiry(call.expiresAt);
  const expired = timeLeft.expired || call.status === "expired";
  const meta = getCategoryMeta(call.category);
  // Study-notes have capacity 0 (unlimited/participants don't need requests)
  const isFull = call.capacity > 0 && call.status === "full";

  const pendingCount = loadPendingCount(call.id);

  return (
    <article className="interactive-card card-glow rounded-[var(--radius-md)] bg-[var(--bg-elevated)] p-4">
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border shrink-0"
            style={{
              borderColor: `${meta?.color || "#F5BA42"}45`,
              backgroundColor: `${meta?.color || "#F5BA42"}18`,
              color: meta?.color || "var(--spark-text)",
            }}
          >
            {meta?.name || "Call"}
          </span>
          {expired && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--error)]/10 text-[var(--error)]">
              EXPIRED
            </span>
          )}
          {isFull && !expired && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--accent-dim)] text-[var(--accent)]">
              FULL
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onEdit}
            disabled={expired}
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
            title="Edit call"
          >
            <Pencil className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--error)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
            title="Delete call"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <button type="button" onClick={onOpen} className="w-full text-left cursor-pointer">
        <h3 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-[var(--fg)] leading-snug mb-1.5 hover:text-[var(--spark-text)] transition-colors">
          {call.title}
        </h3>
        <div className="flex items-center gap-3 text-[11px] text-[var(--fg-muted)] mb-2.5">
          <span className="inline-flex items-center gap-1">
            <Timer className="w-3 h-3" />
            {expired ? "Expired" : `${timeLeft.hours}h ${timeLeft.minutes}m left`}
          </span>
          {pendingCount > 0 && (
            <span className="text-[var(--spark-gold)] font-medium">
              {pendingCount} pending request{pendingCount === 1 ? "" : "s"}
            </span>
          )}
        </div>
        <SeatsBarInline filled={call.acceptedCount} total={call.capacity} />
      </button>
    </article>
  );
}

function loadPendingCount(callId: string): number {
  if (typeof window === "undefined") return 0;
  try {
    const raw = localStorage.getItem("sparks_connect_requests_v1");
    if (!raw) return 0;
    const all = JSON.parse(raw) as { callId: string; status: string }[];
    return all.filter((r) => r.callId === callId && r.status === "pending").length;
  } catch {
    return 0;
  }
}

/* ---------------------------------------------------------------------------
 * My Requests view
 * ------------------------------------------------------------------------- */

function MyRequestsView({ session, onOpenCall }: { session: Session; onOpenCall: (id: string) => void }) {
  const [requests, setRequests] = useState<JoinRequest[]>([]);

  useEffect(() => {
    const load = () => setRequests(loadRequestsByRequester(session.entryNumber));
    load();
    window.addEventListener("sparks:connect-requests-updated", load);
    return () => window.removeEventListener("sparks:connect-requests-updated", load);
  }, [session.entryNumber]);

  const statusStyles: Record<string, string> = {
    pending: "bg-[var(--spark-gold)]/10 text-[var(--spark-gold)]",
    accepted: "bg-[var(--success)]/10 text-[var(--success)]",
    ignored: "bg-[var(--error)]/10 text-[var(--error)]",
    cancelled: "bg-[var(--surface)] text-[var(--fg-muted)]",
  };

  return (
    <div className="space-y-3">
      {requests.length === 0 ? (
        <div className="text-center py-12 text-[var(--fg-muted)]">
          <Users className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p className="text-sm">You haven&apos;t requested to join any Calls yet.</p>
        </div>
      ) : (
        requests.map((req) => {
          const call = loadCallByIdSafe(req.callId);
          return (
            <div
              key={req.id}
              className="rounded-[var(--radius-md)] bg-[var(--bg-elevated)] border border-[var(--border)] p-4"
            >
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <button
                  type="button"
                  onClick={() => onOpenCall(req.callId)}
                  className="text-left min-w-0 cursor-pointer"
                >
                  <p className="text-sm font-semibold text-[var(--fg)] truncate hover:text-[var(--spark-text)] transition-colors">
                    {call?.title || "Call unavailable"}
                  </p>
                  <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                    {call ? `by ${call.authorName}` : ""}
                  </p>
                </button>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${statusStyles[req.status] || ""}`}
                >
                  {req.status.toUpperCase()}
                </span>
              </div>
              {req.status === "accepted" && call && (
                <p className="text-[11px] text-[var(--success)] mt-2">
                  ✓ Accepted — open the Call to message the creator.
                </p>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}

function loadCallByIdSafe(callId: string): Call | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem("sparks_connect_calls_v1");
    if (!raw) return null;
    const all = JSON.parse(raw) as Call[];
    return all.find((c) => c.id === callId) || null;
  } catch {
    return null;
  }
}