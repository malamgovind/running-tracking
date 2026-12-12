"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  Check,
  LogOut,
  MapPin,
  Loader2,
  ChevronRight,
  Pencil,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatDistance, formatDuration } from "@/lib/gpsEngine";
import { sanitizeAvatarUrl, sanitizeName } from "@/lib/sanitize";

const RunSummaryModal = dynamic(
  () => import("@/components/RunSummaryModal"),
  { ssr: false }
);
import { syncUnsyncedRuns } from "@/lib/runSync";
import type { RunRecord } from "@/types/run";

/**
 * Compresses an uploaded image file to a clean, lightweight JPEG data URL.
 */
async function compressImageToDataUrl(file: File, maxSize = 256): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read image"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(maxSize / img.width, maxSize / img.height, 1);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas unavailable"));
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export default function ProfilePage() {
  const router = useRouter();
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string>("");
  const [fullName, setFullName] = useState<string>("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draftName, setDraftName] = useState<string>("");
  const [draftAvatarUrl, setDraftAvatarUrl] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [selectedRun, setSelectedRun] = useState<RunRecord | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let active = true;
    const checkSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return;
      if (!session) {
        router.replace("/login");
      } else {
        setAuthChecked(true);
      }
    };
    void checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session) {
        setAuthChecked(false);
        router.replace("/login");
      } else {
        setAuthChecked(true);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router, supabase]);

  useEffect(() => {
    async function loadData() {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      setUserId(user.id);
      setUserEmail(user.email || user.phone || "");

      // Auto-sync any unsynced local runs to Supabase first
      const remainingLocal = await syncUnsyncedRuns(supabase, user.id);

      let remoteRuns: RunRecord[] = [];
      try {
        const { data: runsData, error } = await supabase
          .from("runs")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false });
        if (!error && runsData) {
          remoteRuns = runsData as RunRecord[];
        } else if (error) {
          console.error("[profile] Failed to fetch runs:", error);
        }
      } catch (err) {
        console.error("[profile] Unexpected error fetching runs:", err);
      }

      const mergedMap = new Map<string, RunRecord>();
      for (const r of [...remoteRuns, ...remainingLocal]) {
        mergedMap.set(r.id, r);
      }
      const merged = Array.from(mergedMap.values()).sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      setRuns(merged);

      const metaName =
        (user.user_metadata?.full_name as string | undefined) || "";
      const rawMetaAvatar =
        (user.user_metadata?.avatar_url as string | undefined) ||
        (user.user_metadata?.picture as string | undefined) ||
        null;

      if (
        typeof user.user_metadata?.avatar_url === "string" &&
        user.user_metadata.avatar_url.startsWith("data:") &&
        user.user_metadata.avatar_url.length > 500
      ) {
        supabase.auth.updateUser({ data: { avatar_url: null } }).catch(() => {});
      }

      const metaAvatar =
        rawMetaAvatar && rawMetaAvatar.length <= 500 ? rawMetaAvatar : null;

      let cachedName = "";
      let cachedAvatar: string | null = null;
      try {
        const raw = localStorage.getItem(`ground_runner_profile_${user.id}`);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            full_name?: string | null;
            avatar_url?: string | null;
          };
          cachedName = parsed.full_name || "";
          cachedAvatar = parsed.avatar_url || null;
        }
      } catch {
        // Ignore localStorage errors
      }

      setFullName(sanitizeName(cachedName || metaName));
      setAvatarUrl(sanitizeAvatarUrl(cachedAvatar || metaAvatar));
      setLoadingRuns(false);
    }

    loadData();
  }, [supabase, router]);

  const handleStartEditing = () => {
    setDraftName(fullName);
    setDraftAvatarUrl(avatarUrl);
    setIsEditing(true);
  };

  const handleCancelEditing = () => {
    setIsEditing(false);
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setDraftAvatarUrl(compressed);
    } catch {
      // Ignore invalid image
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setSavingProfile(true);

    const nextName = sanitizeName(draftName) || null;
    const nextAvatar = sanitizeAvatarUrl(draftAvatarUrl);

    try {
      localStorage.setItem(
        `ground_runner_profile_${userId}`,
        JSON.stringify({ full_name: nextName, avatar_url: nextAvatar })
      );
    } catch {
      // Ignore localStorage quota errors
    }

    try {
      await supabase.auth.updateUser({
        data: {
          full_name: nextName,
        },
      });

      setFullName(nextName || "");
      setAvatarUrl(nextAvatar);
    } catch {
      // Keep UI responsive even if metadata sync fails
    } finally {
      setSavingProfile(false);
      setIsEditing(false);
    }
  };

  const handleDeleteRun = async (runId: string) => {
    if (!runId.startsWith("local-")) {
      try {
        await supabase.from("runs").delete().eq("id", runId);
      } catch {
        // Ignore remote delete error
      }
    }
    if (userId) {
      try {
        const key = `ground_runner_runs_${userId}`;
        const raw = localStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw) as RunRecord[];
          localStorage.setItem(
            key,
            JSON.stringify(parsed.filter((r) => r.id !== runId))
          );
        }
      } catch {
        // Ignore localStorage errors
      }
    }
    setRuns((prev) => prev.filter((r) => r.id !== runId));
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.assign("/login");
  };

  // Group runs by Date label
  const groupedRuns = useMemo(() => {
    const groups: Record<string, RunRecord[]> = {};
    for (const run of runs) {
      const dateLabel = new Date(run.created_at).toLocaleDateString(undefined, {
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric",
      });
      if (!groups[dateLabel]) groups[dateLabel] = [];
      groups[dateLabel].push(run);
    }
    return Object.entries(groups);
  }, [runs]);

  if (!authChecked) {
    return (
      <div className="w-full h-full flex-1 flex items-center justify-center bg-[#060B19] text-white">
        <Loader2 className="w-7 h-7 animate-spin text-[#00E5FF]" />
      </div>
    );
  }

  return (
    <div
      className={`relative h-full w-full overflow-x-hidden bg-[#060B19] text-white px-4 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] sm:py-8 ${
        selectedRun ? "overflow-hidden" : "overflow-y-auto"
      }`}
    >
      {/* Night-Theme Running Wallpaper Background */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="https://images.unsplash.com/photo-1552674605-db6ffd4facb5?auto=format&fit=crop&w=1280&q=70"
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="async"
        className="pointer-events-none fixed inset-0 z-0 w-full h-full object-cover"
      />
      <div className="pointer-events-none fixed inset-0 z-0 bg-[#060B19]/78 backdrop-blur-[2px]" />

      <div
        className={`relative z-10 max-w-2xl mx-auto space-y-6 ${
          selectedRun ? "hidden" : ""
        }`}
      >
        {/* Top Navigation */}
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-900/80 border border-white/15 text-xs font-medium hover:bg-white/10 transition"
          >
            <ArrowLeft className="w-4 h-4 text-[#00E5FF]" />
            Back to Map
          </Link>
          <span className="text-xs text-slate-400 truncate max-w-[180px]">
            {userEmail}
          </span>
        </div>

        {/* Profile Header Card */}
        {!isEditing ? (
          <div className="rounded-3xl bg-slate-900/70 backdrop-blur-xl border border-white/15 shadow-2xl p-5 sm:p-6">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 bg-clip-text text-transparent">
                  {fullName || "Ground Runner"}
                </h1>
                <span className="text-xs sm:text-sm font-medium text-slate-300 truncate">
                  {userEmail}
                </span>
              </div>

              <button
                type="button"
                onClick={handleStartEditing}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-2xl bg-white/10 border border-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:border-amber-400/50 hover:bg-white/15 transition"
              >
                <Pencil className="w-3.5 h-3.5 text-amber-400" />
                Edit Profile
              </button>
            </div>

            <div className="w-full aspect-square max-h-[280px] mx-auto rounded-2xl overflow-hidden border-2 border-amber-400/40 shadow-[0_12px_32px_rgba(0,0,0,0.6)] bg-white/10 flex items-center justify-center text-4xl font-black text-amber-400">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt="Profile avatar"
                  className="w-full h-full object-cover"
                />
              ) : (
                (fullName || userEmail || "GR").slice(0, 2).toUpperCase()
              )}
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSaveProfile}
            className="rounded-3xl bg-slate-900/70 backdrop-blur-xl border border-[#00E5FF]/35 shadow-2xl p-5 sm:p-6"
          >
            <div className="flex flex-col sm:flex-row items-center gap-5">
              {/* Editable Avatar */}
              <div className="relative">
                <div className="w-20 h-20 rounded-full bg-white/10 border-2 border-[#00E5FF]/50 overflow-hidden flex items-center justify-center text-xl font-bold text-[#00E5FF]">
                  {draftAvatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={draftAvatarUrl}
                      alt="Profile avatar"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    (draftName || userEmail || "GR").slice(0, 2).toUpperCase()
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Change profile photo"
                  className="absolute bottom-0 right-0 p-1.5 rounded-full bg-[#00E5FF] text-slate-950 shadow-lg hover:bg-[#33ECFF] transition"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
              </div>

              {/* Editable Full Name + Save / Cancel */}
              <div className="flex-1 w-full space-y-3">
                <div>
                  <label className="block text-[11px] uppercase tracking-wider text-slate-400 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full min-h-[48px] rounded-2xl bg-white/5 border border-white/15 px-4 py-2.5 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-[#00E5FF] transition"
                  />
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#00E5FF] text-slate-950 font-bold px-5 py-2 text-xs hover:bg-[#33ECFF] transition disabled:opacity-60"
                  >
                    {savingProfile ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    Save
                  </button>

                  <button
                    type="button"
                    onClick={handleCancelEditing}
                    disabled={savingProfile}
                    className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/10 border border-white/15 text-slate-200 font-semibold px-4 py-2 text-xs hover:bg-white/20 transition disabled:opacity-60"
                  >
                    <X className="w-3.5 h-3.5" />
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}

        {/* Date-Wise Run History */}
        <section className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-base font-bold tracking-tight">Run History</h2>
            <span className="text-xs text-slate-400">{runs.length} runs</span>
          </div>

          {loadingRuns ? (
            <div className="rounded-3xl bg-slate-900/50 border border-white/10 p-8 flex items-center justify-center text-slate-400 text-sm">
              <Loader2 className="w-5 h-5 animate-spin mr-2 text-[#00E5FF]" />
              Loading runs...
            </div>
          ) : groupedRuns.length === 0 ? (
            <div className="rounded-3xl bg-slate-900/50 border border-white/10 p-8 text-center text-slate-400 text-sm">
              <MapPin className="w-6 h-6 mx-auto mb-2 text-slate-500" />
              No runs recorded yet. Head back to the map and tap START RUN!
            </div>
          ) : (
            groupedRuns.map(([dateLabel, dayRuns]) => (
              <div key={dateLabel} className="space-y-2.5">
                <h3 className="text-xs sm:text-sm font-extrabold tracking-wider text-red-500 uppercase px-1">
                  {dateLabel}
                </h3>

                <div className="space-y-2.5">
                  {dayRuns.map((run) => {
                    const timeStr = new Date(run.created_at).toLocaleTimeString(
                      [],
                      { hour: "2-digit", minute: "2-digit" }
                    );
                    if (!authChecked) {
    return (
      <div className="w-full h-full flex-1 flex items-center justify-center bg-[#060B19] text-white">
        <Loader2 className="w-7 h-7 animate-spin text-[#00E5FF]" />
      </div>
    );
  }

  return (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => setSelectedRun(run)}
                        className="w-full text-left rounded-2xl bg-gradient-to-br from-[#0e1628]/95 via-[#0b1220]/95 to-[#121a2e]/95 border border-white/12 hover:border-amber-400/40 p-3.5 shadow-md transition-all flex items-center justify-between gap-3 touch-manipulation cursor-pointer select-none"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-white truncate">
                              Ground Run
                            </span>
                            <span className="text-sky-400 font-semibold text-xs shrink-0">
                              {timeStr}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3.5 sm:gap-5 mt-3">
                            <span className="text-cyan-300 bg-cyan-500/12 border border-cyan-500/30 rounded-xl text-sm sm:text-base font-extrabold px-3 py-1">
                              {formatDistance(run.distance_meters)}
                            </span>
                            <span className="text-emerald-400 bg-emerald-500/12 border border-emerald-500/30 rounded-xl text-sm sm:text-base font-extrabold px-3 py-1">
                              {formatDuration(run.duration_seconds)}
                            </span>
                            <span className="text-amber-300 bg-amber-500/12 border border-amber-500/30 rounded-xl text-sm sm:text-base font-extrabold px-3 py-1">
                              {run.avg_pace.replace(" min/km", "")} min/km
                            </span>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </section>

        {/* Prominent Logout Button */}
        <div className="pt-4 pb-8">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-400 font-bold py-3.5 px-4 text-sm hover:bg-rose-500/25 active:scale-[0.99] transition"
          >
            <LogOut className="w-4 h-4" />
            LOGOUT
          </button>
        </div>
      </div>

      {/* Post-Run Summary & Split Pace Modal */}
      {selectedRun && (
        <RunSummaryModal
          run={selectedRun}
          onClose={() => setSelectedRun(null)}
        />
      )}
    </div>
  );
}
