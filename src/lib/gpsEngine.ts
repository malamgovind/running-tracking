import type { GpsStats, RoutePoint } from "@/types/run";

export type SignalStatus = "LOCKED" | "FAIR" | "WEAK" | "SEARCHING";

export interface GpsDiagnostics {
  accuracyMeters: number | null;
  signalStatus: SignalStatus;
  acceptedPoints: number;
  rejectedDriftPoints: number;
  rejectedAccuracyPoints: number;
  rejectedSpikePoints: number;
  currentSpeedKmh: number;
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  totalDistanceMeters: number;
}

const MAX_ACCURACY_METERS = 12;
const MIN_DRIFT_METERS = 1.2;
const MAX_SPEED_MPS = 10.5; // ~38 km/h
const EMA_ALPHA = 0.35; // Smoothing factor for ground turns & curves

/**
 * Haversine distance between two coordinates in meters.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function getSignalStatus(accuracy: number | null): SignalStatus {
  if (accuracy === null) return "SEARCHING";
  if (accuracy <= 8) return "LOCKED";
  if (accuracy <= 12) return "FAIR";
  return "WEAK";
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} mtr`;
  }
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatPaceFromSpeedKmh(speedKmh: number): string {
  const speedMps = speedKmh / 3.6;
  if (!Number.isFinite(speedMps) || speedMps < 0.25) return "--:--";
  const secPerKm = Math.min(Math.round(1000 / speedMps), 3599);
  const mins = Math.floor(secPerKm / 60);
  const secs = secPerKm % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatEst5Km(avgSpeedKmh: number): string {
  const speedMps = avgSpeedKmh / 3.6;
  if (!Number.isFinite(speedMps) || speedMps < 0.25) return "--:--";
  const secFor5Km = Math.min(Math.round(5000 / speedMps), 35999);
  const mins = Math.floor(secFor5Km / 60);
  const secs = secFor5Km % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export function formatPace(distanceMeters: number, durationSeconds: number): string {
  if (distanceMeters < 10 || durationSeconds <= 0) return "--:--";
  const km = distanceMeters / 1000;
  const paceSecondsPerKm = durationSeconds / km;
  if (!Number.isFinite(paceSecondsPerKm) || paceSecondsPerKm > 3600) {
    return "--:--";
  }
  const mins = Math.floor(paceSecondsPerKm / 60);
  const secs = Math.floor(paceSecondsPerKm % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

/**
 * 3-Layer Zero-Drift GPS Engine for open grounds, fields, and roads.
 */
export class ZeroDriftGpsEngine {
  private lastAccepted: RoutePoint | null = null;
  private emaLat: number | null = null;
  private emaLng: number | null = null;
  private totalDistanceMeters = 0;
  private maxSpeedKmh = 0;
  private currentSpeedKmh = 0;
  private acceptedPoints = 0;
  private rejectedDriftPoints = 0;
  private rejectedAccuracyPoints = 0;
  private rejectedSpikePoints = 0;
  private accuracySum = 0;
  private lastAccuracy: number | null = null;
  private isRecording = false;
  private points: RoutePoint[] = [];

  public reset(): void {
    this.lastAccepted = null;
    this.emaLat = null;
    this.emaLng = null;
    this.totalDistanceMeters = 0;
    this.maxSpeedKmh = 0;
    this.currentSpeedKmh = 0;
    this.acceptedPoints = 0;
    this.rejectedDriftPoints = 0;
    this.rejectedAccuracyPoints = 0;
    this.rejectedSpikePoints = 0;
    this.accuracySum = 0;
    this.points = [];
  }

  public setRecording(recording: boolean): void {
    this.isRecording = recording;
  }

