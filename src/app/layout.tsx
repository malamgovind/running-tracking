import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import CapacitorAuthListener from "@/components/CapacitorAuthListener";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Running Tracking",
  description: "High-precision GPS running tracker for open grounds, fields, and roads.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Running Tracking",
  },
  icons: {
    icon: "/mg-logo.webp",
    apple: "/mg-logo.webp",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  minimumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#060B19",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased bg-[#03050a] overflow-x-hidden`}
    >
      <head>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover"
        />
        <link rel="preconnect" href="https://images.unsplash.com" />
        <link rel="preconnect" href="https://server.arcgisonline.com" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
      </head>
      <body className="w-full h-[100dvh] overflow-hidden bg-[#03050a] text-white flex justify-center items-center">
        <div className="phone-app-shell mx-auto overflow-hidden relative flex flex-col bg-[#070b14]">
          <CapacitorAuthListener />
          {children}
        </div>
        <script
          dangerouslySetInnerHTML={{
            __html: `if('serviceWorker'in navigator){window.addEventListener('load',()=>{navigator.serviceWorker.register('/sw.js').catch(()=>{});});}`,
          }}
        />
      </body>
    </html>
  );
}
