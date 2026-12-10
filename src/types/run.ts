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

export interface RunRecord {
  id: string;
  user_id: string;
  title: string;
  distance_meters: number;
  duration_seconds: number;
  avg_pace: string;
  max_speed_kmh: number;
  route_coordinates: RoutePoint[];
  gps_stats: GpsStats;
  created_at: string;
}

export interface Profile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  updated_at?: string;
}
