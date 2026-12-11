"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  Play,
  Pause,
  Square,
  ShieldAlert,
  RefreshCw,
  User as UserIcon,
  Lock,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const RunMap = dynamic(() => import("@/components/RunMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-slate-900/80 animate-pulse flex items-center justify-center text-xs text-white/50">
      Loading HD Satellite Map...
    </div>
  ),
});

const RunSummaryModal = dynamic(
  () => import("@/components/RunSummaryModal"),
  { ssr: false }
);
import {
  ZeroDriftGpsEngine,
  formatDistance,
  formatDuration,
  formatPace,
  type GpsDiagnostics,
} from "@/lib/gpsEngine";
import {
  sanitizeAvatarUrl,
  sanitizeName,
  sanitizeRoutePoints,
} from "@/lib/sanitize";
import type { Profile, RoutePoint, RunRecord, RunSplit } from "@/types/run";

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatSplitPace(durationSec: number, distanceKm: number): {
  paceFormatted: string;
  paceSecPerKm: number;
} {
  if (distanceKm <= 0 || durationSec <= 0) {
    return { paceFormatted: "--:--", paceSecPerKm: 0 };
  }
  const paceSecPerKm = Math.round(durationSec / distanceKm);
  const mins = Math.floor(paceSecPerKm / 60);
  const secs = paceSecPerKm % 60;
  return {
    paceFormatted: `${mins}:${secs.toString().padStart(2, "0")}`,
    paceSecPerKm,
  };
}

type RunState = "idle" | "countdown" | "running" | "paused";
type LocationStatus = "checking" | "active" | "denied" | "unavailable";

