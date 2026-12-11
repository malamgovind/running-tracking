import type { RoutePoint, RunSplit } from "@/types/run";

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

export function formatMPerMinToMinPerKm(mPerMin: number): string {
  if (!Number.isFinite(mPerMin) || mPerMin <= 0.5) {
    return "--:--";
  }
  const secPerKm = Math.round((1000 / mPerMin) * 60);
  if (secPerKm <= 0 || secPerKm > 3599) {
    return "--:--";
  }
  const mins = Math.floor(secPerKm / 60);
  const secs = secPerKm % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatSplitPace(durationSec: number, distanceKm: number): {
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

export function computeKilometerSplits(
  routePoints: RoutePoint[] | undefined,
  totalDistanceMeters: number,
  totalDurationSec: number
): RunSplit[] {
  const safeDist = Math.max(0, totalDistanceMeters);
  const safeDur = Math.max(0, totalDurationSec);

  if (safeDist <= 0) {
    return [
      {
        segmentLabel: "0 - 0 mtr",
        distanceKm: 0,
        durationSec: safeDur,
        paceFormatted: "--:--",
        paceSecPerKm: 0,
      },
    ];
  }

  if (safeDist < 1000) {
    const distKm = safeDist / 1000;
    const { paceFormatted, paceSecPerKm } = formatSplitPace(safeDur, distKm);
    return [
      {
        segmentLabel: `${Math.round(safeDist)} mtr`,
        distanceKm: Number(distKm.toFixed(3)),
        durationSec: safeDur,
        paceFormatted,
        paceSecPerKm,
      },
    ];
  }

  // Try granular routePoints with timestamps
  const validPoints = (routePoints ?? []).filter(
    (p) =>
      typeof p.lat === "number" &&
      typeof p.lng === "number" &&
      typeof p.timestamp === "number" &&
      p.timestamp > 0
  );

  if (validPoints.length >= 2) {
    const splits: RunSplit[] = [];
    let cumDist = 0;
    let nextMilestone = 1000;
    let lastMilestoneTime = validPoints[0].timestamp;

    for (let i = 1; i < validPoints.length; i++) {
      const prev = validPoints[i - 1];
      const curr = validPoints[i];
      const stepDist = haversineMeters(prev.lat, prev.lng, curr.lat, curr.lng);
      const stepTimeMs = Math.max(0, curr.timestamp - prev.timestamp);

      if (stepDist <= 0) continue;

      while (cumDist + stepDist >= nextMilestone) {
        const needed = nextMilestone - cumDist;
        const fraction = needed / stepDist;
        const crossingTime = prev.timestamp + stepTimeMs * fraction;
        const segDurationSec = Math.max(1, Math.round((crossingTime - lastMilestoneTime) / 1000));
        const kmIdx = splits.length;
        const { paceFormatted, paceSecPerKm } = formatSplitPace(segDurationSec, 1);

        splits.push({
          segmentLabel: `${kmIdx + 1} km`,
          distanceKm: 1,
          durationSec: segDurationSec,
          paceFormatted,
          paceSecPerKm,
        });

        lastMilestoneTime = crossingTime;
        nextMilestone += 1000;
      }

      cumDist += stepDist;
    }

    const effectiveTotalDist = Math.max(cumDist, safeDist);
    const completedMeters = splits.length * 1000;
    const remMeters = Math.round(effectiveTotalDist - completedMeters);

    if (remMeters > 0) {
      const remKm = remMeters / 1000;
      const lastPointTime = validPoints[validPoints.length - 1].timestamp;
      const remDurSec = Math.max(1, Math.round((lastPointTime - lastMilestoneTime) / 1000));
      const { paceFormatted, paceSecPerKm } = formatSplitPace(remDurSec, remKm);

      splits.push({
        segmentLabel: `${remMeters} mtr`,
        distanceKm: Number(remKm.toFixed(2)),
        durationSec: remDurSec,
        paceFormatted,
        paceSecPerKm,
      });
    }

    if (splits.length > 0) {
      return splits;
    }
  }

  // Fallback for legacy runs without granular timestamps: slice totalDistanceMeters into 1000m chunks
  const splits: RunSplit[] = [];
  const fullKmCount = Math.floor(safeDist / 1000);
  const avgSecPerMeter = safeDur / safeDist;

  for (let i = 0; i < fullKmCount; i++) {
    const segDur = Math.max(1, Math.round(1000 * avgSecPerMeter));
    const { paceFormatted, paceSecPerKm } = formatSplitPace(segDur, 1);
    splits.push({
      segmentLabel: `${i + 1} km`,
      distanceKm: 1,
      durationSec: segDur,
      paceFormatted,
      paceSecPerKm,
    });
  }

  const remMeters = Math.round(safeDist - fullKmCount * 1000);
  if (remMeters > 0) {
    const remKm = remMeters / 1000;
    const remDur = Math.max(1, Math.round(remMeters * avgSecPerMeter));
    const { paceFormatted, paceSecPerKm } = formatSplitPace(remDur, remKm);
    splits.push({
      segmentLabel: `${remMeters} mtr`,
      distanceKm: Number(remKm.toFixed(2)),
      durationSec: remDur,
      paceFormatted,
      paceSecPerKm,
    });
  }

  return splits;
}
