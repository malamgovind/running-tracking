export interface RoutePoint {
  lat: number;
  lng: number;
  timestamp: number;
  accuracy: number;
  speedKmh: number;
}

export interface GpsStats {
  acceptedPoints: number;
  rejectedDriftPoints: number;
  rejectedAccuracyPoints: number;
  rejectedSpikePoints: number;
  avgAccuracyMeters: number;
}

export interface RunSplit {
  segmentLabel: string;
  distanceKm: number;
  durationSec: number;
  paceFormatted: string;
  paceSecPerKm: number;
}

export interface Checkpoint25Min {
  distance_meters: number;
  avg_pace: string;
  splits: RunSplit[];
}

export interface RunRecord {
  id: string;
  user_id: string;
  title: string;
  distance_meters: number;
  duration_seconds: number;
  avg_pace: string;
  max_speed_kmh: number;
  route_coordinates: RoutePoint[];
  route_points?: RoutePoint[];
  splits?: RunSplit[];
  checkpoint_25min?: Checkpoint25Min;
  gps_stats: GpsStats;
  created_at: string;
}

export interface Profile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  updated_at?: string;
}
