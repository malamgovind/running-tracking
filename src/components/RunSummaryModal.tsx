"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  X,
  Share2,
  Check,
  Clock,
  Gauge,
  Zap,
  TrendingUp,
  Play,
  Pause,
  ArrowLeft,
  Rewind,
  FastForward,
  Loader2,
} from "lucide-react";
import { formatDistance, formatDuration } from "@/lib/gpsEngine";
import { computeKilometerSplits } from "@/lib/splits";
import type { RunRecord, RunSplit } from "@/types/run";

const RunMap = dynamic(() => import("@/components/RunMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-slate-900/80 animate-pulse flex items-center justify-center text-xs text-white/50">
      Loading Route Map...
    </div>
  ),
});

interface RunSummaryModalProps {
  run: RunRecord;
  onClose: () => void;
}

function getPaceBarColor(
  paceSecPerKm: number,
  fastestSec: number,
  slowestSec: number
): string {
  if (paceSecPerKm <= 0) return "bg-slate-600";
  if (slowestSec <= fastestSec) return "bg-emerald-400";
  const ratio = (paceSecPerKm - fastestSec) / (slowestSec - fastestSec);
  if (ratio <= 0.33) return "bg-emerald-400";
  if (ratio <= 0.66) return "bg-yellow-400";
  if (ratio <= 0.85) return "bg-amber-500";
  return "bg-rose-500";
}

