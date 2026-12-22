"use client";

import { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { CATEGORIES } from "@/lib/constants";
import { Spark, Session, UserRole } from "@/types/index";
import {
  getSession,
  clearSession,
  getPublicProfile,
  fetchRemoteProfile,
  updateUserProfile,
  uploadProfileImage,
  deleteProfileImage,
  PublicProfile,
  subscribeUserRealtime,
  updateSession,
  getCurrentUserRole,
  isOperatorAuthor,
  canDeleteAnyPost,
} from "@/lib/auth";
import { loadSparks, loadSavedSparkIds, deleteSpark, requestSparkDeletion } from "@/lib/storage";
import { Avatar } from "@/components/UI/Avatar";
import { Button } from "@/components/UI/Button";
import { Textarea } from "@/components/UI/Textarea";
import { Input } from "@/components/UI/Input";
import {
  LogOut,
  Trash2,
  Sparkles,
  Camera,
  X,
  MessageSquare,
  Bookmark,
  Heart,
  MessageCircle,
  Pencil,
  CalendarDays,
} from "lucide-react";

interface ProfileUser {
  entryNumber: string;
  name: string;
  avatarUrl?: string;
  coverUrl?: string;
  bio?: string;
  joinedAt?: string;
  role?: UserRole;
}

export default function ProfilePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [session, setSession] = useState<Session | null>(null);
  const [viewUser, setViewUser] = useState<ProfileUser | null>(null);
  const [isOwnProfile, setIsOwnProfile] = useState(true);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState<string | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [userSparks, setUserSparks] = useState<Spark[]>([]);

  // Edit-profile form state
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editAvatar, setEditAvatar] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);
  const [banner, setBanner] = useState("");
  // Cover (profile background) editing state
  const editCoverInputRef = useRef<HTMLInputElement | null>(null);
  const [editCover, setEditCover] = useState<string | null>(null);
  const [processingCover, setProcessingCover] = useState(false);

  const entryParam = searchParams?.get("entry");
  const nameParam = searchParams?.get("name");

  const loadProfile = useCallback(() => {
    const s = getSession();
    if (!s) {
      router.replace("/");
      return;
    }
    setSession(s);

    const normalized = entryParam ? decodeURIComponent(entryParam).toUpperCase() : null;
    if (normalized && normalized !== s.entryNumber.toUpperCase()) {
      const other = getPublicProfile(normalized);
      setViewUser({
        entryNumber: normalized,
        // Show the saved display name; fall back to the entry number only
        // while we have nothing better (never the logged-in user's name).
        name: other?.name || (nameParam ? decodeURIComponent(nameParam) : normalized),
        avatarUrl: other?.avatarUrl,
        coverUrl: other?.coverUrl,
        bio: other?.bio,
        joinedAt: other?.joinedAt,
        role: other?.role,
      });
      setIsOwnProfile(false);
    } else {
      const self = getPublicProfile(s.entryNumber);
      setViewUser({
        entryNumber: s.entryNumber,
        name: s.name,
        avatarUrl: s.avatarUrl,
        coverUrl: self?.coverUrl || s.coverUrl,
        bio: self?.bio || s.bio,
        joinedAt: self?.joinedAt || s.joinedAt,
        role: self?.role || s.role,
      });
      setIsOwnProfile(true);
    }
  }, [router, entryParam, nameParam]);

  useEffect(() => {
    loadProfile();
    const sync = () => loadProfile();
    const syncSparks = () => setBanner("updated"); // Trigger re-render of userSparks
    window.addEventListener("sparks:user-updated", sync);
    window.addEventListener("storage", sync);
    window.addEventListener("sparks:posts-updated", syncSparks);
    return () => {
      window.removeEventListener("sparks:user-updated", sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("sparks:posts-updated", syncSparks);
    };
  }, [loadProfile]);

  // Subscribe to real-time user profile updates for cross-device sync
  // This ensures profile pic/name changes sync across all devices
  useEffect(() => {
    if (!session) return;

    const unsub = subscribeUserRealtime(session.entryNumber, (updatedProfile) => {
      // Only update viewUser if we're viewing our own profile
      if (isOwnProfile) {
        setViewUser(updatedProfile);
      }
      // Always update session for the current user
      updateSession({
        name: updatedProfile.name,
        avatarUrl: updatedProfile.avatarUrl,
        coverUrl: updatedProfile.coverUrl,
        bio: updatedProfile.bio,
      });
    });

    return () => unsub();
  }, [session?.entryNumber, isOwnProfile]);

  // Subscribe to other user's profile changes when viewing their profile
  const otherEntryParam = entryParam ? decodeURIComponent(entryParam).toUpperCase() : null;
  useEffect(() => {
    if (!otherEntryParam || isOwnProfile) return;

    const localProfile = getPublicProfile(otherEntryParam);
    if (!localProfile) return;

    const unsub = subscribeUserRealtime(otherEntryParam, (updatedProfile) => {
      setViewUser((prev) => {
        if (!prev) return prev;
        return {
          entryNumber: prev.entryNumber,
          name: updatedProfile.name,
          avatarUrl: updatedProfile.avatarUrl,
          coverUrl: updatedProfile.coverUrl,
          bio: updatedProfile.bio,
          role: updatedProfile.role,
        };
      });
    });

    return () => unsub();
  }, [otherEntryParam, isOwnProfile]);

  // If the viewed account isn't registered in this browser (its display name
  // only lives in Firestore), hydrate the profile asynchronously. The entry
  // number remains as the placeholder label until the real name resolves.
  useEffect(() => {
    if (isOwnProfile || !entryParam) return;
    const normalized = decodeURIComponent(entryParam).toUpperCase();
    const local = getPublicProfile(normalized);
    if (local) return;
    let cancelled = false;
    fetchRemoteProfile(normalized).then((remote) => {
      if (!remote) return;
      setViewUser((prev) =>
        prev && prev.entryNumber.toUpperCase() === normalized
          ? {
              entryNumber: prev.entryNumber,
              name: remote.name || prev.name,
              avatarUrl: remote.avatarUrl ?? prev.avatarUrl,
              coverUrl: remote.coverUrl ?? prev.coverUrl,
              bio: remote.bio ?? prev.bio,
              joinedAt: remote.joinedAt ?? prev.joinedAt,
              role: remote.role,
            }
          : prev
      );
    });
    return () => {
      cancelled = true;
    };
  }, [entryParam, isOwnProfile, viewUser?.name]);

  // Update userSparks state when viewUser changes or when posts are updated
  useEffect(() => {
    if (!viewUser) return;
    const updates = loadSparks()
      .filter((s) => s.authorEntryNumber.toUpperCase() === viewUser.entryNumber.toUpperCase())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    setUserSparks(updates);
  }, [viewUser, banner]);

  const savedSparks = useMemo(() => {
    if (!isOwnProfile) return [];
    const ids = loadSavedSparkIds();
    return loadSparks().filter((s) => ids.includes(s.id));
  }, [isOwnProfile, banner]);

  const totalLikes = useMemo(
    () => userSparks.reduce((acc, s) => acc + s.likes.length, 0),
    [userSparks]
  );

  const handleSignOut = () => {
    clearSession();
    router.replace("/");
  };

  const handleDeleteSpark = useCallback((sparkId: string) => {
    deleteSpark(sparkId);
    setBanner("updated");
    setShowDeleteConfirm(null);
  }, []);

  /* ------------------------------ Edit profile ---------------------------- */

  const openEditModal = () => {
    if (!viewUser) return;
    setEditName(viewUser.name);
    setEditBio(viewUser.bio || "");
    setEditAvatar(viewUser.avatarUrl || null);
    setEditCover(viewUser.coverUrl || null);
    setShowEditModal(true);
  };

  // Shared pipeline: FileReader → Image → canvas downscale → JPEG data URL.
  // Mirrors the avatar flow; covers downscale to a wider max so banners keep
  // their aspect while staying small enough for localStorage.
  const processImageFile = (
    file: File,
    maxEdge: number,
    onDone: (dataUrl: string) => void,
    onError: (message: string) => void
  ) => {
    if (!file.type.startsWith("image/")) {
      onError("Please choose an image file (PNG, JPG or WebP).");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      onError("That image is too large. Please pick one under 8 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => onError("Could not read that file. Please try again.");
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        onError("Could not read that file. Please try again.");
        return;
      }
      const img = new Image();
      img.onerror = () => onError("That file doesn't look like a valid image.");
      img.onload = () => {
        const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          onError("Your browser couldn't process that image.");
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        onDone(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleEditAvatarPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    processImageFile(file, 256, setEditAvatar, (message) => {
      // Same surface the cover path uses; keeps behaviour consistent.
      console.warn(message);
      alert(message);
    });
    e.target.value = "";
  };

  const handleEditCoverPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProcessingCover(true);
    processImageFile(file, 1200, (dataUrl) => {
      setEditCover(dataUrl);
      setProcessingCover(false);
    }, (message) => {
      console.warn(message);
      alert(message);
      setProcessingCover(false);
    });
    e.target.value = "";
  };

  const handleSaveProfile = async () => {
    if (!session || !viewUser) return;
    setSavingProfile(true);
    try {
      // Upload images if they are new base64 data URLs
      const updates: { name: string; bio: string; avatarUrl?: string; coverUrl?: string } = {
        name: editName.trim() || viewUser.name,
        bio: editBio.trim(),
      };

      // Only include avatarUrl if we have a new image to upload
      if (editAvatar && editAvatar !== (viewUser.avatarUrl || null)) {
        if (editAvatar.startsWith('data:')) {
          // Upload the image to Firebase Storage
          const uploadedUrl = await uploadProfileImage(editAvatar, session.entryNumber, 'avatar');
          if (uploadedUrl !== editAvatar) {
            // Delete old image if exists
            if (viewUser.avatarUrl && viewUser.avatarUrl !== (session.avatarUrl || '')) {
              await deleteProfileImage(viewUser.avatarUrl);
            }
            updates.avatarUrl = uploadedUrl;
          } else {
            updates.avatarUrl = editAvatar;
          }
        } else {
          updates.avatarUrl = editAvatar;
        }
      }

      // Only include coverUrl if we have a new image to upload
      if (editCover && editCover !== (viewUser.coverUrl || null)) {
        if (editCover.startsWith('data:')) {
          // Upload the image to Firebase Storage
          const uploadedUrl = await uploadProfileImage(editCover, session.entryNumber, 'cover');
          if (uploadedUrl !== editCover) {
            // Delete old image if exists
            if (viewUser.coverUrl && viewUser.coverUrl !== (session.coverUrl || '')) {
              await deleteProfileImage(viewUser.coverUrl);
            }
            updates.coverUrl = uploadedUrl;
          } else {
            updates.coverUrl = editCover;
          }
        } else {
          updates.coverUrl = editCover;
        }
      }

      updateUserProfile(session.entryNumber, updates);
      setBanner("updated");
      setShowEditModal(false);
    } catch (err) {
      // Most commonly a localStorage quota failure on very large images.
      console.error("Failed to save profile", err);
      alert("Couldn't save your profile — your browser storage may be full. Try a smaller image.");
    } finally {
      setSavingProfile(false);
    }
  };

  /* ------------------------------------------------------------------------ */

  if (!session || !viewUser) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-[var(--fg-muted)]">Loading...</p>
      </div>
    );
  }

  const user = viewUser;
  const joinYear = user.joinedAt ? new Date(user.joinedAt).getFullYear() : null;

  return (
    <div className="space-y-6 pb-24">
      {/* ------------------------------ Hero card ------------------------------ */}
      <div className="card-glow rounded-[var(--radius-lg)] overflow-hidden">
        {/* Cover strip — custom image when set, gradient as fallback */}
        <div className="relative h-28 sm:h-32 w-full">
          {user.coverUrl ? (
            <img
              src={user.coverUrl}
              alt=""
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(120deg, color-mix(in srgb, var(--spark-gold) 55%, transparent) 0%, color-mix(in srgb, var(--accent) 45%, transparent) 55%, color-mix(in srgb, var(--accent-secondary) 40%, transparent) 100%)",
              }}
            />
          )}
          {isOwnProfile && (
            <>
              <button
                type="button"
                onClick={() => editCoverInputRef.current?.click()}
                disabled={processingCover}
                title="Upload profile background"
                aria-label="Upload profile background"
                className="absolute top-2.5 right-2.5 z-10 p-2 rounded-full bg-[var(--bg-elevated)]/90 text-[var(--fg-secondary)] hover:text-[var(--fg)] hover:bg-[var(--bg-elevated)] shadow-sm border border-[var(--border)] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Camera className="w-4 h-4" />
              </button>
              {user.coverUrl && (
                <button
                  type="button"
                  onClick={() => {
                    if (!session) return;
                    try {
                      updateUserProfile(session.entryNumber, { coverUrl: "" });
                    } catch (err) {
                      console.error("Failed to remove cover", err);
                    }
                  }}
                  title="Remove profile background"
                  aria-label="Remove profile background"
                  className="absolute top-2.5 right-11 z-10 p-2 rounded-full bg-[var(--bg-elevated)]/90 text-[var(--fg-secondary)] hover:text-[var(--error)] hover:bg-[var(--bg-elevated)] shadow-sm border border-[var(--border)] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <input
                ref={editCoverInputRef}
                type="file"
                accept="image/*"
                onChange={handleEditCoverPick}
                className="hidden"
              />
            </>
          )}
          {/* Soft bottom edge so the avatar ring overlaps cleanly */}
          <div className="absolute inset-x-0 bottom-0 h-6 bg-gradient-to-b from-transparent to-[var(--bg-elevated)]/25" />
        </div>

        <div className="px-5 pb-5">
          <div className="flex items-end justify-between -mt-9 z-10 px-1">
            <div className="relative">
              <div className="rounded-full ring-4 ring-[var(--bg-elevated)] z-20">
                <Avatar name={user.name} src={user.avatarUrl} size="xl" />
              </div>
            </div>

            {/* Actions - smaller buttons, better aligned for mobile */}
            {isOwnProfile ? (
              <div className="flex flex-col items-end gap-1.5 z-10">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={openEditModal}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--fg-muted)] hover:text-[var(--fg)] bg-[var(--surface)] px-2 py-1 rounded-[var(--radius-md)] transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Edit Profile</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => router.push("/studio")}
                    className="inline-flex items-center gap-1 text-xs font-medium text-white bg-[var(--spark-gold)] px-2 py-1 rounded-[var(--radius-md)] hover:bg-[var(--primary-glow)] transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Studio</span>
                  </button>
                </div>
              </div>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (!session) return;
                  router.push("/chat");
                }}
              >
                <MessageSquare className="w-3.5 h-3.5 mr-1" />
                <span>Message</span>
              </Button>
            )}
          </div>

          {/* Identity */}
          <div className="mt-3">
            <h2 className="text-xl font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)] flex items-center gap-2">
              {user.name}
              {isOperatorAuthor(user.entryNumber) && (
                <span className="text-[var(--spark-gold)] text-lg" aria-label="Developer">👑</span>
              )}
            </h2>
            <p className="text-sm text-[var(--fg-muted)] font-mono">{user.entryNumber}</p>

            {user.bio ? (
              <p className="mt-2.5 text-sm text-[var(--fg-secondary)] leading-relaxed whitespace-pre-wrap">
                {user.bio}
              </p>
            ) : isOwnProfile ? (
              <button
                type="button"
                onClick={openEditModal}
                className="mt-2 text-xs text-[var(--spark-text)] hover:underline cursor-pointer"
              >
                + Add a bio so people know what you&apos;re about
              </button>
            ) : null}

            {/* Stat chips */}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)]">
                <Sparkles className="w-3 h-3 text-[var(--spark-text)]" />
                {userSparks.length} Spark{userSparks.length !== 1 ? "s" : ""}
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)]">
                <Heart className="w-3 h-3 text-[var(--accent)]" />
                {totalLikes} like{totalLikes !== 1 ? "s" : ""} received
              </span>
              {joinYear && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-secondary)]">
                  <CalendarDays className="w-3 h-3 text-[var(--accent-secondary)]" />
                  Joined {joinYear}
                </span>
              )}
            </div>
          </div>

          {/* Sign out - own profile only, tucked away */}
          {isOwnProfile && (
            <div className="mt-4 pt-3 border-t border-[var(--border)]/60 flex justify-end">
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--fg-muted)] hover:text-[var(--error)] transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ------------------------------ Sparks gallery ------------------------- */}
      <div>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-[var(--fg)]">
            {isOwnProfile ? "Your Sparks" : `${user.name}'s Sparks`}
          </h3>
          {userSparks.length > 0 && (
            <span className="text-xs text-[var(--fg-muted)] bg-[var(--surface)] px-2.5 py-1 rounded-full">
              {userSparks.length} total
            </span>
          )}
        </div>

        {userSparks.length === 0 ? (
          <div className="text-center py-10 text-[var(--fg-muted)] card-glow rounded-[var(--radius-md)]">
            <Sparkles className="w-7 h-7 mx-auto mb-2 text-[var(--spark-text)] opacity-70" />
            <p>
              {isOwnProfile
                ? "You haven't posted any Sparks yet."
                : `${user.name} hasn't posted any Sparks yet.`}
            </p>
            {isOwnProfile && (
              <button
                onClick={() => router.push("/studio")}
                className="mt-2 text-xs text-[var(--spark-text)] hover:underline cursor-pointer"
              >
                Create your first Spark →
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {userSparks.map((spark: Spark) => (
              <div
                key={spark.id}
                onClick={() => router.push(`/sparks/${spark.id}`)}
                className="card-glow interactive-card relative group p-4 rounded-[var(--radius-md)] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0"
                        style={{
                          borderColor: `${CATEGORIES.find((c) => c.name === spark.category)?.color || "#F5BA42"}45`,
                          backgroundColor: `${CATEGORIES.find((c) => c.name === spark.category)?.color || "#F5BA42"}18`,
                          color:
                            CATEGORIES.find((c) => c.name === spark.category)?.color ||
                            "var(--spark-text)",
                        }}
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                        {spark.category}
                      </span>
                      <span className="text-[11px] text-[var(--fg-muted)] font-mono">
                        {new Date(spark.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <h4 className="font-[family-name:var(--font-space-grotesk)] text-base font-semibold text-[var(--fg)] truncate mb-1">
                      {spark.title}
                    </h4>
                    <p className="text-sm text-[var(--fg-secondary)] line-clamp-2">{spark.body}</p>
                    {spark.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {spark.tags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-full text-[10px] bg-[var(--surface)] text-[var(--fg-muted)]"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Delete / request-deletion — role aware */}
                  {(() => {
                    if (!session) return null;
                    const role = getCurrentUserRole();
                    const deleteDecision = canDeleteAnyPost(role, spark.authorEntryNumber, session.entryNumber);
                    if (!deleteDecision.allowed && !deleteDecision.needsApproval) return null;
                    if (deleteDecision.needsApproval) {
                      // Admin on someone else's post → "Request deletion"
                      return (
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            try {
                              await requestSparkDeletion('spark', spark.id, spark.title, spark.authorEntryNumber, "Requested by admin");
                              alert("Deletion request sent to operator");
                            } catch (err: any) {
                              alert(err.message || "Failed to request deletion");
                            }
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1.5 rounded text-[var(--fg-muted)] hover:text-[var(--error)] hover:bg-[var(--surface)] transition-all cursor-pointer shrink-0"
                          aria-label={`Request deletion of ${spark.title}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      );
                    }
                    // Owner or operator → Delete
                    return (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setShowDeleteConfirm(spark.id);
                        }}
                        className="opacity-0 group-hover:opacity-100 p-1.5 rounded text-[var(--fg-muted)] hover:text-[var(--error)] hover:bg-[var(--surface)] transition-all cursor-pointer shrink-0"
                        aria-label={`Delete ${spark.title}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    );
                  })()}
                </div>

                {/* Stats row */}
                <div className="flex items-center gap-4 mt-3 pt-3 border-t border-[var(--border)]/50 text-[11px] text-[var(--fg-muted)]">
                  <span className="flex items-center gap-1">
                    <Heart className="w-3 h-3" />
                    {spark.likes.length}
                  </span>
                  <span className="flex items-center gap-1">
                    <MessageCircle className="w-3 h-3" />
                    {spark.commentsCount}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* --------------------------- Saved sparks (own) ------------------------ */}
      {isOwnProfile && savedSparks.length > 0 && (
        <div className="border-t border-[var(--border)] pt-4">
          <h3 className="text-lg font-semibold text-[var(--fg)] mb-1 flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-[var(--spark-gold)]" />
            Saved Sparks
          </h3>
          <p className="text-xs text-[var(--fg-muted)] mb-3">Private to you</p>
          <div className="space-y-3">
            {savedSparks.map((spark) => (
              <div
                key={spark.id}
                onClick={() => router.push(`/sparks/${spark.id}`)}
                className="card-glow interactive-card cursor-pointer p-3 rounded-[var(--radius-md)]"
              >
                <h4 className="text-sm font-medium text-[var(--fg)]">{spark.title}</h4>
                <p className="text-xs text-[var(--fg-muted)] line-clamp-2 mt-1">{spark.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* --------------------------- Delete confirmation ------------------------ */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 animate-fadeIn">
          <div
            className="bg-[var(--bg-elevated)] border border-[var(--error)]/40 rounded-[var(--radius-lg)] p-5 w-full max-w-sm animate-popIn"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-lg font-semibold text-[var(--fg)] mb-2">Delete Spark?</h4>
            <p className="text-sm text-[var(--fg-secondary)] mb-4">
              This action cannot be undone. The Spark will be permanently removed from your
              profile.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(null)}
                className="px-4 py-2 text-sm rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSpark(showDeleteConfirm)}
                className="px-4 py-2 text-sm rounded bg-[var(--error)] text-white hover:bg-red-600 transition-colors cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------ Edit modal ------------------------------ */}
      {showEditModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn p-4"
          onClick={() => setShowEditModal(false)}
        >
          <div
            className="bg-[var(--bg-elevated)] border border-[var(--border)] rounded-[var(--radius-lg)] p-5 w-full max-w-md animate-popIn max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-lg font-semibold text-[var(--fg)] font-[family-name:var(--font-space-grotesk)]">
                Edit Profile
              </h4>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                aria-label="Close edit profile"
                className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Avatar upload lives here now */}
            <div className="flex items-center gap-4 mb-5">
              <div className="relative">
                <Avatar name={editName || user.name} src={editAvatar || undefined} size="xl" />
                <button
                  type="button"
                  onClick={() => editFileInputRef.current?.click()}
                  title="Upload profile picture"
                  aria-label="Upload profile picture"
                  className="absolute -bottom-1.5 -right-1.5 p-2 rounded-full bg-[var(--spark-gold)] text-white hover:bg-[var(--primary-glow)] transition-colors cursor-pointer shadow-md"
                >
                  <Camera className="w-4 h-4" />
                </button>
                <input
                  ref={editFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleEditAvatarPick}
                  className="hidden"
                />
              </div>
              <div className="text-xs text-[var(--fg-muted)] leading-relaxed">
                <p className="font-medium text-[var(--fg-secondary)]">Profile picture</p>
                <p className="mt-0.5">Click the camera icon to upload a new photo.</p>
                {editAvatar !== (viewUser.avatarUrl || null) && (
                  <button
                    type="button"
                    onClick={() => setEditAvatar(viewUser.avatarUrl || null)}
                    className="mt-1.5 text-[var(--spark-text)] hover:underline cursor-pointer"
                  >
                    Reset picture
                  </button>
                )}
              </div>
            </div>

            {/* Cover upload section */}
            <div className="flex items-center gap-4 mb-5">
              <div className="relative">
                <div
                  className="rounded-[var(--radius-md)] overflow-hidden"
                  style={{
                    width: "160px",
                    height: "64px",
                    background: editCover
                      ? `url(${editCover}) center/cover`
                      : "linear-gradient(120deg, color-mix(in srgb, var(--spark-gold) 55%, transparent) 0%, color-mix(in srgb, var(--accent) 45%, transparent) 55%, color-mix(in srgb, var(--accent-secondary) 40%, transparent) 100%)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => editCoverInputRef.current?.click()}
                  disabled={processingCover}
                  title="Upload profile background"
                  aria-label="Upload profile background"
                  className="absolute -bottom-1.5 -right-1.5 p-2 rounded-full bg-[var(--spark-gold)] text-white hover:bg-[var(--primary-glow)] transition-colors cursor-pointer shadow-md disabled:opacity-60"
                >
                  <Camera className="w-4 h-4" />
                </button>
                {editCover && (
                  <button
                    type="button"
                    onClick={() => setEditCover(null)}
                    title="Remove background"
                    aria-label="Remove background"
                    className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 p-2 rounded-full bg-[var(--error)] text-white hover:bg-red-600 transition-colors cursor-pointer shadow-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <input
                  ref={editCoverInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleEditCoverPick}
                  className="hidden"
                />
              </div>
              <div className="text-xs text-[var(--fg-muted)] leading-relaxed">
                <p className="font-medium text-[var(--fg-secondary)]">Profile background</p>
                <p className="mt-0.5">Click the camera icon to upload a banner image.</p>
                {editCover !== (viewUser?.coverUrl || null) && (
                  <button
                    type="button"
                    onClick={() => setEditCover(viewUser?.coverUrl || null)}
                    className="mt-1.5 text-[var(--spark-text)] hover:underline cursor-pointer"
                  >
                    Reset background
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-4">
              <Input
                label="Display name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="Your name"
                maxLength={40}
              />
              <div>
                <label className="block text-sm font-medium text-[var(--fg-secondary)] mb-1.5">
                  Bio
                </label>
                <Textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  placeholder="Tell people what you're working on, what you're into, or what kind of collaborators you're looking for..."
                  rows={4}
                  maxLength={280}
                />
                <p className="text-[11px] text-[var(--fg-muted)] mt-1 text-right">
                  {editBio.length}/280
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="px-4 py-2 text-sm rounded bg-[var(--surface)] border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveProfile}
                disabled={savingProfile}
                className="px-4 py-2 text-sm rounded bg-[var(--spark-gold)] text-white hover:bg-[var(--primary-glow)] transition-colors cursor-pointer disabled:opacity-50"
              >
                {savingProfile ? "Saving..." : "Save changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
