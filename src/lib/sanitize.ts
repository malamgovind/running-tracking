import type { RoutePoint } from "@/types/run";

/**
 * Strips angle brackets, trims whitespace, and caps length to 50 chars.
 */
export function sanitizeName(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "";
  return raw.replace(/[<>]/g, "").trim().slice(0, 50);
}

/**
 * Allows only https:// URLs or safe raster data:image/(png|jpeg|jpg|webp);base64, strings.
 * Strictly blocks data:image/svg+xml, javascript:, and non-image data: payloads.
 */
export function sanitizeAvatarUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();

  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }

  if (!trimmed.startsWith("https://")) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Validates and clamps GPS route coordinates and speeds.
 */
export function sanitizeRoutePoints(points: RoutePoint[]): RoutePoint[] {
  return points
    .filter(
      (p) =>
        Number.isFinite(p.lat) &&
        Number.isFinite(p.lng) &&
        p.lat >= -90 &&
        p.lat <= 90 &&
        p.lng >= -180 &&
        p.lng <= 180
    )
    .map((p) => ({
      ...p,
      accuracy: Math.max(0, Math.min(Number.isFinite(p.accuracy) ? p.accuracy : 0, 1000)),
      speedKmh: Math.max(0, Math.min(Number.isFinite(p.speedKmh) ? p.speedKmh : 0, 50)),
    }));
}
