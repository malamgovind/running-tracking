"use client";

import React, { useEffect, useRef, useState } from "react";
import type mapboxgl from "mapbox-gl";
import "mapbox-gl/dist/mapbox-gl.css";
import { Crosshair, Satellite } from "lucide-react";
import type { RoutePoint } from "@/types/run";

interface RunMapProps {
  routePoints: RoutePoint[];
  currentLocation?: { lat: number; lng: number } | null;
  showStopPin?: boolean;
  fitBoundsToRoute?: boolean;
  interactive?: boolean;
  className?: string;
}

const SATELLITE_STYLE: mapboxgl.StyleSpecification = {
  version: 8,
  sources: {
    "esri-world-imagery": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: "Esri World Imagery",
    },
    "esri-transportation": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
    },
    "esri-labels": {
      type: "raster",
      tiles: [
        "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: "esri-world-imagery-layer",
      type: "raster",
      source: "esri-world-imagery",
      minzoom: 0,
      maxzoom: 22,
    },
    {
      id: "esri-transportation-layer",
      type: "raster",
      source: "esri-transportation",
      minzoom: 0,
      maxzoom: 22,
    },
    {
      id: "esri-labels-layer",
      type: "raster",
      source: "esri-labels",
      minzoom: 0,
      maxzoom: 22,
    },
  ],
};

const ROUTE_SOURCE_ID = "run-route-source";
const ROUTE_GLOW_LAYER_ID = "run-route-glow";
const ROUTE_LINE_LAYER_ID = "run-route-line";

