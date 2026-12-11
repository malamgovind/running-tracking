import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunRecord } from "@/types/run";

function isSchemaColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const msg = (error.message || "").toLowerCase();
  return msg.includes("column") || msg.includes("schema cache");
}

function isSameRun(
  a: Pick<RunRecord, "created_at" | "distance_meters" | "duration_seconds">,
  b: Pick<RunRecord, "created_at" | "distance_meters" | "duration_seconds">
): boolean {
  if (a.created_at && b.created_at && a.created_at === b.created_at) {
    return true;
  }
  return (
    Math.abs((a.distance_meters ?? 0) - (b.distance_meters ?? 0)) < 0.5 &&
    Math.abs((a.duration_seconds ?? 0) - (b.duration_seconds ?? 0)) <= 1 &&
    Boolean(a.created_at && b.created_at) &&
    Math.abs(new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) < 5000
  );
}

export async function insertRunColumnSafe(
  supabase: SupabaseClient,
  userId: string,
  run: RunRecord
): Promise<boolean> {
  const fullPayload = {
    user_id: userId,
    title: run.title,
    distance_meters: run.distance_meters,
    duration_seconds: run.duration_seconds,
    avg_pace: run.avg_pace,
    max_speed_kmh: run.max_speed_kmh,
    route_coordinates: run.route_coordinates ?? [],
    route_points: run.route_points ?? run.route_coordinates ?? [],
    splits: run.splits ?? [],
    gps_stats: run.gps_stats,
    created_at: run.created_at,
  };

  const { error: fullError } = await supabase.from("runs").insert(fullPayload);
  if (!fullError) return true;

  if (!isSchemaColumnError(fullError)) {
    console.error("[runSync] Failed to insert run:", fullError);
    return false;
  }

  // Retry without newer optional columns (splits, route_points)
  const midPayload = {
    user_id: userId,
    title: run.title,
    distance_meters: run.distance_meters,
    duration_seconds: run.duration_seconds,
    avg_pace: run.avg_pace,
    max_speed_kmh: run.max_speed_kmh,
    route_coordinates: run.route_coordinates ?? [],
    gps_stats: run.gps_stats,
    created_at: run.created_at,
  };

  const { error: midError } = await supabase.from("runs").insert(midPayload);
  if (!midError) return true;

  if (!isSchemaColumnError(midError)) {
    console.error("[runSync] Failed to insert run (mid fallback):", midError);
    return false;
  }

  // Final fallback: minimal core columns only
  const corePayload = {
    user_id: userId,
    distance_meters: run.distance_meters,
    duration_seconds: run.duration_seconds,
    created_at: run.created_at,
  };

  const { error: coreError } = await supabase.from("runs").insert(corePayload);
  if (!coreError) return true;

  console.error("[runSync] Failed to insert run (core fallback):", coreError);
  return false;
}

export function getLocalUnsyncedRuns(userId: string): RunRecord[] {
  if (typeof window === "undefined") return [];
  const keys = [
    `rt_unsynced_runs_${userId}`,
    `rt_runs_${userId}`,
    `ground_runner_runs_${userId}`,
  ];
  const collected: RunRecord[] = [];
  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as RunRecord[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!collected.some((existing) => isSameRun(existing, item))) {
            collected.push(item);
          }
        }
      }
    } catch {
      // Ignore malformed localStorage entries
    }
  }
  return collected;
}

export function saveUnsyncedRun(userId: string, run: RunRecord): void {
  if (typeof window === "undefined") return;
  try {
    const key = `rt_unsynced_runs_${userId}`;
    const raw = localStorage.getItem(key);
    const existing = raw ? (JSON.parse(raw) as RunRecord[]) : [];
    const updated = [run, ...existing.filter((r) => !isSameRun(r, run))];
    localStorage.setItem(key, JSON.stringify(updated));
  } catch {
    // Ignore localStorage quota errors
  }
}

export async function syncUnsyncedRuns(
  supabase: SupabaseClient,
  userId: string
): Promise<RunRecord[]> {
  const localRuns = getLocalUnsyncedRuns(userId);
  if (localRuns.length === 0) return [];

  const { data: cloudRuns, error } = await supabase
    .from("runs")
    .select("created_at, distance_meters, duration_seconds")
    .eq("user_id", userId);

  if (error) {
    console.error("[runSync] Failed to fetch cloud runs for sync:", error);
    return localRuns;
  }

  const remainingUnsynced: RunRecord[] = [];
  for (const localRun of localRuns) {
    const alreadyInCloud = (cloudRuns ?? []).some((c) => isSameRun(c, localRun));
    if (alreadyInCloud) continue;

    const ok = await insertRunColumnSafe(supabase, userId, localRun);
    if (!ok) {
      remainingUnsynced.push(localRun);
    }
  }

  // Clean up synced entries from localStorage
  if (typeof window !== "undefined") {
    try {
      if (remainingUnsynced.length > 0) {
        localStorage.setItem(
          `rt_unsynced_runs_${userId}`,
          JSON.stringify(remainingUnsynced)
        );
      } else {
        localStorage.removeItem(`rt_unsynced_runs_${userId}`);
      }
      localStorage.removeItem(`rt_runs_${userId}`);
      localStorage.removeItem(`ground_runner_runs_${userId}`);
    } catch {
      // Ignore localStorage errors
    }
  }

  return remainingUnsynced;
}
