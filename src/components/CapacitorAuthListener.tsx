"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import { createClient } from "@/lib/supabase/client";

export default function CapacitorAuthListener() {
  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let removeListener: (() => void) | undefined;

    void (async () => {
      try {
        const [{ App }, { Browser }] = await Promise.all([
          import("@capacitor/app"),
          import("@capacitor/browser"),
        ]);

        const handle = await App.addListener("appUrlOpen", async ({ url }) => {
          if (!url || !url.startsWith("com.malamgovind.runningtracking://auth/callback")) {
            return;
          }

          await Browser.close().catch(() => {});

          try {
            const parsed = new URL(url);
            const code = parsed.searchParams.get("code");
            if (code) {
              const { error } = await supabase.auth.exchangeCodeForSession(code);
              if (!error) {
                router.replace("/");
              }
              return;
            }

            const hash = parsed.hash.startsWith("#")
              ? parsed.hash.slice(1)
              : parsed.hash;
            if (hash) {
              const hashParams = new URLSearchParams(hash);
              const accessToken = hashParams.get("access_token");
              const refreshToken = hashParams.get("refresh_token");
              if (accessToken && refreshToken) {
                const { error } = await supabase.auth.setSession({
                  access_token: accessToken,
                  refresh_token: refreshToken,
                });
                if (!error) {
                  router.replace("/");
                }
              }
            }
          } catch {
            // Ignore malformed callback URLs
          }
        });

        removeListener = () => {
          void handle.remove();
        };
      } catch {
        // Ignore if Capacitor App/Browser plugins are unavailable
      }
    })();

    return () => {
      removeListener?.();
    };
  }, [router, supabase]);

  return null;
}