export default function RunSummaryModal({ run, onClose }: RunSummaryModalProps) {
  const [copied, setCopied] = useState(false);
  const [replayOpen, setReplayOpen] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [replayIndex, setReplayIndex] = useState(0);
  const [showControls, setShowControls] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const mapWrapperRef = useRef<HTMLDivElement | null>(null);

  const routePoints = useMemo(
    () =>
      run.route_coordinates?.length
        ? run.route_coordinates
        : run.route_points || [],
    [run.route_coordinates, run.route_points]
  );

  useEffect(() => {
    if (!replayOpen || !isPlaying || routePoints.length <= 1) return;

    const totalPoints = routePoints.length;
    const durationMs = 7000;
    const startIndex = replayIndex >= totalPoints ? 1 : Math.max(1, replayIndex);
    const startFraction = startIndex / totalPoints;
    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, startFraction + (elapsed / durationMs) * (1 - startFraction));
      const nextIdx = Math.max(1, Math.min(totalPoints, Math.round(progress * totalPoints)));
      setReplayIndex(nextIdx);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setIsPlaying(false);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayOpen, isPlaying, routePoints.length]);



  const openReplay = () => {
    setReplayIndex(routePoints.length > 1 ? 1 : routePoints.length);
    setIsPlaying(true);
    setShowControls(false);
    setReplayOpen(true);
  };

  const stepReplay = (deltaPercent: number) => {
    if (routePoints.length <= 1) return;
    const step = Math.max(1, Math.round(routePoints.length * deltaPercent));
    setReplayIndex((prev) =>
      Math.max(1, Math.min(routePoints.length, prev + step))
    );
    setShowControls(true);
  };

  const handleSeek = (percent: number) => {
    if (routePoints.length <= 1) return;
    const nextIdx = Math.max(
      1,
      Math.min(routePoints.length, Math.round((percent / 100) * routePoints.length))
    );
    setReplayIndex(nextIdx);
    setShowControls(true);
  };

  const togglePlayPause = () => {
    if (replayIndex >= routePoints.length) {
      setReplayIndex(1);
      setIsPlaying(true);
    } else {
      setIsPlaying((p) => !p);
    }
  };

  const animatedPoints = useMemo(() => {
    if (!replayOpen) return routePoints;
    if (routePoints.length <= 1) return routePoints;
    return routePoints.slice(0, Math.max(1, replayIndex));
  }, [replayOpen, routePoints, replayIndex]);

  const {
    dateRangeLabel,
    avgSpeedKmh,
    maxSpeedKmh,
    calories,
    splits,
    fastestSec,
    slowestSec,
  } = useMemo(() => {
    const endDate = new Date(run.created_at);
    const startDate = new Date(endDate.getTime() - run.duration_seconds * 1000);
    const dateStr = endDate.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const fmtTime = (d: Date) =>
      d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

    const distKm = run.distance_meters / 1000;
    const avgKmh =
      run.distance_meters < 10 || run.duration_seconds <= 0
        ? 0
        : (run.distance_meters / run.duration_seconds) * 3.6;
    const maxKmh = Math.max(0, run.max_speed_kmh || 0);
    const estCalories = Math.round(distKm * 65);

    const hasLegacyLabels = run.splits?.some((s) => s.segmentLabel.includes(".0"));
    const resolvedSplits: RunSplit[] =
      run.splits &&
      run.splits.length > 0 &&
      !hasLegacyLabels &&
      !(run.distance_meters >= 1000 && run.splits.length === 1)
        ? run.splits
        : computeKilometerSplits(
            routePoints,
            run.distance_meters,
            run.duration_seconds
          );

    const validPaces = resolvedSplits
      .map((s) => s.paceSecPerKm)
      .filter((p) => p > 0);
    const fastest = validPaces.length > 0 ? Math.min(...validPaces) : 0;
    const slowest = validPaces.length > 0 ? Math.max(...validPaces) : 0;

    return {
      dateRangeLabel: `${dateStr} • ${fmtTime(startDate)} - ${fmtTime(endDate)}`,
      avgSpeedKmh: avgKmh.toFixed(2),
      maxSpeedKmh: maxKmh.toFixed(2),
      calories: estCalories,
      splits: resolvedSplits,
      fastestSec: fastest,
      slowestSec: slowest,
    };
  }, [run, routePoints]);

  const handleShare = async () => {
    if (sharingImage) return;
    setSharingImage(true);

    const summaryText = [
      `🏃 MG Running Tracking — Run Summary`,
      `📅 ${dateRangeLabel}`,
      `📏 Distance: ${formatDistance(run.distance_meters)}`,
      `⏱️ Moving Time: ${formatDuration(run.duration_seconds)}`,
      `⚡ Avg Pace: ${run.avg_pace}`,
      `🚀 Avg Speed: ${avgSpeedKmh} km/h | Max Speed: ${maxSpeedKmh} km/h`,
      `🔥 Calories: ${calories} kcal`,
    ].join("\n");

    try {
      const width = 1080;
      const height = 1350;

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        throw new Error("Canvas context unavailable");
      }

      // Solid dark background (JPEG has no alpha channel)
      ctx.fillStyle = "#070b14";
      ctx.fillRect(0, 0, width, height);

      // 1. Header & Branding
      ctx.fillStyle = "#10b981";
      ctx.font = "800 24px sans-serif";
      ctx.fillText("MG RUNNING TRACKING", 56, 60);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 22px sans-serif";
      ctx.fillText(dateRangeLabel, 56, 94);

      // 2. Hero Distance (Red) & Time (Green)
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 18px sans-serif";
      ctx.fillText("DISTANCE", 56, 146);
      ctx.fillText("TIME", 560, 146);

      ctx.fillStyle = "#ef4444";
      ctx.font = "900 62px sans-serif";
      ctx.fillText(formatDistance(run.distance_meters), 56, 212);

      ctx.fillStyle = "#34d399";
      ctx.font = "900 62px sans-serif";
      ctx.fillText(formatDuration(run.duration_seconds), 560, 212);

      // 3. Satellite Route Map Snapshot
      const mapX = 56;
      const mapY = 246;
      const mapW = width - 112;
      const mapH = 340;

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(mapX, mapY, mapW, mapH, 28);
      ctx.clip();

      const mapCanvas = mapWrapperRef.current?.querySelector(
        "canvas.mapboxgl-canvas"
      ) as HTMLCanvasElement | null;

      if (mapCanvas && mapCanvas.width > 0 && mapCanvas.height > 0) {
        ctx.drawImage(mapCanvas, mapX, mapY, mapW, mapH);
      } else {
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(mapX, mapY, mapW, mapH);
        const pts = routePoints;
        if (pts.length >= 2) {
          const lats = pts.map((p) => p.lat);
          const lngs = pts.map((p) => p.lng);
          const minLat = Math.min(...lats);
          const maxLat = Math.max(...lats);
          const minLng = Math.min(...lngs);
          const maxLng = Math.max(...lngs);
          const latSpan = Math.max(maxLat - minLat, 0.0005);
          const lngSpan = Math.max(maxLng - minLng, 0.0005);
          const proj = (lat: number, lng: number) => ({
            x: mapX + 60 + ((lng - minLng) / lngSpan) * (mapW - 120),
            y: mapY + 60 + (1 - (lat - minLat) / latSpan) * (mapH - 120),
          });
          ctx.strokeStyle = "#00E5FF";
          ctx.lineWidth = 8;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          const p0 = proj(pts[0].lat, pts[0].lng);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < pts.length; i++) {
            const pi = proj(pts[i].lat, pts[i].lng);
            ctx.lineTo(pi.x, pi.y);
          }
          ctx.stroke();
        }
      }
      ctx.restore();

      ctx.strokeStyle = "rgba(255,255,255,0.18)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(mapX, mapY, mapW, mapH, 28);
      ctx.stroke();

      // 4. Training Data 2x2 Grid
      const gridY = 612;
      const cardW = (mapW - 24) / 2;
      const cardH = 118;
      const gridItems = [
        { label: "Moving Time", value: formatDuration(run.duration_seconds), x: mapX, y: gridY },
        { label: "Avg Pace", value: run.avg_pace, x: mapX + cardW + 24, y: gridY },
        { label: "Avg Speed", value: `${avgSpeedKmh} km/h`, x: mapX, y: gridY + cardH + 16 },
        { label: "Max Speed", value: `${maxSpeedKmh} km/h`, x: mapX + cardW + 24, y: gridY + cardH + 16 },
      ];

      for (const item of gridItems) {
        ctx.fillStyle = "#0d1424";
        ctx.beginPath();
        ctx.roundRect(item.x, item.y, cardW, cardH, 20);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.1)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#94a3b8";
        ctx.font = "600 20px sans-serif";
        ctx.fillText(item.label, item.x + 24, item.y + 42);

        ctx.fillStyle = "#ffffff";
        ctx.font = "800 34px sans-serif";
        ctx.fillText(item.value, item.x + 24, item.y + 92);
      }

      // 5. Split Pace Breakdown Card (scaled cleanly to fit 1080x1350)
      const splitY = gridY + cardH * 2 + 40;
      const splitsCardH = height - splitY - 40;
      const availableRowsH = Math.max(60, splitsCardH - 80);
      const splitRowH = Math.min(48, Math.floor(availableRowsH / Math.max(1, splits.length)));

      ctx.fillStyle = "#0d1424";
      ctx.beginPath();
      ctx.roundRect(mapX, splitY, mapW, splitsCardH, 24);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.1)";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 20px sans-serif";
      ctx.fillText("SPLIT PACE (MIN/KM)", mapX + 24, splitY + 42);

      const maxDur = Math.max(1, ...splits.map((s) => s.durationSec || 0));
      splits.forEach((split, idx) => {
        const rowY = splitY + 86 + idx * splitRowH;
        if (rowY > splitY + splitsCardH - 16) return;
        ctx.fillStyle = "#e2e8f0";
        ctx.font = "800 24px sans-serif";
        ctx.fillText(split.segmentLabel, mapX + 24, rowY);

        const barX = mapX + 160;
        const barMaxW = mapW - 310;
        const barW = Math.max(
          Math.round(barMaxW * 0.12),
          Math.min(
            Math.round(barMaxW * 0.96),
            Math.round((split.durationSec / maxDur) * barMaxW * 0.96)
          )
        );

        ctx.fillStyle = "rgba(255,255,255,0.06)";
        ctx.beginPath();
        ctx.roundRect(barX, rowY - 16, barMaxW, 16, 8);
        ctx.fill();

        const barColorHex =
          slowestSec <= fastestSec
            ? "#34d399"
            : (split.paceSecPerKm - fastestSec) / (slowestSec - fastestSec) <= 0.33
            ? "#34d399"
            : (split.paceSecPerKm - fastestSec) / (slowestSec - fastestSec) <= 0.66
            ? "#facc15"
            : (split.paceSecPerKm - fastestSec) / (slowestSec - fastestSec) <= 0.85
            ? "#f59e0b"
            : "#f43f5e";

        ctx.fillStyle = barColorHex;
        ctx.beginPath();
        ctx.roundRect(barX, rowY - 16, barW, 16, 8);
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.font = "800 24px sans-serif";
        ctx.fillText(formatDuration(split.durationSec), mapX + mapW - 120, rowY);
      });

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92)
      );

      // Copy formatted text summary silently to clipboard
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        navigator.clipboard.writeText(summaryText).catch(() => {});
      }

      if (blob) {
        const dateTag = new Date(run.created_at).toISOString().slice(0, 10);
        const fileName = `run-summary-${dateTag}.jpg`;
        const jpegFile = new File([blob], fileName, { type: "image/jpeg" });

        if (
          typeof navigator !== "undefined" &&
          navigator.canShare &&
          navigator.canShare({ files: [jpegFile] })
        ) {
          try {
            // Share ONLY files so Instagram Direct & social apps accept it cleanly
            await navigator.share({ files: [jpegFile] });
            return;
          } catch {
            // Fall back to download + toast below
          }
        }

        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);

        setCopied(true);
        setShareToast("Summary photo downloaded & details copied!");
        setTimeout(() => {
          setCopied(false);
          setShareToast(null);
        }, 3000);
      }
    } catch {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(summaryText);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // Ignore clipboard errors
        }
      }
    } finally {
      setSharingImage(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 h-[100dvh] min-h-[100dvh] w-full bg-[#070b14] flex justify-center overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Run Summary"
    >
      <div className="w-full max-w-[430px] h-full bg-[#070b14] text-white overflow-y-auto flex flex-col pb-12">
      {/* Top Bar */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-3 bg-[#070b14]/90 backdrop-blur-md border-b border-white/10">
        <button
          type="button"
          onClick={onClose}
          className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 transition-transform duration-75 touch-manipulation flex items-center justify-center cursor-pointer"
          aria-label="Close summary"
        >
          <X className="w-4 h-4 text-white" />
        </button>

        <span className="text-xs font-semibold uppercase tracking-widest text-slate-400">
          Run Summary
        </span>

        <button
          type="button"
          onClick={handleShare}
          disabled={sharingImage}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-70 border border-emerald-400/40 text-emerald-300 text-xs font-semibold active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
        >
          {sharingImage ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Preparing image...
            </>
          ) : copied ? (
            <>
              <Check className="w-3.5 h-3.5" />
              Copied
            </>
          ) : (
            <>
              <Share2 className="w-3.5 h-3.5" />
              Share
            </>
          )}
        </button>
      </div>

      {/* Share Toast */}
      {shareToast && (
        <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-xs font-semibold text-center">
          {shareToast}
        </div>
      )}

      {/* Main Content */}
      <div className="p-4 space-y-4 pb-10">
        {/* Hero Header: Spaced-out Labeled DISTANCE (Red) + TIME (Green) */}
        <div className="pt-1">
          <p className="text-xs font-medium text-slate-400">{dateRangeLabel}</p>
          <div className="flex items-center justify-between gap-6 mt-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                DISTANCE
              </div>
              <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-red-500">
                {formatDistance(run.distance_meters)}
              </h2>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                TIME
              </div>
              <span className="text-3xl sm:text-4xl font-black tracking-tight text-emerald-400 tabular-nums">
                {formatDuration(run.duration_seconds)}
              </span>
            </div>
          </div>
          {run.title && (
            <p className="text-xs text-emerald-400/90 font-medium mt-1.5">{run.title}</p>
          )}
        </div>

        {/* 25-Min Exam Checkpoint Banner (when run crossed 25:00) */}
        {run.checkpoint_25min && (
          <div className="rounded-2xl bg-gradient-to-r from-cyan-500/15 via-emerald-500/15 to-amber-500/15 border border-cyan-400/35 p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-300">
                25 Min Exam Checkpoint
              </div>
              <div className="text-lg font-black text-white mt-0.5">
                {formatDistance(run.checkpoint_25min.distance_meters)} in 25:00
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                25m Avg Pace
              </div>
              <div className="text-sm font-extrabold text-amber-300 mt-0.5">
                {run.checkpoint_25min.avg_pace}
              </div>
            </div>
          </div>
        )}

        {/* Route Map Preview with Play Button */}
        <div
          ref={mapWrapperRef}
          className="relative h-48 w-full rounded-2xl overflow-hidden border border-white/15 bg-slate-900"
        >
          <RunMap
            routePoints={routePoints}
            showStopPin={true}
            fitBoundsToRoute={true}
            interactive={false}
            className="w-full h-full"
          />
          <button
            type="button"
            onClick={openReplay}
            aria-label="Play route replay"
            className="absolute bottom-3 left-3 z-10 w-10 h-10 rounded-full bg-white text-slate-950 shadow-lg flex items-center justify-center hover:bg-slate-100 active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
          >
            <Play className="w-4 h-4 fill-slate-950 ml-0.5" />
          </button>
        </div>

        {/* Training Data Grid (Speed in km/h, Pace in min/km) */}
        <div className="rounded-2xl bg-[#0d1424] border border-white/10 p-4">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-3">
            Training Data
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-white/[0.03] border border-white/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Clock className="w-3.5 h-3.5 text-sky-400" />
                <span>Moving Time</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 tabular-nums">
                {formatDuration(run.duration_seconds)}
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Zap className="w-3.5 h-3.5 text-emerald-400" />
                <span>Avg Pace</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 tabular-nums">
                {run.avg_pace}
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Gauge className="w-3.5 h-3.5 text-amber-400" />
                <span>Avg Speed</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 tabular-nums">
                {avgSpeedKmh} km/h
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <TrendingUp className="w-3.5 h-3.5 text-rose-400" />
                <span>Max Speed</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 tabular-nums">
                {maxSpeedKmh} km/h
              </p>
            </div>
          </div>
        </div>

        {/* Split Pace (Inline Horizontal Rows) */}
        <div className="rounded-2xl bg-[#0d1424] border border-white/10 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Split Pace (min/km)
            </h3>
            <span className="text-[11px] text-slate-400">
              {splits.length} {splits.length === 1 ? "segment" : "segments"}
            </span>
          </div>

          <div className="space-y-3">
            {(() => {
              const maxDurationSec = Math.max(
                1,
                ...splits.map((s) => s.durationSec || 0)
              );
              let cumulativeSec = 0;
              return splits.map((split, idx) => {
                cumulativeSec += split.durationSec || 0;
                const barPercent = Math.max(
                  12,
                  Math.min(
                    96,
                    Math.round((split.durationSec / maxDurationSec) * 96)
                  )
                );
                const barColor = getPaceBarColor(
                  split.paceSecPerKm,
                  fastestSec,
                  slowestSec
                );

                return (
                  <div
                    key={`${split.segmentLabel}-${idx}`}
                    className="flex items-center gap-3"
                  >
                    <span className="w-20 shrink-0 text-base sm:text-lg font-extrabold tracking-tight text-slate-200 tabular-nums">
                      {split.segmentLabel}
                    </span>
                    <div className="flex-1 h-2.5 rounded-full bg-white/5 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{ width: `${barPercent}%` }}
                      />
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <span className="text-base sm:text-lg font-extrabold tracking-tight text-white">
                        {formatDuration(split.durationSec)}
                      </span>
                      {splits.length > 1 && (
                        <span className="block text-[10px] font-semibold text-slate-400">
                          Total {formatDuration(cumulativeSec)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      </div>

      {/* Full-Screen Route Replay Overlay */}
      {replayOpen && (
        <div className="absolute inset-0 z-[60] bg-[#070b14] flex flex-col">
          <div
            className="relative flex-1 w-full h-full"
            onClick={() => setShowControls((prev) => !prev)}
          >
            <RunMap
              routePoints={animatedPoints}
              currentLocation={
                animatedPoints.length > 0
                  ? {
                      lat: animatedPoints[animatedPoints.length - 1].lat,
                      lng: animatedPoints[animatedPoints.length - 1].lng,
                    }
                  : null
              }
              showStopPin={replayIndex >= routePoints.length}
              fitBoundsToRoute={true}
              interactive={false}
              className="w-full h-full"
            />

            {/* Top-left Back Arrow & Large Bold Color-Coded Overlay Stats */}
            <div className="absolute top-4 left-4 z-10 space-y-3 pointer-events-none">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setReplayOpen(false);
                }}
                aria-label="Close replay"
                className="pointer-events-auto w-10 h-10 rounded-full bg-black/50 backdrop-blur-md border border-white/20 flex items-center justify-center text-white hover:bg-black/70 active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              <div className="bg-white/10 backdrop-blur-[3px] border-[1.5px] border-white/60 rounded-2xl px-4 py-3 shadow-[0_4px_20px_rgba(0,0,0,0.25)] space-y-1 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
                <div className="text-4xl font-black tracking-tight text-red-500">
                  {formatDistance(run.distance_meters)}
                </div>
                <div className="text-lg font-extrabold text-emerald-400">
                  Moving Time: {formatDuration(run.duration_seconds)}
                </div>
                <div className="text-lg font-extrabold text-amber-300">
                  Pace (min/km): {run.avg_pace.replace(" min/km", "")}
                </div>
                <div className="text-lg font-extrabold text-sky-400">
                  Max Speed: {maxSpeedKmh} km/h
                </div>
                <div className="text-lg font-extrabold text-orange-400">
                  Kcal: {calories}
                </div>
              </div>
            </div>

            {/* Auto-Hiding Center 3-Button Transport Cluster + Timeline Seek Bar */}
            {showControls && (
              <>
                <div
                  className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex items-center gap-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => stepReplay(-0.15)}
                    aria-label="Rewind 15%"
                    className="w-12 h-12 rounded-full bg-black/60 backdrop-blur-md border border-white/25 flex items-center justify-center text-white hover:bg-black/80 active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
                  >
                    <Rewind className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      togglePlayPause();
                      setShowControls(true);
                    }}
                    aria-label={isPlaying ? "Pause replay" : "Play replay"}
                    className="w-14 h-14 rounded-full bg-black/65 backdrop-blur-md border border-white/30 flex items-center justify-center text-white hover:bg-black/85 active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-6 h-6 fill-white" />
                    ) : (
                      <Play className="w-6 h-6 fill-white ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => stepReplay(0.15)}
                    aria-label="Forward 15%"
                    className="w-12 h-12 rounded-full bg-black/60 backdrop-blur-md border border-white/25 flex items-center justify-center text-white hover:bg-black/80 active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
                  >
                    <FastForward className="w-5 h-5" />
                  </button>
                </div>

                <div
                  className="absolute bottom-6 inset-x-6 z-20 flex items-center gap-3 bg-black/60 backdrop-blur-md rounded-full px-4 py-2 border border-white/15"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="text-[11px] font-bold text-white tabular-nums">
                    {Math.round(
                      (replayIndex / Math.max(1, routePoints.length)) * 100
                    )}
                    %
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(
                      (replayIndex / Math.max(1, routePoints.length)) * 100
                    )}
                    onChange={(e) => handleSeek(Number(e.target.value))}
                    className="flex-1 accent-emerald-400 cursor-pointer"
                    aria-label="Seek route replay"
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
