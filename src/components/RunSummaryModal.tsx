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
  const [exportingVideo, setExportingVideo] = useState(false);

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

    const handleExportVideo = async () => {
    if (exportingVideo) return;
    if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
      await handleShare();
      return;
    }

    setExportingVideo(true);
    try {
      const width = 720;
      const height = 1280;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        await handleShare();
        return;
      }

      const mimeType = MediaRecorder.isTypeSupported("video/mp4")
        ? "video/mp4"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const ext = mimeType.includes("mp4") ? "mp4" : "webm";

      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      // Precompute route projection into canvas
      const pts = routePoints.length > 0 ? routePoints : [{ lat: 0, lng: 0, timestamp: 0, accuracy: 5, speedKmh: 0 }];
      const lats = pts.map((p) => p.lat);
      const lngs = pts.map((p) => p.lng);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);
      const pad = 120;
      const drawW = width - pad * 2;
      const drawH = height - 420;
      const latSpan = Math.max(maxLat - minLat, 0.0005);
      const lngSpan = Math.max(maxLng - minLng, 0.0005);

      const project = (lat: number, lng: number) => ({
        x: pad + ((lng - minLng) / lngSpan) * drawW,
        y: 340 + (1 - (lat - minLat) / latSpan) * drawH,
      });

      recorder.start();
      const totalFrames = 120; // ~4s at 30fps

      for (let frame = 1; frame <= totalFrames; frame++) {
        // Dark satellite-style background
        ctx.fillStyle = "#070b14";
        ctx.fillRect(0, 0, width, height);

        // Subtle terrain grid
        ctx.strokeStyle = "rgba(255,255,255,0.05)";
        ctx.lineWidth = 1;
        for (let gx = 0; gx < width; gx += 60) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, height);
          ctx.stroke();
        }
        for (let gy = 0; gy < height; gy += 60) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(width, gy);
          ctx.stroke();
        }

        // Draw animated route polyline
        const count = Math.max(1, Math.round((frame / totalFrames) * pts.length));
        if (count >= 2) {
          ctx.save();
          ctx.strokeStyle = "#00E5FF";
          ctx.lineWidth = 8;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.shadowColor = "rgba(0, 229, 255, 0.7)";
          ctx.shadowBlur = 16;
          ctx.beginPath();
          const p0 = project(pts[0].lat, pts[0].lng);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < count; i++) {
            const pi = project(pts[i].lat, pts[i].lng);
            ctx.lineTo(pi.x, pi.y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Start marker (green)
        const startPt = project(pts[0].lat, pts[0].lng);
        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.arc(startPt.x, startPt.y, 12, 0, Math.PI * 2);
        ctx.fill();

        // Current / Leading moving head dot (red with crisp white border & glow)
        const endPt = project(pts[count - 1].lat, pts[count - 1].lng);
        ctx.save();
        ctx.shadowColor = "rgba(239, 68, 68, 0.85)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();

        // Top-left bold color-coded stats overlay (button-free)
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.92)";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#ef4444";
        ctx.font = "900 64px sans-serif";
        ctx.fillText(formatDistance(run.distance_meters), 44, 108);

        ctx.font = "800 28px sans-serif";
        ctx.fillStyle = "#22c55e";
        ctx.fillText(`Moving Time: ${formatDuration(run.duration_seconds)}`, 44, 162);
        ctx.fillStyle = "#facc15";
        ctx.fillText(`Pace (min/km): ${run.avg_pace.replace(" min/km", "")}`, 44, 202);
        ctx.fillStyle = "#38bdf8";
        ctx.fillText(`Max Speed: ${maxSpeedKmh} km/h`, 44, 242);
        ctx.fillStyle = "#fb923c";
        ctx.fillText(`Kcal: ${calories}`, 44, 282);
        ctx.restore();

        await new Promise((r) => setTimeout(r, 33));
      }

      recorder.stop();
      const blob = await donePromise;
      const dateTag = new Date(run.created_at).toISOString().slice(0, 10);
      const fileName = `run-${dateTag}.${ext}`;
      const file = new File([blob], fileName, { type: mimeType });

      if (
        typeof navigator !== "undefined" &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({ files: [file], title: run.title || "Ground Run" });
          return;
        } catch {
          // Fallback to direct download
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
    } catch {
      await handleShare();
    } finally {
      setExportingVideo(false);
    }
  };

  return () => clearInterval(timer);
  }, [replayOpen, isPlaying, routePoints.length]);

  const openReplay = () => {
    setReplayIndex(routePoints.length > 1 ? 1 : routePoints.length);
    setIsPlaying(true);
    setShowControls(false);
    setReplayOpen(true);
  };

  useEffect(() => {
    if (!replayOpen || !showControls) return;
    const hideTimer = setTimeout(() => {
      setShowControls(false);
    }, 2500);
    const handleExportVideo = async () => {
    if (exportingVideo) return;
    if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
      await handleShare();
      return;
    }

    setExportingVideo(true);
    try {
      const width = 720;
      const height = 1280;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        await handleShare();
        return;
      }

      const mimeType = MediaRecorder.isTypeSupported("video/mp4")
        ? "video/mp4"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const ext = mimeType.includes("mp4") ? "mp4" : "webm";

      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      // Precompute route projection into canvas
      const pts = routePoints.length > 0 ? routePoints : [{ lat: 0, lng: 0, timestamp: 0, accuracy: 5, speedKmh: 0 }];
      const lats = pts.map((p) => p.lat);
      const lngs = pts.map((p) => p.lng);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);
      const pad = 120;
      const drawW = width - pad * 2;
      const drawH = height - 420;
      const latSpan = Math.max(maxLat - minLat, 0.0005);
      const lngSpan = Math.max(maxLng - minLng, 0.0005);

      const project = (lat: number, lng: number) => ({
        x: pad + ((lng - minLng) / lngSpan) * drawW,
        y: 340 + (1 - (lat - minLat) / latSpan) * drawH,
      });

      recorder.start();
      const totalFrames = 120; // ~4s at 30fps

      for (let frame = 1; frame <= totalFrames; frame++) {
        // Dark satellite-style background
        ctx.fillStyle = "#070b14";
        ctx.fillRect(0, 0, width, height);

        // Subtle terrain grid
        ctx.strokeStyle = "rgba(255,255,255,0.05)";
        ctx.lineWidth = 1;
        for (let gx = 0; gx < width; gx += 60) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, height);
          ctx.stroke();
        }
        for (let gy = 0; gy < height; gy += 60) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(width, gy);
          ctx.stroke();
        }

        // Draw animated route polyline
        const count = Math.max(1, Math.round((frame / totalFrames) * pts.length));
        if (count >= 2) {
          ctx.save();
          ctx.strokeStyle = "#00E5FF";
          ctx.lineWidth = 8;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.shadowColor = "rgba(0, 229, 255, 0.7)";
          ctx.shadowBlur = 16;
          ctx.beginPath();
          const p0 = project(pts[0].lat, pts[0].lng);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < count; i++) {
            const pi = project(pts[i].lat, pts[i].lng);
            ctx.lineTo(pi.x, pi.y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Start marker (green)
        const startPt = project(pts[0].lat, pts[0].lng);
        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.arc(startPt.x, startPt.y, 12, 0, Math.PI * 2);
        ctx.fill();

        // Current / Leading moving head dot (red with crisp white border & glow)
        const endPt = project(pts[count - 1].lat, pts[count - 1].lng);
        ctx.save();
        ctx.shadowColor = "rgba(239, 68, 68, 0.85)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();

        // Top-left bold color-coded stats overlay (button-free)
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.92)";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#ef4444";
        ctx.font = "900 64px sans-serif";
        ctx.fillText(formatDistance(run.distance_meters), 44, 108);

        ctx.font = "800 28px sans-serif";
        ctx.fillStyle = "#22c55e";
        ctx.fillText(`Moving Time: ${formatDuration(run.duration_seconds)}`, 44, 162);
        ctx.fillStyle = "#facc15";
        ctx.fillText(`Pace (min/km): ${run.avg_pace.replace(" min/km", "")}`, 44, 202);
        ctx.fillStyle = "#38bdf8";
        ctx.fillText(`Max Speed: ${maxSpeedKmh} km/h`, 44, 242);
        ctx.fillStyle = "#fb923c";
        ctx.fillText(`Kcal: ${calories}`, 44, 282);
        ctx.restore();

        await new Promise((r) => setTimeout(r, 33));
      }

      recorder.stop();
      const blob = await donePromise;
      const dateTag = new Date(run.created_at).toISOString().slice(0, 10);
      const fileName = `run-${dateTag}.${ext}`;
      const file = new File([blob], fileName, { type: mimeType });

      if (
        typeof navigator !== "undefined" &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({ files: [file], title: run.title || "Ground Run" });
          return;
        } catch {
          // Fallback to direct download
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
    } catch {
      await handleShare();
    } finally {
      setExportingVideo(false);
    }
  };

  return () => clearTimeout(hideTimer);
  }, [replayOpen, showControls, replayIndex, isPlaying]);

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

  const handleExportVideo = async () => {
    if (exportingVideo) return;
    if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
      await handleShare();
      return;
    }

    setExportingVideo(true);
    try {
      const width = 720;
      const height = 1280;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        await handleShare();
        return;
      }

      const mimeType = MediaRecorder.isTypeSupported("video/mp4")
        ? "video/mp4"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const ext = mimeType.includes("mp4") ? "mp4" : "webm";

      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      // Precompute route projection into canvas
      const pts = routePoints.length > 0 ? routePoints : [{ lat: 0, lng: 0, timestamp: 0, accuracy: 5, speedKmh: 0 }];
      const lats = pts.map((p) => p.lat);
      const lngs = pts.map((p) => p.lng);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);
      const pad = 120;
      const drawW = width - pad * 2;
      const drawH = height - 420;
      const latSpan = Math.max(maxLat - minLat, 0.0005);
      const lngSpan = Math.max(maxLng - minLng, 0.0005);

      const project = (lat: number, lng: number) => ({
        x: pad + ((lng - minLng) / lngSpan) * drawW,
        y: 340 + (1 - (lat - minLat) / latSpan) * drawH,
      });

      recorder.start();
      const totalFrames = 120; // ~4s at 30fps

      for (let frame = 1; frame <= totalFrames; frame++) {
        // Dark satellite-style background
        ctx.fillStyle = "#070b14";
        ctx.fillRect(0, 0, width, height);

        // Subtle terrain grid
        ctx.strokeStyle = "rgba(255,255,255,0.05)";
        ctx.lineWidth = 1;
        for (let gx = 0; gx < width; gx += 60) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, height);
          ctx.stroke();
        }
        for (let gy = 0; gy < height; gy += 60) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(width, gy);
          ctx.stroke();
        }

        // Draw animated route polyline
        const count = Math.max(1, Math.round((frame / totalFrames) * pts.length));
        if (count >= 2) {
          ctx.save();
          ctx.strokeStyle = "#00E5FF";
          ctx.lineWidth = 8;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.shadowColor = "rgba(0, 229, 255, 0.7)";
          ctx.shadowBlur = 16;
          ctx.beginPath();
          const p0 = project(pts[0].lat, pts[0].lng);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < count; i++) {
            const pi = project(pts[i].lat, pts[i].lng);
            ctx.lineTo(pi.x, pi.y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Start marker (green)
        const startPt = project(pts[0].lat, pts[0].lng);
        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.arc(startPt.x, startPt.y, 12, 0, Math.PI * 2);
        ctx.fill();

        // Current / Leading moving head dot (red with crisp white border & glow)
        const endPt = project(pts[count - 1].lat, pts[count - 1].lng);
        ctx.save();
        ctx.shadowColor = "rgba(239, 68, 68, 0.85)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();

        // Top-left bold color-coded stats overlay (button-free)
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.92)";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#ef4444";
        ctx.font = "900 64px sans-serif";
        ctx.fillText(formatDistance(run.distance_meters), 44, 108);

        ctx.font = "800 28px sans-serif";
        ctx.fillStyle = "#22c55e";
        ctx.fillText(`Moving Time: ${formatDuration(run.duration_seconds)}`, 44, 162);
        ctx.fillStyle = "#facc15";
        ctx.fillText(`Pace (min/km): ${run.avg_pace.replace(" min/km", "")}`, 44, 202);
        ctx.fillStyle = "#38bdf8";
        ctx.fillText(`Max Speed: ${maxSpeedKmh} km/h`, 44, 242);
        ctx.fillStyle = "#fb923c";
        ctx.fillText(`Kcal: ${calories}`, 44, 282);
        ctx.restore();

        await new Promise((r) => setTimeout(r, 33));
      }

      recorder.stop();
      const blob = await donePromise;
      const dateTag = new Date(run.created_at).toISOString().slice(0, 10);
      const fileName = `run-${dateTag}.${ext}`;
      const file = new File([blob], fileName, { type: mimeType });

      if (
        typeof navigator !== "undefined" &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({ files: [file], title: run.title || "Ground Run" });
          return;
        } catch {
          // Fallback to direct download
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
    } catch {
      await handleShare();
    } finally {
      setExportingVideo(false);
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
        {/* Hero Header: Side-by-side Red Distance + Green Timing */}
        <div className="pt-1">
          <p className="text-xs font-medium text-slate-400">{dateRangeLabel}</p>
          <div className="flex items-baseline gap-4 mt-1">
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-red-500">
              {formatDistance(run.distance_meters)}
            </h2>
            <span className="text-3xl sm:text-4xl font-black tracking-tight text-emerald-400 tabular-nums">
              {formatDuration(run.duration_seconds)}
            </span>
          </div>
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

              const handleExportVideo = async () => {
    if (exportingVideo) return;
    if (typeof document === "undefined" || typeof MediaRecorder === "undefined") {
      await handleShare();
      return;
    }

    setExportingVideo(true);
    try {
      const width = 720;
      const height = 1280;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        await handleShare();
        return;
      }

      const mimeType = MediaRecorder.isTypeSupported("video/mp4")
        ? "video/mp4"
        : MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const ext = mimeType.includes("mp4") ? "mp4" : "webm";

      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
      });

      // Precompute route projection into canvas
      const pts = routePoints.length > 0 ? routePoints : [{ lat: 0, lng: 0, timestamp: 0, accuracy: 5, speedKmh: 0 }];
      const lats = pts.map((p) => p.lat);
      const lngs = pts.map((p) => p.lng);
      const minLat = Math.min(...lats);
      const maxLat = Math.max(...lats);
      const minLng = Math.min(...lngs);
      const maxLng = Math.max(...lngs);
      const pad = 120;
      const drawW = width - pad * 2;
      const drawH = height - 420;
      const latSpan = Math.max(maxLat - minLat, 0.0005);
      const lngSpan = Math.max(maxLng - minLng, 0.0005);

      const project = (lat: number, lng: number) => ({
        x: pad + ((lng - minLng) / lngSpan) * drawW,
        y: 340 + (1 - (lat - minLat) / latSpan) * drawH,
      });

      recorder.start();
      const totalFrames = 120; // ~4s at 30fps

      for (let frame = 1; frame <= totalFrames; frame++) {
        // Dark satellite-style background
        ctx.fillStyle = "#070b14";
        ctx.fillRect(0, 0, width, height);

        // Subtle terrain grid
        ctx.strokeStyle = "rgba(255,255,255,0.05)";
        ctx.lineWidth = 1;
        for (let gx = 0; gx < width; gx += 60) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, height);
          ctx.stroke();
        }
        for (let gy = 0; gy < height; gy += 60) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(width, gy);
          ctx.stroke();
        }

        // Draw animated route polyline
        const count = Math.max(1, Math.round((frame / totalFrames) * pts.length));
        if (count >= 2) {
          ctx.save();
          ctx.strokeStyle = "#00E5FF";
          ctx.lineWidth = 8;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.shadowColor = "rgba(0, 229, 255, 0.7)";
          ctx.shadowBlur = 16;
          ctx.beginPath();
          const p0 = project(pts[0].lat, pts[0].lng);
          ctx.moveTo(p0.x, p0.y);
          for (let i = 1; i < count; i++) {
            const pi = project(pts[i].lat, pts[i].lng);
            ctx.lineTo(pi.x, pi.y);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Start marker (green)
        const startPt = project(pts[0].lat, pts[0].lng);
        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.arc(startPt.x, startPt.y, 12, 0, Math.PI * 2);
        ctx.fill();

        // Current / Leading moving head dot (red with crisp white border & glow)
        const endPt = project(pts[count - 1].lat, pts[count - 1].lng);
        ctx.save();
        ctx.shadowColor = "rgba(239, 68, 68, 0.85)";
        ctx.shadowBlur = 14;
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(endPt.x, endPt.y, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();

        // Top-left bold color-coded stats overlay (button-free)
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.92)";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#ef4444";
        ctx.font = "900 64px sans-serif";
        ctx.fillText(formatDistance(run.distance_meters), 44, 108);

        ctx.font = "800 28px sans-serif";
        ctx.fillStyle = "#22c55e";
        ctx.fillText(`Moving Time: ${formatDuration(run.duration_seconds)}`, 44, 162);
        ctx.fillStyle = "#facc15";
        ctx.fillText(`Pace (min/km): ${run.avg_pace.replace(" min/km", "")}`, 44, 202);
        ctx.fillStyle = "#38bdf8";
        ctx.fillText(`Max Speed: ${maxSpeedKmh} km/h`, 44, 242);
        ctx.fillStyle = "#fb923c";
        ctx.fillText(`Kcal: ${calories}`, 44, 282);
        ctx.restore();

        await new Promise((r) => setTimeout(r, 33));
      }

      recorder.stop();
      const blob = await donePromise;
      const dateTag = new Date(run.created_at).toISOString().slice(0, 10);
      const fileName = `run-${dateTag}.${ext}`;
      const file = new File([blob], fileName, { type: mimeType });

      if (
        typeof navigator !== "undefined" &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({ files: [file], title: run.title || "Ground Run" });
          return;
        } catch {
          // Fallback to direct download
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
    } catch {
      await handleShare();
    } finally {
      setExportingVideo(false);
    }
  };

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
                  <span className="shrink-0 text-base sm:text-lg font-extrabold tracking-tight text-white tabular-nums">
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

              <div className="space-y-1 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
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
                  className="absolute bottom-24 inset-x-6 z-20 flex items-center gap-3 bg-black/60 backdrop-blur-md rounded-full px-4 py-2 border border-white/15"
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

            {/* Bottom Green SAVE & SHARE Pill Button */}
            <div
              className="absolute bottom-6 inset-x-6 z-10 flex justify-center"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={handleExportVideo}
                disabled={exportingVideo}
                className="w-full max-w-[280px] py-3.5 px-6 rounded-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-75 text-slate-950 font-extrabold text-sm tracking-wide shadow-[0_0_24px_rgba(16,185,129,0.5)] active:scale-95 transition-transform duration-75 touch-manipulation cursor-pointer flex items-center justify-center gap-2"
              >
                {exportingVideo ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating clean video...
                  </>
                ) : copied ? (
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
