"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import { createClient } from "@/lib/supabase/client";
import { Loader2, Eye, EyeOff } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const supabase = createClient();

  const [isSignUp, setIsSignUp] = useState(false);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let active = true;
    const checkNativeSession = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (active && session) {
        router.replace("/");
      }
    };
    void checkNativeSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active && session) {
        router.replace("/");
      }
    });

    const resetLoading = () => setLoading(false);
    document.addEventListener("visibilitychange", resetLoading);

    let resumeRemove: (() => void) | undefined;
    void import("@capacitor/app")
      .then(({ App }) => App.addListener("resume", resetLoading))
      .then((handle) => {
        resumeRemove = () => {
          void handle.remove();
        };
      })
      .catch(() => {});

    return () => {
      active = false;
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", resetLoading);
      resumeRemove?.();
    };
  }, [router, supabase]);

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    if (Capacitor.isNativePlatform()) {
      const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: "com.malamgovind.runningtracking://auth/callback",
          skipBrowserRedirect: true,
        },
      });
      if (oauthError) {
        setError(oauthError.message);
        setLoading(false);
        return;
      }
      if (data?.url) {
        try {
          const { Browser } = await import("@capacitor/browser");
          await Browser.open({ url: data.url });
        } catch {
          window.location.href = data.url;
        }
      }
      return;
    }

    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    if (oauthError) {
      setError(oauthError.message);
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);

    const trimmed = identifier.trim();
    const isEmail = trimmed.includes("@");

    try {
      if (isSignUp) {
        const credentials = isEmail
          ? { email: trimmed, password }
          : { phone: trimmed, password };

        const { data, error: signUpError } =
          await supabase.auth.signUp(credentials);

        if (signUpError) {
          setError(signUpError.message);
        } else if (data.session) {
          window.location.assign("/");
        } else {
          setMessage("Account created! Check your email/phone to confirm, or sign in.");
        }
      } else {
        const credentials = isEmail
          ? { email: trimmed, password }
          : { phone: trimmed, password };

        const { error: signInError } =
          await supabase.auth.signInWithPassword(credentials);

        if (signInError) {
          setError(signInError.message);
        } else {
          window.location.assign("/");
        }
      }
    } catch {
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full h-full flex-1 overflow-hidden relative flex flex-col items-center justify-center bg-[#060B19] text-white p-4">
      {/* Night-Theme Running Wallpaper Background */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="https://images.unsplash.com/photo-1552674605-db6ffd4facb5?auto=format&fit=crop&w=1280&q=70"
        alt=""
        aria-hidden="true"
        loading="eager"
        decoding="async"
        className="pointer-events-none absolute inset-0 z-0 w-full h-full object-cover"
      />
      <div className="pointer-events-none absolute inset-0 z-0 bg-[#060B19]/78 backdrop-blur-[2px]" />

      {/* Ambient satellite-inspired radial glow */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(0,229,255,0.18),_transparent_55%),radial-gradient(circle_at_bottom_right,_rgba(16,185,129,0.12),_transparent_50%)]" />

      <div className="relative z-10 w-full max-w-sm rounded-3xl bg-slate-950/65 backdrop-blur-xl border border-white/15 shadow-2xl p-6 sm:p-8">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-16 h-16 rounded-full overflow-hidden border border-cyan-400/60 shadow-[0_0_18px_rgba(34,211,238,0.45)] bg-black flex items-center justify-center mb-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/mg-logo-sm.webp"
              alt="MG Logo"
              width={64}
              height={64}
              className="w-full h-full object-cover scale-110"
            />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-red-500 drop-shadow-[0_0_8px_rgba(239,68,68,0.35)]">
            Running Tracking
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Zero-Drift GPS Tracking for Grounds &amp; Roads
          </p>
        </div>

        {/* Google OAuth Button */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full min-h-[48px] flex items-center justify-center gap-3 rounded-2xl bg-white text-slate-950 font-semibold py-3 px-4 text-sm hover:bg-slate-100 active:scale-[0.99] transition disabled:opacity-60"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          Continue with Google
        </button>

        <div className="flex items-center gap-3 my-5">
          <div className="h-px flex-1 bg-white/10" />
          <span className="text-[11px] uppercase tracking-wider text-slate-400">
            or
          </span>
          <div className="h-px flex-1 bg-white/10" />
        </div>

        {/* 2-Field Email/Phone + Password Form */}
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <input
            type="text"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Email or Phone (+1234567890)"
            autoComplete="username"
            className="w-full min-h-[48px] rounded-2xl bg-white/5 border border-white/15 px-4 py-3 text-base text-white placeholder:text-slate-400 focus:outline-none focus:border-[#00E5FF] transition"
          />

          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (min 6 chars)"
              autoComplete={isSignUp ? "new-password" : "current-password"}
              className="w-full min-h-[48px] rounded-2xl bg-white/5 border border-white/15 pl-4 pr-12 py-3 text-base text-white placeholder:text-slate-400 focus:outline-none focus:border-[#00E5FF] transition"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white transition"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>

          {error && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {message && (
            <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded-xl px-3 py-2">
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-2xl bg-[#00E5FF] text-slate-950 font-bold py-3 px-4 text-sm shadow-[0_0_24px_rgba(0,229,255,0.35)] hover:bg-[#33ECFF] active:scale-[0.99] transition disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {isSignUp ? "Create Account" : "Sign In"}
          </button>
        </form>

        {/* Instant Toggle */}
        <div className="mt-5 text-center">
          <button
            type="button"
            onClick={() => {
              setIsSignUp((prev) => !prev);
              setError(null);
              setMessage(null);
            }}
            className="text-xs text-slate-300 hover:text-[#00E5FF] transition"
          >
            {isSignUp
              ? "Already have an account? Sign In"
              : "Don't have an account? Sign Up"}
          </button>
        </div>
      </div>
    </div>
  );
}
