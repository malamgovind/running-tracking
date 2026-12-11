"use client";

import React, { useEffect, useMemo, useState } from "react";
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
    const stepMs = Math.max(30, Math.floor(6000 / totalPoints));

    const timer = setInterval(() => {
      setReplayIndex((prev) => {
        if (prev >= totalPoints) {
          setIsPlaying(false);
          return totalPoints;
        }
        return prev + 1;
      });
    }, stepMs);

    return () => clearInterval(timer);
  }, [replayOpen, isPlaying, routePoints.length]);

  const openReplay = () => {
    setReplayIndex(routePoints.length > 1 ? 1 : routePoints.length);
    setIsPlaying(true);
    setReplayOpen(true);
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
    const summaryText = [
      `🏃 Ground Runner Summary`,
      `📅 ${dateRangeLabel}`,
      `📏 Distance: ${formatDistance(run.distance_meters)}`,
      `⏱️ Moving Time: ${formatDuration(run.duration_seconds)}`,
      `⚡ Avg Pace: ${run.avg_pace}`,
      `🚀 Avg Speed: ${avgSpeedKmh} km/h | Max Speed: ${maxSpeedKmh} km/h`,
      `🔥 Calories: ${calories} kcal`,
    ].join("\n");

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: run.title || "Ground Runner Summary",
          text: summaryText,
        });
        return;
      } catch {
        // User cancelled or share failed; fall back to clipboard
      }
    }

    if (typeof navigator !== "undefined" && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(summaryText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {
        // Ignore clipboard errors
      }
    }
  };

  return (
    <div
      className="absolute inset-0 z-50 bg-[#070b14] text-white overflow-y-auto h-full flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Run Summary"
    >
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
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-300 text-xs font-semibold active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
        >
          {copied ? (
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

      {/* Main Content */}
      <div className="p-4 space-y-4 pb-8">
        {/* Hero Header */}
        <div className="pt-1">
          <p className="text-xs font-medium text-slate-400">{dateRangeLabel}</p>
          <h2 className="text-4xl font-extrabold tracking-tight text-white mt-1">
            {formatDistance(run.distance_meters)}
          </h2>
          {run.title && (
            <p className="text-xs text-emerald-400/90 font-medium mt-1">{run.title}</p>
          )}
        </div>

        {/* Route Map Preview with Play Button */}
        <div className="relative h-48 w-full rounded-2xl overflow-hidden border border-white/15 bg-slate-900">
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
            {splits.map((split, idx) => {
              const barPercent =
                slowestSec > 0 && split.paceSecPerKm > 0
                  ? Math.max(
                      24,
                      Math.min(
                        100,
                        Math.round((fastestSec / split.paceSecPerKm) * 100)
                      )
                    )
                  : 55;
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
                  <span className="w-16 shrink-0 text-xs text-slate-300 font-medium tabular-nums">
                    {split.segmentLabel}
                  </span>
                  <div className="flex-1 h-2.5 rounded-full bg-white/5 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${barPercent}%` }}
                    />
                  </div>
                  <span className="shrink-0 text-xs font-bold text-white tabular-nums">
                    {formatDuration(split.durationSec)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Full-Screen Route Replay Overlay */}
      {replayOpen && (
        <div className="absolute inset-0 z-[60] bg-[#070b14] flex flex-col">
          <div className="relative flex-1 w-full h-full">
            <RunMap
              routePoints={animatedPoints}
              showStopPin={replayIndex >= routePoints.length}
              fitBoundsToRoute={true}
              interactive={false}
              className="w-full h-full"
            />

            {/* Top-left Back Arrow & Bold White Overlay Stats */}
            <div className="absolute top-4 left-4 z-10 space-y-3 pointer-events-none">
              <button
                type="button"
                onClick={() => setReplayOpen(false)}
                aria-label="Close replay"
                className="pointer-events-auto w-10 h-10 rounded-full bg-black/50 backdrop-blur-md border border-white/20 flex items-center justify-center text-white hover:bg-black/70 active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>

              <div className="space-y-1 drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]">
                <div className="text-4xl font-black tracking-tight text-white">
                  {formatDistance(run.distance_meters)}
                </div>
                <div className="text-xs font-semibold text-white/90">
                  Moving time:{" "}
                  <span className="font-bold text-white">
                    {formatDuration(run.duration_seconds)}
                  </span>
                </div>
                <div className="text-xs font-semibold text-white/90">
                  Pace(min/km):{" "}
                  <span className="font-bold text-white">
                    {run.avg_pace.replace(" min/km", "")}
                  </span>
                </div>
                <div className="text-xs font-semibold text-white/90">
                  Kcal: <span className="font-bold text-white">{calories}</span>
                </div>
              </div>
            </div>

            {/* Center Play/Pause Replay Toggle */}
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? "Pause replay" : "Play replay"}
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-14 h-14 rounded-full bg-black/55 backdrop-blur-md border border-white/25 flex items-center justify-center text-white hover:bg-black/75 active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-white" />
              ) : (
                <Play className="w-6 h-6 fill-white ml-0.5" />
              )}
            </button>

            {/* Bottom Green SAVE & SHARE Pill Button */}
            <div className="absolute bottom-6 inset-x-6 z-10 flex justify-center">
              <button
                type="button"
                onClick={handleShare}
                className="w-full max-w-[280px] py-3.5 px-6 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm tracking-wide shadow-[0_0_24px_rgba(16,185,129,0.5)] active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer flex items-center justify-center gap-2"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4" />
                    COPIED TO CLIPBOARD
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4" />
                    SAVE &amp; SHARE
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
