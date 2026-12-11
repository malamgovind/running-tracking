"use client";

import React, { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { X, Share2, Check, Clock, Gauge, Zap, TrendingUp } from "lucide-react";
import { formatDistance, formatDuration } from "@/lib/gpsEngine";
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

function getPaceBarColor(paceSecPerKm: number, fastestSec: number, slowestSec: number): string {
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

  const routePoints = run.route_coordinates?.length
    ? run.route_coordinates
    : run.route_points || [];

  const {
    dateRangeLabel,
    avgSpeedMPerMin,
    maxSpeedMPerMin,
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
    const mins = run.duration_seconds > 0 ? run.duration_seconds / 60 : 0;
    const avgMPerMin =
      run.distance_meters < 10 || mins <= 0 ? 0 : run.distance_meters / mins;
    const maxMPerMin = (run.max_speed_kmh / 3.6) * 60;

    const shortDistLabel = `0 - ${Math.round(run.distance_meters)} mtr`;

    const resolvedSplits: RunSplit[] =
      run.splits && run.splits.length > 0
        ? run.splits
        : run.distance_meters > 0 && run.duration_seconds > 0
        ? [
            {
              segmentLabel:
                run.distance_meters < 1000
                  ? shortDistLabel
                  : `0.0-${distKm.toFixed(2)} km`,
              distanceKm: Number(distKm.toFixed(2)),
              durationSec: run.duration_seconds,
              paceFormatted: run.avg_pace.replace(" min/km", ""),
              paceSecPerKm: Math.round(run.duration_seconds / Math.max(distKm, 0.001)),
            },
          ]
        : [
            {
              segmentLabel: shortDistLabel,
              distanceKm: 0,
              durationSec: run.duration_seconds,
              paceFormatted: "--:--",
              paceSecPerKm: 0,
            },
          ];

    const validPaces = resolvedSplits
      .map((s) => s.paceSecPerKm)
      .filter((p) => p > 0);
    const fastest = validPaces.length > 0 ? Math.min(...validPaces) : 0;
    const slowest = validPaces.length > 0 ? Math.max(...validPaces) : 0;

    return {
      dateRangeLabel: `${dateStr} • ${fmtTime(startDate)} - ${fmtTime(endDate)}`,
      avgSpeedMPerMin: avgMPerMin.toFixed(1),
      maxSpeedMPerMin: maxMPerMin.toFixed(1),
      splits: resolvedSplits,
      fastestSec: fastest,
      slowestSec: slowest,
    };
  }, [run]);

  const handleShare = async () => {
    const summaryText = [
      `🏃 Ground Runner Summary`,
      `📅 ${dateRangeLabel}`,
      `📏 Distance: ${formatDistance(run.distance_meters)}`,
      `⏱️ Moving Time: ${formatDuration(run.duration_seconds)}`,
      `⚡ Avg Pace: ${run.avg_pace}`,
      `🚀 Avg Speed: ${avgSpeedMPerMin} m/min | Max Speed: ${maxSpeedMPerMin} m/min`,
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

        {/* Route Map Preview */}
        <div className="h-44 w-full rounded-2xl overflow-hidden border border-white/15 bg-slate-900">
          <RunMap
            routePoints={routePoints}
            showStopPin={true}
            fitBoundsToRoute={true}
            interactive={false}
            className="w-full h-full"
          />
        </div>

        {/* Training Data Grid (Per-Minute Units) */}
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
                {avgSpeedMPerMin} m/min
              </p>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/5 p-3">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <TrendingUp className="w-3.5 h-3.5 text-rose-400" />
                <span>Max Speed</span>
              </div>
              <p className="text-lg font-bold text-white mt-1 tabular-nums">
                {maxSpeedMPerMin} m/min
              </p>
            </div>
          </div>
        </div>

        {/* Split Pace (1 km Breakdown) */}
        <div className="rounded-2xl bg-[#0d1424] border border-white/10 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Split Pace (min/km)
            </h3>
            <span className="text-[11px] text-slate-400">
              {splits.length} {splits.length === 1 ? "segment" : "segments"}
            </span>
          </div>

          <div className="space-y-2.5">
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
                  : 50;
              const barColor = getPaceBarColor(
                split.paceSecPerKm,
                fastestSec,
                slowestSec
              );

              return (
                <div key={`${split.segmentLabel}-${idx}`} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium tabular-nums">
                      {split.segmentLabel}
                    </span>
                    <span className="font-bold text-white tabular-nums">
                      {split.paceFormatted}
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-white/5 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${barColor}`}
                      style={{ width: `${barPercent}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