function RunMap({
  routePoints,
  currentLocation = null,
  showStopPin = false,
  fitBoundsToRoute = false,
  interactive = true,
  className = "w-full h-full",
}: RunMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);
  const mapboxModuleRef = useRef<typeof mapboxgl | null>(null);
  const liveMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const startMarkerRef = useRef<mapboxgl.Marker | null>(null);
  const stopMarkerRef = useRef<mapboxgl.Marker | null>(null);

  const [mapReady, setMapReady] = useState(false);
  const [followUser, setFollowUser] = useState(true);
  const followUserRef = useRef(true);
  const hasCenteredRef = useRef(false);
  const latestLocationRef = useRef<{ lat: number; lng: number } | null>(
    currentLocation
  );

  useEffect(() => {
    latestLocationRef.current = currentLocation;
  }, [currentLocation]);

  const setFollow = (value: boolean) => {
    followUserRef.current = value;
    setFollowUser(value);
  };

  const syncUserMarkerOnMap = (
    map: mapboxgl.Map,
    mb: typeof mapboxgl,
    loc: { lat: number; lng: number } | null
  ) => {
    if (!loc) return;

    if (!liveMarkerRef.current) {
      const wrapper = document.createElement("div");
      wrapper.className = "relative flex items-center justify-center w-6 h-6";

      const pulse = document.createElement("span");
      pulse.className =
        "absolute inline-flex h-full w-full rounded-full bg-[#00E5FF] opacity-60 animate-ping";

      const dot = document.createElement("span");
      dot.className =
        "relative inline-flex rounded-full h-3.5 w-3.5 bg-[#00E5FF] border-2 border-white shadow-[0_0_12px_#00E5FF]";

      wrapper.appendChild(pulse);
      wrapper.appendChild(dot);

      liveMarkerRef.current = new mb.Marker({ element: wrapper })
        .setLngLat([loc.lng, loc.lat])
        .addTo(map);
    } else {
      liveMarkerRef.current.setLngLat([loc.lng, loc.lat]);
    }

    if (!fitBoundsToRoute) {
      if (!hasCenteredRef.current) {
        map.jumpTo({ center: [loc.lng, loc.lat], zoom: 17 });
        hasCenteredRef.current = true;
      } else if (followUserRef.current) {
        map.easeTo({
          center: [loc.lng, loc.lat],
          duration: 500,
        });
      }
    }
  };

  // Initialize Mapbox GL JS on client only
  useEffect(() => {
    let isMounted = true;
    let resizeObserver: ResizeObserver | null = null;

    async function initMap() {
      if (!containerRef.current || mapRef.current) return;

      const mb = (await import("mapbox-gl")).default;
      if (!isMounted || !containerRef.current) return;

      mapboxModuleRef.current = mb;
      mb.accessToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || "";

      const initialCenter: [number, number] = currentLocation
        ? [currentLocation.lng, currentLocation.lat]
        : routePoints.length > 0
          ? [routePoints[0].lng, routePoints[0].lat]
          : [77.209, 28.6139];

      const map = new mb.Map({
        container: containerRef.current,
        style: SATELLITE_STYLE,
        center: initialCenter,
        zoom: 16,
        maxZoom: 21,
        projection: "mercator",
        preserveDrawingBuffer: true,
        interactive,
        dragPan: interactive,
        scrollZoom: interactive,
        touchZoomRotate: interactive,
        dragRotate: interactive,
        doubleClickZoom: interactive,
        pitchWithRotate: interactive,
        touchPitch: interactive,
        attributionControl: false,
      });

      if (interactive) {
        map.addControl(
          new mb.NavigationControl({ showCompass: true, showZoom: true }),
          "top-right"
        );
      }

      const stopFollowing = () => {
        if (followUserRef.current) {
          setFollow(false);
        }
      };

      map.on("dragstart", stopFollowing);
      map.on("zoomstart", stopFollowing);
      map.on("rotatestart", stopFollowing);
      map.on("touchstart", stopFollowing);

      map.on("style.load", () => {
        if (!isMounted) return;
        try {
          map.setFog({});
        } catch {
          // Ignore if fog is unsupported in current projection
        }
      });

      map.on("load", () => {
        if (!isMounted) return;
        map.resize();
        setMapReady(true);
        syncUserMarkerOnMap(map, mb, latestLocationRef.current);
      });

      if (typeof ResizeObserver !== "undefined" && containerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          map.resize();
        });
        resizeObserver.observe(containerRef.current);
      }

      mapRef.current = map;
    }

    initMap();

    return () => {
      isMounted = false;
      resizeObserver?.disconnect();
      liveMarkerRef.current?.remove();
      startMarkerRef.current?.remove();
      stopMarkerRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update route polyline & Start/Stop markers
  useEffect(() => {
    const map = mapRef.current;
    const mb = mapboxModuleRef.current;
    if (!map || !mb || !mapReady) return;

    const coordinates = routePoints.map((p) => [p.lng, p.lat]);
    const geojson: GeoJSON.Feature<GeoJSON.LineString> = {
      type: "Feature",
      properties: {},
      geometry: {
        type: "LineString",
        coordinates,
      },
    };

    const existingSource = map.getSource(ROUTE_SOURCE_ID) as
      | mapboxgl.GeoJSONSource
      | undefined;

    if (existingSource) {
      existingSource.setData(geojson);
    } else {
      map.addSource(ROUTE_SOURCE_ID, {
        type: "geojson",
        data: geojson,
      });

      // Outer electric cyan glow
      map.addLayer({
        id: ROUTE_GLOW_LAYER_ID,
        type: "line",
        source: ROUTE_SOURCE_ID,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#00E5FF",
          "line-width": 10,
          "line-opacity": 0.3,
          "line-blur": 4,
        },
      });

      // Core electric cyan-blue route line
      map.addLayer({
        id: ROUTE_LINE_LAYER_ID,
        type: "line",
        source: ROUTE_SOURCE_ID,
        layout: {
          "line-join": "round",
          "line-cap": "round",
        },
        paint: {
          "line-color": "#00E5FF",
          "line-width": 4,
          "line-opacity": 0.95,
        },
      });
    }

    // Start Marker
    if (routePoints.length > 0) {
      const start = routePoints[0];
      if (!startMarkerRef.current) {
        const el = document.createElement("div");
        el.className =
          "flex items-center justify-center w-7 h-7 rounded-full bg-emerald-500 border-2 border-white shadow-lg shadow-emerald-500/50 text-[10px] font-bold text-slate-950";
        el.textContent = "S";
        startMarkerRef.current = new mb.Marker({ element: el })
          .setLngLat([start.lng, start.lat])
          .addTo(map);
      } else {
        startMarkerRef.current.setLngLat([start.lng, start.lat]);
      }
    } else {
      startMarkerRef.current?.remove();
      startMarkerRef.current = null;
    }

    // Stop Marker
    if (showStopPin && routePoints.length > 1) {
      const stop = routePoints[routePoints.length - 1];
      if (!stopMarkerRef.current) {
        const el = document.createElement("div");
        el.className =
          "flex items-center justify-center w-7 h-7 rounded-full bg-rose-500 border-2 border-white shadow-lg shadow-rose-500/50 text-[10px] font-bold text-white";
        el.textContent = "F";
        stopMarkerRef.current = new mb.Marker({ element: el })
          .setLngLat([stop.lng, stop.lat])
          .addTo(map);
      } else {
        stopMarkerRef.current.setLngLat([stop.lng, stop.lat]);
      }
    } else {
      stopMarkerRef.current?.remove();
      stopMarkerRef.current = null;
    }

    // Auto-fit bounds for route preview
    if (fitBoundsToRoute && routePoints.length > 1) {
      const bounds = new mb.LngLatBounds();
      routePoints.forEach((p) => bounds.extend([p.lng, p.lat]));
      map.fitBounds(bounds, { padding: 56, maxZoom: 18, duration: 600 });
    }
  }, [routePoints, mapReady, showStopPin, fitBoundsToRoute]);

  // Update pulsing live GPS location marker without fighting user pan/zoom
  useEffect(() => {
    const map = mapRef.current;
    const mb = mapboxModuleRef.current;
    if (!map || !mb || !mapReady || !currentLocation) return;

    syncUserMarkerOnMap(map, mb, currentLocation);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLocation, mapReady, fitBoundsToRoute]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map || !currentLocation) return;
    setFollow(true);
    map.flyTo({
      center: [currentLocation.lng, currentLocation.lat],
      zoom: 17,
      duration: 700,
    });
  };

  return (
    <div className={`relative z-10 overflow-hidden w-full h-full ${className}`}>
      <div
        ref={containerRef}
        className="w-full h-full relative"
        style={{ touchAction: "none" }}
      />

      {!fitBoundsToRoute && (
        <div className="absolute bottom-3 left-3 z-10 min-h-[40px] inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/20 text-white/90 text-xs font-medium shadow-lg select-none pointer-events-none">
          <Satellite className="w-3.5 h-3.5 text-cyan-300" />
          <span>HD Satellite</span>
        </div>
      )}

      {!fitBoundsToRoute && currentLocation && (
        <button
          type="button"
          onClick={handleRecenter}
          title="Recenter GPS"
          className={`absolute bottom-3 right-3 z-10 min-h-[44px] flex items-center gap-1.5 px-3.5 py-2 rounded-full backdrop-blur-xl border text-xs font-semibold shadow-lg active:scale-[0.98] transition touch-manipulation cursor-pointer select-none ${
            followUser
              ? "bg-slate-950/70 border-[#00E5FF]/50 text-[#00E5FF]"
              : "bg-slate-950/85 border-white/20 text-white hover:border-[#00E5FF]"
          }`}
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>Recenter GPS</span>
        </button>
      )}
    </div>
  );
}

export default React.memo(RunMap);