  public processPosition(position: GeolocationPosition): {
    accepted: boolean;
    point: RoutePoint | null;
    rawLocation: { lat: number; lng: number; accuracy: number };
    diagnostics: GpsDiagnostics;
  } {
    const { latitude, longitude, accuracy, speed } = position.coords;
    const timestamp = position.timestamp || Date.now();
    this.lastAccuracy = accuracy;

    const rawLocation = { lat: latitude, lng: longitude, accuracy };

    // Layer 1: Accuracy Gate (> 12m rejected)
    if (accuracy > MAX_ACCURACY_METERS) {
      if (this.isRecording) {
        this.rejectedAccuracyPoints += 1;
        this.rejectedDriftPoints += 1;
      }
      return {
        accepted: false,
        point: null,
        rawLocation,
        diagnostics: this.getDiagnostics(0),
      };
    }

    // If not actively recording a run, just update live location without accumulating route
    if (!this.isRecording) {
      return {
        accepted: true,
        point: {
          lat: latitude,
          lng: longitude,
          timestamp,
          accuracy,
          speedKmh: speed && speed > 0 ? speed * 3.6 : 0,
        },
        rawLocation,
        diagnostics: this.getDiagnostics(0),
      };
    }

    // First valid point of the run
    if (!this.lastAccepted) {
      this.emaLat = latitude;
      this.emaLng = longitude;
      const firstPoint: RoutePoint = {
        lat: latitude,
        lng: longitude,
        timestamp,
        accuracy,
        speedKmh: 0,
      };
      this.lastAccepted = firstPoint;
      this.points.push(firstPoint);
      this.acceptedPoints += 1;
      this.accuracySum += accuracy;

      return {
        accepted: true,
        point: firstPoint,
        rawLocation,
        diagnostics: this.getDiagnostics(0),
      };
    }

    // Layer 2: Dead-Zone & Spike Gate
    const dtSeconds = Math.max((timestamp - this.lastAccepted.timestamp) / 1000, 0.5);
    const rawDist = haversineMeters(
      this.lastAccepted.lat,
      this.lastAccepted.lng,
      latitude,
      longitude
    );

    // Stationary drift < 1.2m
    if (rawDist < MIN_DRIFT_METERS) {
      this.rejectedDriftPoints += 1;
      this.currentSpeedKmh = 0;
      return {
        accepted: false,
        point: null,
        rawLocation,
        diagnostics: this.getDiagnostics(0),
      };
    }

    const impliedSpeedMps = rawDist / dtSeconds;
    // Impossible jump > 38 km/h (10.5 m/s)
    if (impliedSpeedMps > MAX_SPEED_MPS) {
      this.rejectedSpikePoints += 1;
      this.rejectedDriftPoints += 1;
      return {
        accepted: false,
        point: null,
        rawLocation,
        diagnostics: this.getDiagnostics(0),
      };
    }

    // Layer 3: Exponential Moving Average (EMA) smoothing
    this.emaLat =
      this.emaLat === null
        ? latitude
        : EMA_ALPHA * latitude + (1 - EMA_ALPHA) * this.emaLat;
    this.emaLng =
      this.emaLng === null
        ? longitude
        : EMA_ALPHA * longitude + (1 - EMA_ALPHA) * this.emaLng;

    const smoothedDist = haversineMeters(
      this.lastAccepted.lat,
      this.lastAccepted.lng,
      this.emaLat,
      this.emaLng
    );

    const speedKmh =
      speed !== null && speed >= 0
        ? speed * 3.6
        : (smoothedDist / dtSeconds) * 3.6;

    this.currentSpeedKmh = Math.min(speedKmh, 38);
    if (this.currentSpeedKmh > this.maxSpeedKmh) {
      this.maxSpeedKmh = this.currentSpeedKmh;
    }

    this.totalDistanceMeters += smoothedDist;
    this.acceptedPoints += 1;
    this.accuracySum += accuracy;

    const acceptedPoint: RoutePoint = {
      lat: this.emaLat,
      lng: this.emaLng,
      timestamp,
      accuracy,
      speedKmh: this.currentSpeedKmh,
    };

    this.lastAccepted = acceptedPoint;
    this.points.push(acceptedPoint);

    return {
      accepted: true,
      point: acceptedPoint,
      rawLocation,
      diagnostics: this.getDiagnostics(0),
    };
  }

  public getDiagnostics(elapsedSeconds: number): GpsDiagnostics {
    const avgSpeedKmh =
      elapsedSeconds > 0
        ? (this.totalDistanceMeters / 1000) / (elapsedSeconds / 3600)
        : 0;

    return {
      accuracyMeters: this.lastAccuracy,
      signalStatus: getSignalStatus(this.lastAccuracy),
      acceptedPoints: this.acceptedPoints,
      rejectedDriftPoints: this.rejectedDriftPoints,
      rejectedAccuracyPoints: this.rejectedAccuracyPoints,
      rejectedSpikePoints: this.rejectedSpikePoints,
      currentSpeedKmh: this.currentSpeedKmh,
      maxSpeedKmh: this.maxSpeedKmh,
      avgSpeedKmh,
      totalDistanceMeters: this.totalDistanceMeters,
    };
  }

  public getPoints(): RoutePoint[] {
    return [...this.points];
  }

  public getGpsStats(): GpsStats {
    return {
      acceptedPoints: this.acceptedPoints,
      rejectedDriftPoints: this.rejectedDriftPoints,
      rejectedAccuracyPoints: this.rejectedAccuracyPoints,
      rejectedSpikePoints: this.rejectedSpikePoints,
      avgAccuracyMeters:
        this.acceptedPoints > 0
          ? Number((this.accuracySum / this.acceptedPoints).toFixed(1))
          : 0,
    };
  }
}
