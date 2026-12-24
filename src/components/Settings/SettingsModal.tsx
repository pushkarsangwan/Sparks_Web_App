"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { X, Settings as SettingsIcon, Shield, Crown, Users, Bell, Search, Trash2, UserCheck, UserX, ShieldCheck, ShieldAlert, ArrowLeft, ArrowRight } from "lucide-react";
import { SettingsSection } from "./SettingsSection";
import { getCurrentUserRole, getAllPublicProfiles, getAllUsersFromFirestore, setUserRole, setEntryBlocked, deleteUserAccount, getSession } from "@/lib/auth";
import { addNotification } from "@/lib/storage";
import { Session, UserRole } from "@/types/index";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

type OperatorTab = 'promote' | 'ban' | 'delete';

// Type for profile data
type UserProfileData = {
  name: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  role?: UserRole;
  banned?: boolean;
  joinedAt?: string;
};

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [activeTab, setActiveTab] = useState<OperatorTab>('promote');
  const [searchQuery, setSearchQuery] = useState("");
  const [showUsers, setShowUsers] = useState(false);
  const [firestoreUsers, setFirestoreUsers] = useState<Record<string, UserProfileData>>({});
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const refreshUsers = useCallback(() => {
    const role = session ? getCurrentUserRole() : 'user';
    if (role !== 'operator') return;

    setLoadingUsers(true);
    getAllUsersFromFirestore().then((users) => {
      setFirestoreUsers(users);
      setLoadingUsers(false);
      setRefreshKey((k) => k + 1);
    }).catch(() => {
      setLoadingUsers(false);
    });
  }, [session]);

  useEffect(() => {
    setMounted(true);
    setSession(getSession());
  }, []);

  // Fetch all users from Firestore when modal opens (for operators)
  useEffect(() => {
    if (!mounted || !open) return;

    const role = session ? getCurrentUserRole() : 'user';
    if (role !== 'operator') return;

    let cancelled = false;
    setLoadingUsers(true);

    getAllUsersFromFirestore().then((users) => {
      if (!cancelled) {
        setFirestoreUsers(users);
        setLoadingUsers(false);
      }
    }).catch(() => {
      if (!cancelled) setLoadingUsers(false);
    });

    return () => {
      cancelled = true;
    };
  }, [mounted, open, session]);

  // Get all profiles from localStorage + cache + Firestore (client-side only)
  const getAllProfiles = useCallback(() => {
    if (typeof window === 'undefined') return {};
    const cache = getProfileCache();
    const combined: Record<string, UserProfileData> = {};

    // Start with Firestore users (authoritative for role/banned)
    for (const [entry, prof] of Object.entries(firestoreUsers)) {
      combined[entry] = { ...prof };
    }

    // Merge with profile cache
    for (const [entry, prof] of Object.entries(cache)) {
      if (!combined[entry]) {
        combined[entry] = { ...prof };
      } else {
        // Cache might have better display name
        combined[entry] = {
          ...combined[entry],
          name: prof.name || combined[entry].name,
          avatarUrl: prof.avatarUrl || combined[entry].avatarUrl,
          coverUrl: prof.coverUrl || combined[entry].coverUrl,
          bio: prof.bio || combined[entry].bio,
          joinedAt: prof.joinedAt || combined[entry].joinedAt,
        };
      }
    }

    // Get stored accounts from localStorage (local wins for display data)
    const accountsRaw = localStorage.getItem('sparks_accounts');
    const accounts = accountsRaw ? (JSON.parse(accountsRaw) as Record<string, UserProfileData>) : {};
    for (const [entry, acc] of Object.entries(accounts)) {
      if (combined[entry]) {
        combined[entry] = {
          ...combined[entry],
          name: acc.name,
          avatarUrl: acc.avatarUrl || combined[entry].avatarUrl,
          coverUrl: acc.coverUrl || combined[entry].coverUrl,
          bio: acc.bio || combined[entry].bio,
          joinedAt: acc.joinedAt || combined[entry].joinedAt,
        };
      } else {
        combined[entry] = { ...acc };
      }
    }

    return combined;
  }, [firestoreUsers]);

  const allProfiles = useMemo(() => {
    const profiles = getAllProfiles();
    return Object.entries(profiles)
      .map(([entry, profile]) => ({
        entry,
        name: profile.name || entry,
        role: profile.role || 'user',
        banned: profile.banned || false,
        avatarUrl: profile.avatarUrl,
        isBootstrapOp: ['2026MEB1637', '2026ABC0001'].includes(entry),
      }));
  }, [getAllProfiles, refreshKey]); // Re-compute when firestoreUsers or refreshKey changes

  const filteredProfiles = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return allProfiles;
    return allProfiles.filter(p =>
      p.name.toLowerCase().includes(query) ||
      p.entry.toLowerCase().includes(query)
    );
  }, [allProfiles, searchQuery]);

  // Early returns after all hooks
  if (!mounted) return null;
  if (!open) return null;

  const role = session ? getCurrentUserRole() : 'user';
  const isOperator = role === 'operator';

  const handlePromoteToAdmin = async (entry: string) => {
    if (!session) return;
    try {
      const result = await setUserRole(entry, 'admin', session.entryNumber);
      if (result.ok) {
        // Send notification to the promoted user
        const targetProfile = getAllProfiles()[entry.toUpperCase()];
        if (targetProfile) {
          await addNotification({
            type: 'role-change',
            recipientEntryNumber: entry,
            actorEntryNumber: session.entryNumber,
            actorName: session.name,
            actorAvatarUrl: session.avatarUrl,
            callTitle: "You have been promoted to Admin role by an operator",
            createdAt: new Date().toISOString(),
            read: false,
          });
        }
        refreshUsers();
      }
    } catch (e) {
      console.error('Promote failed:', e);
    }
  };

  const handleDemoteToUser = async (entry: string) => {
    if (!session) return;
    try {
      await setUserRole(entry, 'user', session.entryNumber);
      refreshUsers();
    } catch (e) {
      console.error('Demote failed:', e);
    }
  };

  const handleBan = async (entry: string) => {
    if (!session) return;
    try {
      setEntryBlocked(entry, true);
      refreshUsers();
    } catch (e) {
      console.error('Ban failed:', e);
    }
  };

  const handleUnban = async (entry: string) => {
    if (!session) return;
    try {
      setEntryBlocked(entry, false);
      refreshUsers();
    } catch (e) {
      console.error('Unban failed:', e);
    }
  };

  const handleDelete = async (entry: string) => {
    if (!session) return;
    try {
      await deleteUserAccount(entry, session.entryNumber);
      refreshUsers();
    } catch (e) {
      console.error('Delete failed:', e);
    }
  };

  const tabConfig: Record<OperatorTab, { label: string; icon: React.ReactNode; description: string }> = {
    promote: {
      label: 'Promote to Admin',
      icon: <UserCheck className="w-4 h-4" />,
      description: 'Grant admin privileges to users'
    },
    ban: {
      label: 'Ban / Unban',
      icon: <ShieldAlert className="w-4 h-4" />,
      description: 'Block or restore user access'
    },
    delete: {
      label: 'Delete Account',
      icon: <Trash2 className="w-4 h-4" />,
      description: 'Permanently remove user and their data'
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] shadow-2xl animate-popIn">
        <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 border-b border-[var(--border)] bg-[var(--bg-elevated)]">
          <div className="flex items-center gap-2.5">
            <SettingsIcon className="w-5 h-5 text-[var(--spark-gold)]" />
            <h2 className="text-lg font-semibold font-[family-name:var(--font-space-grotesk)] text-[var(--fg)]">
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          <SettingsSection />

          {isOperator && (
            <>
              <div className="pt-4 border-t border-[var(--border)]" />

              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
                  User Management
                </h3>
                <button
                  type="button"
                  onClick={() => setShowUsers(!showUsers)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
                >
                  {showUsers ? 'Hide' : 'Show'} Users
                </button>
              </div>

              {showUsers && (
                <div className="space-y-4">
                  {/* Tabs */}
                  <div className="flex gap-1 bg-[var(--surface)] rounded-[var(--radius-md)] p-1">
                    {(Object.keys(tabConfig) as OperatorTab[]).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setActiveTab(tab)}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-[var(--radius-sm)] text-xs font-medium transition-all ${
                          activeTab === tab
                            ? 'bg-[var(--bg-elevated)] text-[var(--fg)] shadow-sm'
                            : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {tabConfig[tab].icon}
                        <span className="hidden sm:inline">{tabConfig[tab].label}</span>
                      </button>
                    ))}
                  </div>

                  <p className="text-xs text-[var(--fg-muted)]">
                    {tabConfig[activeTab].description}
                  </p>

                  {/* Search */}
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--fg-muted)]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by name or entry number..."
                      className="w-full pl-10 pr-4 py-2 rounded-[var(--radius-md)] bg-[var(--bg)] border border-[var(--border)] text-[var(--fg)] placeholder-[var(--fg-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent text-sm"
                    />
                  </div>

                  {/* User List */}
                  <div className="rounded-[var(--radius-lg)] bg-[var(--bg-elevated)] border border-[var(--border)] max-h-[50vh] overflow-y-auto">
                    {loadingUsers && (
                      <div className="p-6 text-center text-[var(--fg-muted)]">
                        Loading users from Firestore...
                      </div>
                    )}
                    {!loadingUsers && filteredProfiles.length === 0 ? (
                      <div className="p-6 text-center text-[var(--fg-muted)]">
                        No users found
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--border)]">
                        {filteredProfiles.map((user) => {
                          const isBootstrapOp = user.isBootstrapOp;
                          const isOp = user.role === 'operator';
                          const isAdmin = user.role === 'admin';
                          const isBanned = user.banned;

                          return (
                            <div
                              key={user.entry}
                              className="p-4 flex items-center justify-between"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-full bg-[var(--surface)] flex items-center justify-center text-sm font-semibold text-[var(--fg)]">
                                  {user.name.charAt(0).toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="font-medium text-[var(--fg)] truncate">
                                      {user.name}
                                    </span>
                                    {isOp && (
                                      <Crown className="w-4 h-4 text-[var(--spark-gold)] shrink-0" aria-label="Developer" />
                                    )}
                                    <span className="text-xs text-[var(--fg-muted)] font-mono shrink-0">
                                      {user.entry}
                                    </span>
                                    {isBootstrapOp && (
                                      <span className="px-2 py-0.5 rounded bg-[var(--spark-gold)]/10 text-[var(--spark-gold)] text-xs shrink-0">
                                        Bootstrap Operator
                                      </span>
                                    )}
                                    {isAdmin && !isOp && (
                                      <span className="px-2 py-0.5 rounded bg-[var(--spark-gold)]/10 text-[var(--spark-gold)] text-xs shrink-0">
                                        Admin
                                      </span>
                                    )}
                                    {isBanned && !isOp && (
                                      <span className="px-2 py-0.5 rounded bg-[var(--error)]/10 text-[var(--error)] text-xs shrink-0">
                                        Banned
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                {activeTab === 'promote' && (
                                  <>
                                    {/* Promote to Admin */}
                                    {!isBootstrapOp && !isOp && !isAdmin && (
                                      <button
                                        type="button"
                                        onClick={() => handlePromoteToAdmin(user.entry)}
                                        className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium bg-[var(--spark-gold)]/10 text-[var(--spark-gold)] hover:bg-[var(--spark-gold)]/20 transition-colors cursor-pointer"
                                        title="Promote to Admin"
                                      >
                                        <UserCheck className="w-3.5 h-3.5 inline mr-1" />
                                        <span className="hidden sm:inline">Promote</span>
                                      </button>
                                    )}

                                    {/* Demote to User */}
                                    {!isBootstrapOp && !isOp && isAdmin && (
                                      <button
                                        type="button"
                                        onClick={() => handleDemoteToUser(user.entry)}
                                        className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)] hover:border-[var(--border-hover)] hover:text-[var(--fg)] transition-colors cursor-pointer"
                                        title="Demote to User"
                                      >
                                        <UserX className="w-3.5 h-3.5 inline mr-1" />
                                        <span className="hidden sm:inline">Demote</span>
                                      </button>
                                    )}

                                    {isBootstrapOp && (
                                      <span className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs text-[var(--fg-muted)] bg-[var(--surface)] cursor-not-allowed">
                                        Protected
                                      </span>
                                    )}
                                  </>
                                )}

                                {activeTab === 'ban' && (
                                  <>
                                    {!isBootstrapOp && !isOp && !isBanned && (
                                      <button
                                        type="button"
                                        onClick={() => handleBan(user.entry)}
                                        className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium bg-[var(--error)]/10 text-[var(--error)] hover:bg-[var(--error)]/20 transition-colors cursor-pointer"
                                        title="Ban user - they cannot log in"
                                      >
                                        <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
                                        <span className="hidden sm:inline">Ban</span>
                                      </button>
                                    )}

                                    {!isBootstrapOp && !isOp && isBanned && (
                                      <button
                                        type="button"
                                        onClick={() => handleUnban(user.entry)}
                                        className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium bg-[var(--success)]/10 text-[var(--success)] hover:bg-[var(--success)]/20 transition-colors cursor-pointer"
                                        title="Unban user - restore access"
                                      >
                                        <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
                                        <span className="hidden sm:inline">Unban</span>
                                      </button>
                                    )}

                                    {isBootstrapOp && (
                                      <span className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs text-[var(--fg-muted)] bg-[var(--surface)] cursor-not-allowed">
                                        Protected
                                      </span>
                                    )}
                                  </>
                                )}

                                {activeTab === 'delete' && (
                                  <>
                                    {!isBootstrapOp && !isOp && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (confirm(`Delete ${user.name} (${user.entry}) permanently? This cannot be undone.`)) {
                                            handleDelete(user.entry);
                                          }
                                        }}
                                        className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium bg-[var(--error)]/10 text-[var(--error)] hover:bg-[var(--error)]/20 transition-colors cursor-pointer"
                                        title="Delete user account permanently"
                                      >
                                        <Trash2 className="w-3.5 h-3.5 inline mr-1" />
                                        <span className="hidden sm:inline">Delete</span>
                                      </button>
                                    )}

                                    {isBootstrapOp && (
                                      <span className="px-3 py-1.5 rounded-[var(--radius-sm)] text-xs text-[var(--fg-muted)] bg-[var(--surface)] cursor-not-allowed">
                                        Protected
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {filteredProfiles.length === 0 && searchQuery && (
                    <p className="text-center text-xs text-[var(--fg-muted)] py-4">
                      No users match "{searchQuery}"
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// Helper to get profile cache (mirrors auth.ts internal function)
function getProfileCache(): Record<string, { name: string; avatarUrl?: string; coverUrl?: string; bio?: string; role?: UserRole; banned?: boolean; joinedAt?: string }> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem('sparksp_profile_cache_v1');
    return raw ? (JSON.parse(raw) as Record<string, { name: string; avatarUrl?: string; coverUrl?: string; bio?: string; role?: UserRole; banned?: boolean; joinedAt?: string }>) : {};
  } catch {
    return {};
  }
}