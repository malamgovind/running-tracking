"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import {
  Play,
  Square,
  ShieldAlert,
  RefreshCw,
  User as UserIcon,
  Lock,
  Volume2,
  VolumeX,
  Loader2,
} from "lucide-react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { BackgroundGeolocationPlugin } from "@capacitor-community/background-geolocation";
import { createClient } from "@/lib/supabase/client";

const BackgroundGeolocation =
  typeof window !== "undefined"
    ? registerPlugin<BackgroundGeolocationPlugin>("BackgroundGeolocation")
    : null;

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
import {
  insertRunColumnSafe,
  saveUnsyncedRun,
  syncUnsyncedRuns,
} from "@/lib/runSync";
import { computeKilometerSplits } from "@/lib/splits";
import type {
  Checkpoint25Min,
  Profile,
  RoutePoint,
  RunRecord,
  RunSplit,
} from "@/types/run";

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
  const router = useRouter();
  const supabase = createClient();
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

  const [locationStatus, setLocationStatus] =
    useState<LocationStatus>("checking");
  const [currentLocation, setCurrentLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  const [runState, setRunState] = useState<RunState>("idle");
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
  const [runMode, setRunMode] = useState<"5km" | "unlimited">("5km");
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [runToast, setRunToast] = useState<string | null>(null);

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
  const windowPointsRef = useRef<{ lat: number; lng: number; timestamp: number }[]>([]);
  const sustainedCountRef = useRef(0);
  const lastMovementTsRef = useRef(0);
  const lastFilteredCoordRef = useRef<{ lat: number; lng: number; timestamp: number } | null>(null);
  const [smoothedCurrentSpeedMPerMin, setSmoothedCurrentSpeedMPerMin] = useState(0);
  const [smoothedMaxSpeedMPerMin, setSmoothedMaxSpeedMPerMin] = useState(0);
  const smoothedMaxSpeedRef = useRef(0);
  const startedModeRef = useRef<"5km" | "unlimited">("5km");
  const autoStoppedRef = useRef(false);
  const runStateRef = useRef<RunState>("idle");
  const stopAndSaveRef = useRef<() => void>(() => {});
  const checkpoint25MinRef = useRef<Checkpoint25Min | null>(null);

  useEffect(() => {
    runStateRef.current = runState;
  }, [runState]);
  const spokenTimeMilestonesRef = useRef<Set<number>>(new Set());
  const spokenDistMilestonesRef = useRef<Set<number>>(new Set());
  const speechQueueRef = useRef<string[]>([]);
  const isSpeakingRef = useRef(false);
  const voiceEnabledRef = useRef(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscillatorRef = useRef<OscillatorNode | null>(null);
  const runToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bgWatcherIdRef = useRef<string | null>(null);
  const processPositionRef = useRef<(pos: GeolocationPosition) => void>(() => {});

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
    if (!voiceEnabled) {
      speechQueueRef.current = [];
      isSpeakingRef.current = false;
      if (Capacitor.isNativePlatform()) {
        void import("@capacitor-community/text-to-speech")
          .then(({ TextToSpeech }) => TextToSpeech.stop())
          .catch(() => {});
      } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    }
  }, [voiceEnabled]);

  const processSpeechQueue = useCallback(() => {
    if (
      !voiceEnabledRef.current ||
      isSpeakingRef.current ||
      speechQueueRef.current.length === 0
    ) {
      return;
    }

    if (Capacitor.isNativePlatform()) {
      const nextText = speechQueueRef.current.shift();
      if (!nextText) return;
      isSpeakingRef.current = true;
      void import("@capacitor-community/text-to-speech")
        .then(({ TextToSpeech }) =>
          TextToSpeech.speak({
            text: nextText,
            lang: "en-US",
            rate: 1.0,
            volume: 1.0,
          })
        )
        .catch(() => {})
        .finally(() => {
          isSpeakingRef.current = false;
          processSpeechQueue();
        });
      return;
    }

    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    const nextText = speechQueueRef.current.shift();
    if (!nextText) return;

    isSpeakingRef.current = true;
    const utterance = new SpeechSynthesisUtterance(nextText);
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    utterance.onend = () => {
      isSpeakingRef.current = false;
      processSpeechQueue();
    };
    utterance.onerror = () => {
      isSpeakingRef.current = false;
      processSpeechQueue();
    };
    window.speechSynthesis.speak(utterance);
  }, []);

  const enqueueSpeech = useCallback(
    (text: string) => {
      if (!voiceEnabledRef.current) return;
      if (startedModeRef.current !== "5km") return;
      speechQueueRef.current.push(text);
      processSpeechQueue();
    },
    [processSpeechQueue]
  );

  const checkDistanceMilestonesAndAutoStop = useCallback(
    (dist: number) => {
      if (startedModeRef.current !== "5km" || runStateRef.current !== "running") {
        return;
      }

      const sec = elapsedRef.current;
      const elapsedMin = Math.max(1, Math.round(sec / 60));
      const remMin = Math.max(0, 25 - elapsedMin);
      const isOvertime = sec > 1500;

      const distMilestones: { meters: number; text: string }[] = [
        {
          meters: 1000,
          text: isOvertime
            ? `One kilometer complete in ${elapsedMin} minutes.`
            : `One kilometer complete in ${elapsedMin} minutes. ${remMin} minutes remaining.`,
        },
        {
          meters: 2000,
          text: isOvertime
            ? `Two kilometers complete in ${elapsedMin} minutes.`
            : `Two kilometers complete in ${elapsedMin} minutes. ${remMin} minutes remaining.`,
        },
        {
          meters: 3000,
          text: isOvertime
            ? `Three kilometers complete in ${elapsedMin} minutes.`
            : `Three kilometers complete in ${elapsedMin} minutes. ${remMin} minutes remaining.`,
        },
        {
          meters: 4000,
          text: isOvertime
            ? `Four kilometers complete in ${elapsedMin} minutes.`
            : `Four kilometers complete in ${elapsedMin} minutes. ${remMin} minutes remaining.`,
        },
        {
          meters: 4500,
          text: isOvertime
            ? `500 meters remaining.`
            : `500 meters remaining. ${remMin} minutes left.`,
        },
        {
          meters: 5000,
          text: isOvertime
            ? `5 kilometers complete, ${elapsedMin} minutes`
            : `Five kilometers complete in ${elapsedMin} minutes.`,
        },
      ];

      for (const m of distMilestones) {
        if (dist >= m.meters && !spokenDistMilestonesRef.current.has(m.meters)) {
          spokenDistMilestonesRef.current.add(m.meters);
          enqueueSpeech(m.text);
        }
      }

      if (dist >= 5000 && !autoStoppedRef.current) {
        autoStoppedRef.current = true;
        stopAndSaveRef.current();
      }
    },
    [enqueueSpeech]
  );

  // Fetch user profile for top-right avatar/initials & sync on focus
  const loadProfile = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    void syncUnsyncedRuns(supabase, user.id);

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

      // Ignore noisy GPS readings where accuracy > 20m
      if (position.coords.accuracy > 20) {
        return;
      }

      const result = gpsEngineRef.current.processPosition(position);
      const rawLat = result.rawLocation.lat;
      const rawLng = result.rawLocation.lng;
      const nowTs = position.timestamp || Date.now();

      // Light coordinate low-pass filter (alpha = 0.65)
      const alpha = 0.65;
      const prevCoord = lastFilteredCoordRef.current;
      const filteredLat = prevCoord
        ? prevCoord.lat + alpha * (rawLat - prevCoord.lat)
        : rawLat;
      const filteredLng = prevCoord
        ? prevCoord.lng + alpha * (rawLng - prevCoord.lng)
        : rawLng;

      const loc = { lat: filteredLat, lng: filteredLng };
      setCurrentLocation(loc);
      try {
        sessionStorage.setItem(
          "rt_last_gps",
          JSON.stringify({ ...loc, accuracy: result.rawLocation.accuracy })
        );
      } catch {
        // Ignore sessionStorage errors
      }

      if (!prevCoord) {
        lastFilteredCoordRef.current = { lat: filteredLat, lng: filteredLng, timestamp: nowTs };
        windowPointsRef.current = [{ lat: filteredLat, lng: filteredLng, timestamp: nowTs }];
        lastMovementTsRef.current = nowTs;
        setSmoothedCurrentSpeedMPerMin(0);
      } else {
        const stepDist = haversineMeters(prevCoord.lat, prevCoord.lng, filteredLat, filteredLng);

        if (stepDist >= 2.5) {
          lastFilteredCoordRef.current = { lat: filteredLat, lng: filteredLng, timestamp: nowTs };
          lastMovementTsRef.current = nowTs;

          // 5-second sliding window of accepted points
          const cutoff = nowTs - 5000;
          const nextWindow = [
            ...windowPointsRef.current.filter((p) => p.timestamp >= cutoff),
            { lat: filteredLat, lng: filteredLng, timestamp: nowTs },
          ];
          windowPointsRef.current = nextWindow;

          const windowSpanSec =
            nextWindow.length >= 2
              ? (nextWindow[nextWindow.length - 1].timestamp - nextWindow[0].timestamp) / 1000
              : 0;

          if (windowSpanSec >= 3.0) {
            let windowDist = 0;
            for (let i = 1; i < nextWindow.length; i++) {
              windowDist += haversineMeters(
                nextWindow[i - 1].lat,
                nextWindow[i - 1].lng,
                nextWindow[i].lat,
                nextWindow[i].lng
              );
            }
            const rawMps = windowDist / windowSpanSec;
            const clampedMps = Math.min(7.5, Math.max(0, rawMps));
            const speedMPerMin = clampedMps * 60;

            setSmoothedCurrentSpeedMPerMin(speedMPerMin);
            sustainedCountRef.current += 1;

            if (sustainedCountRef.current >= 3 && speedMPerMin > smoothedMaxSpeedRef.current) {
              smoothedMaxSpeedRef.current = speedMPerMin;
              setSmoothedMaxSpeedMPerMin(speedMPerMin);
            }
          }
        } else if (nowTs - lastMovementTsRef.current >= 4000) {
          // Stationary deadzone: no valid movement in last 4s -> 0
          sustainedCountRef.current = 0;
          windowPointsRef.current = [];
          setSmoothedCurrentSpeedMPerMin(0);
        }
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

      // Distance voice milestones & 5 KM auto-stop
      checkDistanceMilestonesAndAutoStop(nextDiag.totalDistanceMeters);
    };

    processPositionRef.current = handlePosition;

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
      (position) => {
        if (Capacitor.isNativePlatform() && bgWatcherIdRef.current !== null) {
          return;
        }
        handlePosition(position);
      },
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
  }, [checkDistanceMilestonesAndAutoStop]);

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

  // Screen Wake Lock & Silent Web Audio Keep-Alive helpers
  const requestWakeLock = useCallback(async () => {
    try {
      if ("wakeLock" in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request("screen");
        setWakeLockActive(true);
        wakeLockRef.current.addEventListener("release", () => {
          wakeLockRef.current = null;
          setWakeLockActive(false);
        });
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      // Ignore release errors
    } finally {
      setWakeLockActive(false);
    }
  }, []);

  const startSilentAudioKeepAlive = useCallback(() => {
    try {
      if (typeof window === "undefined") return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 100;
        gain.gain.value = 0.0001;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        audioCtxRef.current = ctx;
        oscillatorRef.current = osc;
      }
      if (audioCtxRef.current.state === "suspended") {
        void audioCtxRef.current.resume();
      }
    } catch {
      // Ignore Web Audio initialization errors
    }
  }, []);

  const stopSilentAudioKeepAlive = useCallback(() => {
    try {
      if (oscillatorRef.current) {
        oscillatorRef.current.stop();
        oscillatorRef.current.disconnect();
        oscillatorRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close();
        audioCtxRef.current = null;
      }
    } catch {
      // Ignore cleanup errors
    }
  }, []);

  const stopNativeBackgroundWatcher = useCallback(async () => {
    if (!Capacitor.isNativePlatform() || !BackgroundGeolocation || !bgWatcherIdRef.current) return;
    const id = bgWatcherIdRef.current;
    bgWatcherIdRef.current = null;
    try {
      await BackgroundGeolocation.removeWatcher({ id });
    } catch {
      // Ignore watcher removal errors
    }
  }, []);

  // Active-run Wake Lock re-acquire + Native Background Geolocation + Back Guard
  useEffect(() => {
    if (runState !== "running") return;

    let cancelled = false;
    void requestWakeLock();
    window.history.pushState({ activeRun: true }, "");

    if (Capacitor.isNativePlatform() && BackgroundGeolocation) {
      void BackgroundGeolocation.addWatcher(
        {
          backgroundMessage: "Tracking your run distance & pace in background.",
          backgroundTitle: "Running Tracking Active",
          requestPermissions: true,
          stale: false,
          distanceFilter: 2,
        },
        (location, error) => {
          if (error || !location) return;
          processPositionRef.current({
            coords: {
              latitude: location.latitude,
              longitude: location.longitude,
              accuracy: location.accuracy,
              speed: location.speed ?? null,
              altitude: location.altitude ?? null,
              altitudeAccuracy: location.altitudeAccuracy ?? null,
              heading: location.bearing ?? null,
            },
            timestamp: location.time ?? Date.now(),
          } as GeolocationPosition);
        }
      )
        .then((id) => {
          if (cancelled) {
            void BackgroundGeolocation.removeWatcher({ id }).catch(() => {});
          } else {
            bgWatcherIdRef.current = id;
          }
        })
        .catch(() => {});
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !wakeLockRef.current) {
        void requestWakeLock();
      }
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    const onPopState = () => {
      window.history.pushState({ activeRun: true }, "");
      setRunToast("Run in progress — tap STOP & SAVE to finish");
      if (runToastTimerRef.current) clearTimeout(runToastTimerRef.current);
      runToastTimerRef.current = setTimeout(() => setRunToast(null), 3000);
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);

    return () => {
      cancelled = true;
      void stopNativeBackgroundWatcher();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
    };
  }, [runState, requestWakeLock, stopNativeBackgroundWatcher]);

  useEffect(() => {
    return () => {
      void releaseWakeLock();
      stopSilentAudioKeepAlive();
      void stopNativeBackgroundWatcher();
      if (runToastTimerRef.current) clearTimeout(runToastTimerRef.current);
    };
  }, [releaseWakeLock, stopSilentAudioKeepAlive, stopNativeBackgroundWatcher]);

  // Live Timer
  useEffect(() => {
    if (runState !== "running") return;
    const interval = setInterval(() => {
      elapsedRef.current += 1;
      const sec = elapsedRef.current;
      setElapsedSeconds(sec);
      const nextDiag = gpsEngineRef.current.getDiagnostics(sec);
      setDiagnostics(nextDiag);

      // Time voice milestones in 5 KM mode (whole minutes only, speaks before km milestone)
      if (startedModeRef.current === "5km") {
        const timeMilestones = [
          { sec: 300, min: 5 },
          { sec: 600, min: 10 },
          { sec: 900, min: 15 },
          { sec: 1200, min: 20 },
          { sec: 1320, min: 22 },
          { sec: 1380, min: 23 },
          { sec: 1440, min: 24 },
          { sec: 1500, min: 25 },
        ];
        for (const tm of timeMilestones) {
          if (sec === tm.sec && !spokenTimeMilestonesRef.current.has(tm.min)) {
            spokenTimeMilestonesRef.current.add(tm.min);
            enqueueSpeech(`${tm.min} minutes complete`);
          }
        }

        // Silently snapshot 25:00 exam checkpoint without stopping or switching mode
        if (sec === 1500 && !checkpoint25MinRef.current) {
          const pts25 = sanitizeRoutePoints(gpsEngineRef.current.getPoints());
          checkpoint25MinRef.current = {
            distance_meters: Number(nextDiag.totalDistanceMeters.toFixed(2)),
            avg_pace: formatPace(nextDiag.totalDistanceMeters, 1500),
            splits: computeKilometerSplits(pts25, nextDiag.totalDistanceMeters, 1500),
          };
        }

        // Overtime coaching every 1 minute after 25:00 (26, 27, 28...) until 5.0 km
        if (sec > 1500 && sec % 60 === 0 && nextDiag.totalDistanceMeters < 5000) {
          const overtimeMin = Math.round(sec / 60);
          if (!spokenTimeMilestonesRef.current.has(overtimeMin)) {
            spokenTimeMilestonesRef.current.add(overtimeMin);
            const kmLabel = (nextDiag.totalDistanceMeters / 1000)
              .toFixed(1)
              .replace(/\.0$/, "");
            enqueueSpeech(`${kmLabel} kilometers complete, ${overtimeMin} minutes`);
          }
        }
      }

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

      // Distance voice milestones & 5 KM auto-stop
      checkDistanceMilestonesAndAutoStop(nextDiag.totalDistanceMeters);
    }, 1000);
    return () => clearInterval(interval);
  }, [runState, checkDistanceMilestonesAndAutoStop, enqueueSpeech]);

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
    windowPointsRef.current = [];
    sustainedCountRef.current = 0;
    lastMovementTsRef.current = 0;
    lastFilteredCoordRef.current = null;
    smoothedMaxSpeedRef.current = 0;
    startedModeRef.current = runMode;
    autoStoppedRef.current = false;
    checkpoint25MinRef.current = null;
    spokenTimeMilestonesRef.current.clear();
    spokenDistMilestonesRef.current.clear();
    speechQueueRef.current = [];
    isSpeakingRef.current = false;
    setSmoothedCurrentSpeedMPerMin(0);
    setSmoothedMaxSpeedMPerMin(0);
    setElapsedSeconds(0);
    setRoutePoints([]);
    setRunState("countdown");
    setCountdownValue(5);
    startSilentAudioKeepAlive();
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
        enqueueSpeech("Start");
      }
    }, 1000);
  };

  const handleStopAndSave = () => {
    gpsEngineRef.current.setRecording(false);
    void releaseWakeLock();
    stopSilentAudioKeepAlive();
    void stopNativeBackgroundWatcher();
    setRunToast(null);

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

    const finalSplits: RunSplit[] =
      splitsRef.current.length > 0 && safeDistance < 1000
        ? splitsRef.current
        : computeKilometerSplits(safePoints, safeDistance, safeDuration);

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
      checkpoint_25min: checkpoint25MinRef.current ?? undefined,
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

        const runToSave: RunRecord = { ...localRun, user_id: user.id };
        const saved = await insertRunColumnSafe(supabase, user.id, runToSave);
        if (!saved) {
          saveUnsyncedRun(user.id, runToSave);
        }
      } catch {
        setSaveError("Failed to save run. Please check your connection.");
      }
    })();
  };

  stopAndSaveRef.current = handleStopAndSave;

  const signalBadgeColor =
    diagnostics.signalStatus === "LOCKED"
      ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/40"
      : diagnostics.signalStatus === "FAIR"
        ? "bg-amber-500/20 text-amber-300 border-amber-400/40"
        : "bg-rose-500/20 text-rose-300 border-rose-400/40";

  if (!authChecked) {
    return (
      <div className="w-full h-full flex-1 flex items-center justify-center bg-[#070b14] text-white">
        <Loader2 className="w-7 h-7 animate-spin text-[#00E5FF]" />
      </div>
    );
  }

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

        {/* Compact Mode Switcher (5 KM | Unlimited) + Voice Toggle */}
        <div className="shrink-0 relative z-30 pointer-events-auto flex items-center justify-between gap-2 px-1">
          <div className="inline-flex items-center rounded-full bg-slate-900/80 border border-white/15 p-0.5">
            <button
              type="button"
              disabled={runState !== "idle"}
              onClick={() => {
                setRunMode("5km");
                setVoiceEnabled(true);
              }}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition touch-manipulation cursor-pointer ${
                runMode === "5km"
                  ? "bg-[#00E5FF] text-slate-950 shadow"
                  : "text-slate-300 hover:text-white disabled:opacity-60"
              }`}
            >
              5 KM
            </button>
            <button
              type="button"
              disabled={runState !== "idle"}
              onClick={() => {
                setRunMode("unlimited");
                setVoiceEnabled(false);
              }}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition touch-manipulation cursor-pointer ${
                runMode === "unlimited"
                  ? "bg-emerald-400 text-slate-950 shadow"
                  : "text-slate-300 hover:text-white disabled:opacity-60"
              }`}
            >
              Unlimited
            </button>
          </div>

          <button
            type="button"
            disabled={runMode === "unlimited"}
            onClick={() => setVoiceEnabled((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold transition active:scale-95 touch-manipulation cursor-pointer disabled:opacity-50 ${
              runMode === "5km" && voiceEnabled
                ? "bg-emerald-500/20 border-emerald-400/40 text-emerald-300"
                : "bg-slate-900/80 border-white/15 text-slate-400"
            }`}
          >
            {runMode === "5km" && voiceEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                Voice ON
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5" />
                Mute
              </>
            )}
          </button>
        </div>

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
            ) : (
              <button
                type="button"
                onClick={handleStopAndSave}
                disabled={saving || runState === "countdown"}
                className="w-[78%] max-w-[270px] min-h-[44px] mx-auto flex items-center justify-center gap-2 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-bold py-3 px-5 text-sm sm:text-base shadow-[0_0_20px_rgba(220,38,38,0.45)] active:scale-95 transition-transform duration-75 disabled:opacity-50 touch-manipulation cursor-pointer select-none"
              >
                <Square className="w-4 h-4 fill-white shrink-0" />
                <span>{saving ? "SAVING..." : "STOP & SAVE"}</span>
              </button>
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
                {((smoothedCurrentSpeedMPerMin / 60) * 3.6).toFixed(2)}
                <span className="text-[10px] font-normal text-emerald-200/80 ml-1">
                  km/h
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-black/55 border border-white/10 py-1.5 px-2 flex flex-col items-center justify-center text-center">
              <div className="text-[9px] uppercase text-slate-400 truncate">
                Max Speed
              </div>
              <div className="text-sm sm:text-base font-bold text-sky-400 tabular-nums mt-0.5">
                {((smoothedMaxSpeedMPerMin / 60) * 3.6).toFixed(2)}
                <span className="text-[10px] font-normal text-sky-200/80 ml-1">
                  km/h
                </span>
              </div>
            </div>

            <div className="rounded-xl bg-black/55 border border-white/10 py-1.5 px-2 flex flex-col items-center justify-center text-center">
              <div className="text-[9px] uppercase text-slate-400 truncate">
                Avg Speed
              </div>
              <div className="text-sm sm:text-base font-bold text-violet-400 tabular-nums mt-0.5">
                {diagnostics.totalDistanceMeters < 10 || elapsedSeconds <= 0
                  ? "0.00"
                  : ((diagnostics.totalDistanceMeters / elapsedSeconds) * 3.6).toFixed(2)}
                <span className="text-[10px] font-normal text-violet-200/80 ml-1">
                  km/h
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

      {/* Non-blocking Active Run Back Guard Toast */}
      {runToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 py-2 rounded-full bg-slate-950/90 border border-amber-400/50 text-amber-300 text-xs font-bold shadow-xl whitespace-nowrap">
          {runToast}
        </div>
      )}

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