export default function DashboardPage() {
  const supabase = createClient();

  const [locationStatus, setLocationStatus] =
    useState<LocationStatus>("checking");
  const [currentLocation, setCurrentLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  const [runState, setRunState] = useState<RunState>("idle");
  const [stopConfirmPending, setStopConfirmPending] = useState(false);
  const [countdownValue, setCountdownValue] = useState<number | "GO!">(5);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [routePoints, setRoutePoints] = useState<RoutePoint[]>([]);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [gpsWarning, setGpsWarning] = useState<string | null>(null);
  const [previewRun, setPreviewRun] = useState<RunRecord | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [userInitials, setUserInitials] = useState("GR");
  const [todayFormatted, setTodayFormatted] = useState("");
  const [showMap, setShowMap] = useState(false);

  useEffect(() => {
    setTodayFormatted(
      new Date().toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    );

    try {
      const cachedGps = sessionStorage.getItem("rt_last_gps");
      if (cachedGps) {
        const parsed = JSON.parse(cachedGps) as { lat: number; lng: number };
        if (Number.isFinite(parsed.lat) && Number.isFinite(parsed.lng)) {
          setCurrentLocation({ lat: parsed.lat, lng: parsed.lng });
          setLocationStatus("active");
        }
      }
    } catch {
      // Ignore sessionStorage errors
    }

    const activate = () => setShowMap(true);
    const timer = setTimeout(activate, 2500);

    window.addEventListener("pointerdown", activate, { once: true, passive: true });
    window.addEventListener("touchstart", activate, { once: true, passive: true });
    window.addEventListener("keydown", activate, { once: true });

    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", activate);
      window.removeEventListener("touchstart", activate);
      window.removeEventListener("keydown", activate);
    };
  }, []);

  const [diagnostics, setDiagnostics] = useState<GpsDiagnostics>({
    accuracyMeters: null,
    signalStatus: "SEARCHING",
    acceptedPoints: 0,
    rejectedDriftPoints: 0,
    rejectedAccuracyPoints: 0,
    rejectedSpikePoints: 0,
    currentSpeedKmh: 0,
    maxSpeedKmh: 0,
    avgSpeedKmh: 0,
    totalDistanceMeters: 0,
  });

  const gpsEngineRef = useRef<ZeroDriftGpsEngine>(new ZeroDriftGpsEngine());
  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const elapsedRef = useRef(0);
  const splitsRef = useRef<RunSplit[]>([]);
  const lastSplitMetersRef = useRef(0);
  const lastSplitTimeRef = useRef(0);
  const speedSamplesRef = useRef<number[]>([]);
  const consecutiveMovingSamplesRef = useRef(0);
  const lastFilteredCoordRef = useRef<{ lat: number; lng: number; timestamp: number } | null>(null);
  const [smoothedCurrentSpeedMPerMin, setSmoothedCurrentSpeedMPerMin] = useState(0);
  const [smoothedMaxSpeedMPerMin, setSmoothedMaxSpeedMPerMin] = useState(0);
  const smoothedMaxSpeedRef = useRef(0);

  // Fetch user profile for top-right avatar/initials & sync on focus
  const loadProfile = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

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

    const emailInitial = user.email ? user.email.slice(0, 2).toUpperCase() : "GR";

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

    const resolvedName = sanitizeName(cachedName || metaName);
    const resolvedAvatar = sanitizeAvatarUrl(cachedAvatar || metaAvatar);

    setProfile({
      id: user.id,
      full_name: resolvedName || null,
      avatar_url: resolvedAvatar,
    });

    if (resolvedName) {
      const parts = resolvedName.trim().split(/\s+/);
      const initials = parts
        .slice(0, 2)
        .map((p: string) => p[0]?.toUpperCase() || "")
        .join("");
      setUserInitials(initials || emailInitial);
    } else {
      setUserInitials(emailInitial);
    }
  }, [supabase]);

  useEffect(() => {
    loadProfile();

    const handleFocus = () => {
      loadProfile();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        loadProfile();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [loadProfile]);

  // Start watching GPS position
  const startGpsWatch = useCallback(() => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setLocationStatus("unavailable");
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }

    const handlePosition = (position: GeolocationPosition) => {
      setLocationStatus("active");

      // Ignore noisy GPS readings where accuracy > 25m
      if (position.coords.accuracy > 25) {
        return;
      }

      const result = gpsEngineRef.current.processPosition(position);
      const loc = {
        lat: result.rawLocation.lat,
        lng: result.rawLocation.lng,
      };
      setCurrentLocation(loc);
      try {
        sessionStorage.setItem(
          "rt_last_gps",
          JSON.stringify({ ...loc, accuracy: result.rawLocation.accuracy })
        );
      } catch {
        // Ignore sessionStorage errors
      }

      const nowTs = position.timestamp || Date.now();
      const prevCoord = lastFilteredCoordRef.current;
      let instantSpeedMPerMin = 0;

      if (prevCoord) {
        const dtSec = Math.max(0.5, (nowTs - prevCoord.timestamp) / 1000);
        const stepDist = haversineMeters(prevCoord.lat, prevCoord.lng, loc.lat, loc.lng);
        const speedMps = stepDist / dtSec;

        if (stepDist >= 3.0 && speedMps >= 0.4 && speedMps <= 9.5) {
          instantSpeedMPerMin = speedMps * 60;
          consecutiveMovingSamplesRef.current += 1;
          lastFilteredCoordRef.current = { lat: loc.lat, lng: loc.lng, timestamp: nowTs };
        } else {
          consecutiveMovingSamplesRef.current = 0;
          if (stepDist >= 3.0) {
            lastFilteredCoordRef.current = { lat: loc.lat, lng: loc.lng, timestamp: nowTs };
          }
        }
      } else {
        lastFilteredCoordRef.current = { lat: loc.lat, lng: loc.lng, timestamp: nowTs };
      }

      speedSamplesRef.current = [...speedSamplesRef.current.slice(-2), instantSpeedMPerMin];
      const rollingAvg =
        speedSamplesRef.current.reduce((sum, v) => sum + v, 0) /
        speedSamplesRef.current.length;
      setSmoothedCurrentSpeedMPerMin(rollingAvg);

      if (consecutiveMovingSamplesRef.current >= 2 && rollingAvg > smoothedMaxSpeedRef.current) {
        smoothedMaxSpeedRef.current = rollingAvg;
        setSmoothedMaxSpeedMPerMin(rollingAvg);
      }

      if (result.accepted && result.point) {
        setRoutePoints(gpsEngineRef.current.getPoints());
      }

      const nextDiag = gpsEngineRef.current.getDiagnostics(elapsedRef.current);
      setDiagnostics(nextDiag);

      // Record completed 1 km splits while running
      const completedKmCount = Math.floor(nextDiag.totalDistanceMeters / 1000);
      while (splitsRef.current.length < completedKmCount) {
        const kmIndex = splitsRef.current.length;
        const segmentDuration = Math.max(1, elapsedRef.current - lastSplitTimeRef.current);
        const { paceFormatted, paceSecPerKm } = formatSplitPace(segmentDuration, 1);
        splitsRef.current.push({
          segmentLabel: `${kmIndex}.0-${kmIndex + 1}.0 km`,
          distanceKm: 1,
          durationSec: segmentDuration,
          paceFormatted,
          paceSecPerKm,
        });
        lastSplitMetersRef.current = (kmIndex + 1) * 1000;
        lastSplitTimeRef.current = elapsedRef.current;
      }
    };

    navigator.geolocation.getCurrentPosition(
      handlePosition,
      () => {
        // Ignore initial getCurrentPosition error; watchPosition handles status
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 10000,
      }
    );

    watchIdRef.current = navigator.geolocation.watchPosition(
      handlePosition,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setLocationStatus("denied");
        } else {
          setLocationStatus("unavailable");
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      }
    );
  }, []);

  // Smart Location Permission Check
  const checkLocationPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      setLocationStatus("unavailable");
      return;
    }

    try {
      if ("permissions" in navigator) {
        const status = await navigator.permissions.query({
          name: "geolocation",
        });
        if (status.state === "denied") {
          setLocationStatus("denied");
          return;
        }
      }
    } catch {
      // Some browsers (e.g. Safari) may not support permissions.query for geolocation
    }

    startGpsWatch();
  }, [startGpsWatch]);

  useEffect(() => {
    checkLocationPermission();
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, [checkLocationPermission]);

  // Screen Wake Lock helpers
  const requestWakeLock = async () => {
    try {
      if ("wakeLock" in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
        setWakeLockActive(true);
        wakeLockRef.current.addEventListener("release", () => {
          setWakeLockActive(false);
        });
      }
    } catch {
      setWakeLockActive(false);
    }
  };

  const releaseWakeLock = async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } finally {
      setWakeLockActive(false);
    }
  };

  // Live Timer
  useEffect(() => {
    if (runState !== "running") return;
    const interval = setInterval(() => {
      elapsedRef.current += 1;
      setElapsedSeconds(elapsedRef.current);
      const nextDiag = gpsEngineRef.current.getDiagnostics(elapsedRef.current);
      setDiagnostics(nextDiag);

      // Record completed 1 km splits while running
      const completedKmCount = Math.floor(nextDiag.totalDistanceMeters / 1000);
      while (splitsRef.current.length < completedKmCount) {
        const kmIndex = splitsRef.current.length;
        const segmentDuration = Math.max(1, elapsedRef.current - lastSplitTimeRef.current);
        const { paceFormatted, paceSecPerKm } = formatSplitPace(segmentDuration, 1);
        splitsRef.current.push({
          segmentLabel: `${kmIndex}.0-${kmIndex + 1}.0 km`,
          distanceKm: 1,
          durationSec: segmentDuration,
          paceFormatted,
          paceSecPerKm,
        });
        lastSplitMetersRef.current = (kmIndex + 1) * 1000;
        lastSplitTimeRef.current = elapsedRef.current;
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [runState]);

  const isGpsReady = Boolean(
    currentLocation &&
      typeof currentLocation.lat === "number" &&
      typeof currentLocation.lng === "number" &&
      locationStatus === "active"
  );

  // 5-Second Countdown Start
  const handleStartRun = async () => {
    if (!isGpsReady) {
      setGpsWarning("Turn on your phone's GPS Location to start running.");
      checkLocationPermission();
      return;
    }
    setGpsWarning(null);
    setShowMap(true);
    setSaveError(null);
    gpsEngineRef.current.reset();
    elapsedRef.current = 0;
    splitsRef.current = [];
    lastSplitMetersRef.current = 0;
    lastSplitTimeRef.current = 0;
    speedSamplesRef.current = [];
    consecutiveMovingSamplesRef.current = 0;
    lastFilteredCoordRef.current = null;
    smoothedMaxSpeedRef.current = 0;
    setSmoothedCurrentSpeedMPerMin(0);
    setSmoothedMaxSpeedMPerMin(0);
    setElapsedSeconds(0);
    setRoutePoints([]);
    setRunState("countdown");
    setCountdownValue(5);
    await requestWakeLock();

    let count = 5;
    const timer = setInterval(() => {
      count -= 1;
      if (count > 0) {
        setCountdownValue(count);
      } else if (count === 0) {
        setCountdownValue("GO!");
      } else {
        clearInterval(timer);
        gpsEngineRef.current.setRecording(true);
        setRunState("running");
      }
    }, 1000);
  };

  const handlePauseResume = () => {
    if (runState === "running") {
      gpsEngineRef.current.setRecording(false);
      setRunState("paused");
    } else if (runState === "paused") {
      setStopConfirmPending(false);
      gpsEngineRef.current.setRecording(true);
      setRunState("running");
    }
  };

  const handleStopAndSave = () => {
    gpsEngineRef.current.setRecording(false);
    void releaseWakeLock();

    const finalPoints = gpsEngineRef.current.getPoints();
    const finalDiag = gpsEngineRef.current.getDiagnostics(elapsedRef.current);
    const gpsStats = gpsEngineRef.current.getGpsStats();
    const duration = elapsedRef.current;
    const avgPace = formatPace(finalDiag.totalDistanceMeters, duration);

    const now = new Date();
    const title = `Ground Run • ${now.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    })}`;

    const safePoints = sanitizeRoutePoints(finalPoints);
    const safeDistance = Math.max(0, Math.min(finalDiag.totalDistanceMeters, 500000));
    const safeDuration = Math.max(0, Math.min(Math.floor(duration), 86400 * 7));
    const smoothedMaxKmh = (smoothedMaxSpeedRef.current / 60) * 3.6;
    const safeMaxSpeed = Math.max(0, Math.min(smoothedMaxKmh, 50));

    const finalSplits: RunSplit[] = [...splitsRef.current];
    const remainingMeters = safeDistance - lastSplitMetersRef.current;
    if (remainingMeters > 10) {
      const startKm = (lastSplitMetersRef.current / 1000).toFixed(1);
      const endKm = (safeDistance / 1000).toFixed(2);
      const remKm = remainingMeters / 1000;
      const remDuration = Math.max(1, safeDuration - lastSplitTimeRef.current);
      const { paceFormatted, paceSecPerKm } = formatSplitPace(remDuration, remKm);
      finalSplits.push({
        segmentLabel: `${startKm}-${endKm} km`,
        distanceKm: Number(remKm.toFixed(2)),
        durationSec: remDuration,
        paceFormatted,
        paceSecPerKm,
      });
    }

    const localRun: RunRecord = {
      id: `local-${Date.now()}`,
      user_id: "pending",
      title,
      distance_meters: Number(safeDistance.toFixed(2)),
      duration_seconds: safeDuration,
      avg_pace: avgPace,
      max_speed_kmh: Number(safeMaxSpeed.toFixed(2)),
      route_coordinates: safePoints,
      route_points: safePoints,
      splits: finalSplits,
      gps_stats: gpsStats,
      created_at: now.toISOString(),
    };

    // Instant 0ms UI response: open summary modal and reset run state immediately
    setSaveError(null);
    setPreviewRun(localRun);
    setRunState("idle");

    // Persist to Supabase asynchronously in the background
    void (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          setSaveError("You must be signed in to save runs.");
          return;
        }

        const basePayload = {
          user_id: user.id,
          title,
          distance_meters: localRun.distance_meters,
          duration_seconds: duration,
          avg_pace: avgPace,
          max_speed_kmh: localRun.max_speed_kmh,
          route_coordinates: finalPoints,
          gps_stats: gpsStats,
        };

        let saved = false;
        try {
          const { error } = await supabase
            .from("runs")
            .insert({
              ...basePayload,
              route_points: finalPoints,
              splits: finalSplits,
            });

          if (!error) {
            saved = true;
          } else {
            const { error: fallbackError } = await supabase
              .from("runs")
              .insert(basePayload);
            if (!fallbackError) {
              saved = true;
            }
          }
        } catch {
          // Fallback to localStorage below
        }

        if (!saved) {
          try {
            const key = `ground_runner_runs_${user.id}`;
            const existingRaw = localStorage.getItem(key);
            const existing = existingRaw ? (JSON.parse(existingRaw) as RunRecord[]) : [];
            localStorage.setItem(
              key,
              JSON.stringify([{ ...localRun, user_id: user.id }, ...existing])
            );
          } catch {
            // Ignore localStorage quota errors
          }
        }
      } catch {
        setSaveError("Failed to save run. Please check your connection.");
      }
    })();
  };

  const signalBadgeColor =
    diagnostics.signalStatus === "LOCKED"
      ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/40"
      : diagnostics.signalStatus === "FAIR"
        ? "bg-amber-500/20 text-amber-300 border-amber-400/40"
        : "bg-rose-500/20 text-rose-300 border-rose-400/40";

  return (
    <div className="relative w-full h-full flex-1 min-h-0 overflow-hidden flex flex-col text-white select-none">
      {/* Night-Theme Running Wallpaper Background */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="https://images.unsplash.com/photo-1552674605-db6ffd4facb5?auto=format&fit=crop&w=1280&q=70"
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="async"
        className="pointer-events-none absolute inset-0 z-0 w-full h-full object-cover"
      />
      <div className="pointer-events-none absolute inset-0 z-0 bg-black/65" />

      <main className="relative z-10 w-full h-full flex-1 min-h-0 flex flex-col justify-between overflow-hidden px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[calc(0.5rem+env(safe-area-inset-bottom))] gap-2">
        {/* 1) Compact Dark Black Glass Navbar */}
        <header className="shrink-0 relative z-30 pointer-events-auto">
          <div className="flex items-center justify-between gap-2 rounded-2xl bg-black/85 backdrop-blur-xl border border-white/15 shadow-lg px-3 py-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-full overflow-hidden border border-cyan-400/60 shadow-[0_0_14px_rgba(34,211,238,0.45)] bg-black shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/mg-logo-sm.webp"
                  alt="MG Logo"
                  width={36}
                  height={36}
                  className="w-full h-full object-cover scale-110"
                />
              </div>
              <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-red-500 drop-shadow-[0_0_8px_rgba(239,68,68,0.35)] truncate">
                Running Tracking
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {runState === "running" && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-[10px] font-semibold text-rose-300"
                  title="Live recording active"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                  REC
                </span>
              )}

              {/* Profile Pill Button */}
              <Link
                href="/profile"
                className="min-h-[44px] flex items-center gap-2 pl-2.5 pr-1 py-0.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 transition touch-manipulation cursor-pointer select-none"
                aria-label="Profile & Run History"
              >
                <span className="text-xs sm:text-sm font-semibold text-amber-300 max-w-[100px] sm:max-w-[150px] truncate">
                  {profile?.full_name || "Runner"}
                </span>
                <span className="w-7 h-7 rounded-full bg-white/10 border border-white/20 flex items-center justify-center overflow-hidden shrink-0">
                  {profile?.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={profile.avatar_url}
                      alt="Profile"
                      className="w-full h-full object-cover"
                    />
                  ) : userInitials ? (
                    <span className="text-[10px] font-bold text-[#00E5FF]">
                      {userInitials}
                    </span>
                  ) : (
                    <UserIcon className="w-3.5 h-3.5 text-slate-300" />
                  )}
                </span>
              </Link>
            </div>
          </div>
        </header>

        {/* Smart Location Permission Banner (hidden when active) */}
        {(locationStatus === "denied" ||
          locationStatus === "unavailable" ||
          gpsWarning) && (
          <div className="shrink-0 relative z-30 pointer-events-auto rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-rose-500/40 shadow-xl px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
              <p className="text-[11px] text-slate-200 truncate">
                {gpsWarning || "Enable high-accuracy GPS to track runs."}
              </p>
            </div>
            <button
              type="button"
              onClick={checkLocationPermission}
              className="shrink-0 min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00E5FF] text-slate-950 font-semibold text-[11px] hover:bg-[#33ECFF] transition touch-manipulation cursor-pointer select-none"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}

        {/* 2) Flexible HD Satellite Map Box */}
        <div
          className="relative flex-1 min-h-0 w-full rounded-2xl overflow-hidden border border-white/20 shadow-2xl bg-slate-900"
          style={{ transform: "translateZ(0)" }}
        >
          {showMap ? (
            <RunMap
              routePoints={routePoints}
              currentLocation={currentLocation}
              showStopPin={false}
              fitBoundsToRoute={false}
              className="w-full h-full"
            />
          ) : (
            <div
              onClick={() => setShowMap(true)}
              className="relative w-full h-full bg-[#060B19] flex items-center justify-center cursor-pointer"
            >
              <div className="px-4 py-2 rounded-full bg-white/10 border border-white/15 text-xs font-medium text-white/75">
                Tap to activate map
              </div>
              <div className="absolute bottom-3 left-3 z-10 min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-950/75 border border-white/20 text-white/90 text-xs font-medium shadow-lg select-none pointer-events-none">
                <span>HD Satellite</span>
              </div>
            </div>
          )}
        </div>

        {/* 3) Compact Primary Run Action Bar */}
        <div className="shrink-0 relative z-30 pointer-events-auto space-y-1.5">
          {saveError && (
            <p className="text-[11px] text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-1.5">
              {saveError}
            </p>
          )}

          <div className="w-full">
            {runState === "idle" ? (
              <button
                type="button"
                onClick={handleStartRun}
                className={`w-[78%] max-w-[270px] min-h-[44px] mx-auto flex items-center justify-center gap-2 rounded-2xl font-bold py-3 px-5 text-sm sm:text-base active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer select-none ${
                  isGpsReady
                    ? "bg-emerald-500 hover:bg-emerald-400 text-slate-950 shadow-[0_0_24px_rgba(16,185,129,0.45)]"
                    : "bg-slate-800/90 border border-amber-400/50 text-amber-300 opacity-75"
                }`}
              >
                <Play
                  className={`w-4 h-4 ${
                    isGpsReady ? "fill-slate-950" : "fill-amber-300"
                  }`}
                />
                {isGpsReady
                  ? "START RUN"
                  : locationStatus === "checking"
                    ? "WAITING FOR GPS..."
                    : "ENABLE GPS TO START"}
              </button>
            ) : runState === "running" || runState === "countdown" ? (
              <button
                type="button"
                onClick={handlePauseResume}
                disabled={saving || runState === "countdown"}
                className="w-[72%] max-w-[250px] min-h-[44px] mx-auto flex items-center justify-center gap-2 rounded-2xl bg-blue-950/90 border border-amber-400/50 text-amber-300 font-bold py-3 px-4 text-xs sm:text-sm hover:bg-blue-900/90 active:scale-95 transition-transform duration-75 disabled:opacity-50 touch-manipulation cursor-pointer select-none"
              >
                <Pause className="w-4 h-4 fill-amber-300 shrink-0" />
                <span className="truncate">STOP</span>
              </button>
            ) : (
              <div className="w-[88%] max-w-[340px] mx-auto grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handlePauseResume}
                  disabled={saving}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 px-4 text-sm shadow-[0_0_20px_rgba(16,185,129,0.4)] active:scale-95 transition-transform duration-75 disabled:opacity-50 touch-manipulation cursor-pointer select-none"
                >
                  <Play className="w-4 h-4 fill-slate-950" />
                  RESUME
                </button>

                <button
                  type="button"
                  onClick={handleStopAndSave}
                  disabled={saving}
                  className="min-h-[44px] flex items-center justify-center gap-2 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-bold py-3 px-4 text-sm shadow-[0_0_20px_rgba(220,38,38,0.45)] active:scale-95 transition-transform duration-75 disabled:opacity-50 touch-manipulation cursor-pointer select-none"
                >
                  <Square className="w-4 h-4 fill-white" />
                  {saving ? "SAVING..." : "FINISH"}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 4) Compact Telemetry Details Card */}
        <section className="shrink-0 relative z-30 pointer-events-auto rounded-2xl bg-black/75 backdrop-blur-2xl border border-white/15 shadow-[0_8px_32px_rgba(0,0,0,0.75)] p-2.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-white/75 px-0.5">
            <span>{todayFormatted}</span>
            <span
              className={`uppercase tracking-wider font-semibold ${
                runState === "running"
                  ? "text-red-400"
                  : runState === "paused"
                    ? "text-amber-400"
                    : "text-emerald-400"
              }`}
            >
              {runState === "idle"
                ? "READY TO RUN"
                : runState === "running"
                  ? "TRACKING LIVE"
                  : runState === "paused"
                    ? "PAUSED"
                    : "STARTING..."}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div className="rounded-xl bg-black/55 border border-white/10 py-2 px-2.5 flex flex-col items-center justify-center text-center">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Duration
              </div>
              <div className="text-2xl sm:text-3xl font-black tracking-tight text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.4)] tabular-nums mt-0.5">
                {formatDuration(elapsedSeconds)}
              </div>
            </div>

            <div className="rounded-xl bg-black/55 border border-white/10 py-2 px-2.5 flex flex-col items-center justify-center text-center">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">
                Distance
              </div>
              <div className="text-2xl sm:text-3xl font-black tracking-tight text-red-500 drop-shadow-[0_0_12px_rgba(239,68,68,0.4)] tabular-nums mt-0.5">
                {formatDistance(diagnostics.totalDistanceMeters)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div className="rounded-xl bg-black/55 border border-white/10 py-1.5 px-2 flex flex-col items-center justify-center text-center">
              <div className="text-[9px] uppercase text-slate-400 truncate">
                Current Speed
              </div>
              <div className="text-sm sm:text-base font-bold text-emerald-400 tabular-nums mt-0.5">
                {smoothedCurrentSpeedMPerMin.toFixed(1)}
                <span className="text-[10px] font-normal text-emerald-200/80 ml-1">
                  m/min
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-black/55 border border-white/10 py-1.5 px-2 flex flex-col items-center justify-center text-center">
              <div className="text-[9px] uppercase text-slate-400 truncate">
                Max Speed
              </div>
              <div className="text-sm sm:text-base font-bold text-sky-400 tabular-nums mt-0.5">
                {smoothedMaxSpeedMPerMin.toFixed(1)}
                <span className="text-[10px] font-normal text-sky-200/80 ml-1">
                  m/min
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-black/55 border border-white/10 py-1.5 px-2 flex flex-col items-center justify-center text-center">
              <div className="text-[9px] uppercase text-slate-400 truncate">
                Avg Speed
              </div>
              <div className="text-sm sm:text-base font-bold text-violet-400 tabular-nums mt-0.5">
                {diagnostics.totalDistanceMeters < 10
                  ? "0.0"
                  : ((diagnostics.avgSpeedKmh / 3.6) * 60).toFixed(1)}
                <span className="text-[10px] font-normal text-violet-200/80 ml-1">
                  m/min
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-black/55 border border-white/10 py-1.5 px-2 flex flex-col items-center justify-center text-center">
              <div className="text-[9px] uppercase text-slate-400 truncate">
                Avg Pace
              </div>
              <div className="text-sm sm:text-base font-bold text-amber-400 tabular-nums mt-0.5">
                {formatPace(diagnostics.totalDistanceMeters, elapsedSeconds)}
                <span className="text-[10px] font-normal text-amber-200/80 ml-1">
                  min/km
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 5-Second Countdown Full-Screen Glass Overlay */}
      {runState === "countdown" && (
        <div className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-slate-950/75 backdrop-blur-2xl">
          <p className="text-xs uppercase tracking-[0.25em] text-[#00E5FF] mb-3">
            Locking GPS &amp; Wake Lock
          </p>
          <div className="text-8xl sm:text-9xl font-black tracking-tighter text-white drop-shadow-[0_0_40px_rgba(0,229,255,0.6)] animate-pulse">
            {countdownValue}
          </div>
          <div className="mt-6 flex items-center gap-2 text-xs text-slate-300">
            <Lock className="w-3.5 h-3.5 text-[#00E5FF]" />
            <span>Screen will stay awake during your run</span>
          </div>
        </div>
      )}

      {/* Immediate Post-Run Route Preview Modal */}
      {previewRun && (
        <RunSummaryModal
          run={previewRun}
          onClose={() => setPreviewRun(null)}
        />
      )}
    </div>
  );
}
