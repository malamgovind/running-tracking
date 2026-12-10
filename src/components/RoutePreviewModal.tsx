"use client";

import React, { useState } from "react";
import { X, Trash2, Calendar, Clock, Gauge, Activity, MapPin } from "lucide-react";
import RunMap from "@/components/RunMap";
import { formatDistance, formatDuration } from "@/lib/gpsEngine";
import type { RunRecord } from "@/types/run";

interface RoutePreviewModalProps {
  run: RunRecord;
  onClose: () => void;
  onDelete?: (runId: string) => Promise<void>;
}

export default function RoutePreviewModal({
  run,
  onClose,
  onDelete,
}: RoutePreviewModalProps) {
  const [deleting, setDeleting] = useState(false);

  const avgSpeedKmh =
    run.duration_seconds > 0
      ? (run.distance_meters / 1000) / (run.duration_seconds / 3600)
      : 0;

  const formattedDate = new Date(run.created_at).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  const handleDelete = async () => {
    if (!onDelete) return;
    setDeleting(true);
    try {
      await onDelete(run.id);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-3 sm:p-6">
      <div className="relative w-full max-w-lg sm:max-w-2xl max-h-[92dvh] flex flex-col rounded-3xl bg-slate-950/85 backdrop-blur-xl border border-white/15 shadow-2xl overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{run.title}</h2>
            <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
              <Calendar className="w-3.5 h-3.5 text-[#00E5FF]" />
              <span>{formattedDate}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {onDelete && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={deleting}
                aria-label="Delete run"
                className="p-2 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-400 hover:bg-rose-500/25 transition disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-2 rounded-full bg-white/10 border border-white/15 hover:bg-white/20 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Mapbox Route Preview */}
        <div className="relative w-full h-64 sm:h-80 bg-slate-900">
          {run.route_coordinates && run.route_coordinates.length > 0 ? (
            <RunMap
              routePoints={run.route_coordinates}
              showStopPin={true}
              fitBoundsToRoute={true}
              interactive={true}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 text-sm">
              <MapPin className="w-6 h-6 mb-2 text-slate-500" />
              No GPS route coordinates recorded
            </div>
          )}

          {/* Legend */}
          <div className="absolute bottom-3 left-3 flex items-center gap-3 px-3 py-1.5 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 text-[11px]">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              START
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              STOP
            </span>
          </div>
        </div>

        {/* Telemetry Summary */}
        <div className="p-5 overflow-y-auto grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">
              Distance
            </div>
            <div className="text-xl font-bold text-[#00E5FF] mt-1">
              {formatDistance(run.distance_meters)}
            </div>
          </div>

          <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
            <div className="flex items-center gap-1 text-[11px] text-slate-400 uppercase tracking-wider">
              <Clock className="w-3 h-3" /> Duration
            </div>
            <div className="text-xl font-bold mt-1">
              {formatDuration(run.duration_seconds)}
            </div>
          </div>

          <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
            <div className="flex items-center gap-1 text-[11px] text-slate-400 uppercase tracking-wider">
              <Activity className="w-3 h-3" /> Avg Pace
            </div>
            <div className="text-xl font-bold mt-1">
              {run.avg_pace} <span className="text-xs font-normal text-slate-400">/km</span>
            </div>
          </div>

          <div className="rounded-2xl bg-white/5 border border-white/10 p-3">
            <div className="flex items-center gap-1 text-[11px] text-slate-400 uppercase tracking-wider">
              <Gauge className="w-3 h-3" /> Max / Avg
            </div>
            <div className="text-lg font-bold mt-1">
              {run.max_speed_kmh.toFixed(1)}{" "}
              <span className="text-xs font-normal text-slate-400">
                / {avgSpeedKmh.toFixed(1)} km/h
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
