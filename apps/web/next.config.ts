import type { NextConfig } from "next";
import { config } from "dotenv";
import { join } from "path";
import { existsSync } from "fs";

// Load .env from the root of the monorepo for build-time operations
const envPath = existsSync(join(process.cwd(), ".env"))
  ? join(process.cwd(), ".env")
  : existsSync(join(process.cwd(), "../../.env"))
    ? join(process.cwd(), "../../.env")
    : join(__dirname, "../../.env");
config({ path: envPath });

const nextConfig: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ["sharp"],
  output: "standalone",
  compress: true,
  experimental: {
    agentUpgrade: "security",
    // Raise body size limit for server actions (admin needs up to 5GB)
    serverActions: {
      bodySizeLimit: "5gb",
    },
    // proxyClientMaxBodySize replaces middlewareClientMaxBodySize to configure max body size for Next.js API route bodies in App Router.
    proxyClientMaxBodySize: "10gb",
    optimizePackageImports: [
      "lucide-react",
      "framer-motion",
      "react-icons",
      "date-fns",
      "recharts",
      "sonner",
      "react-syntax-highlighter",
    ],
  },
  images: {
    deviceSizes: [360, 480, 640, 750, 828, 1080, 1200],
    imageSizes: [32, 48, 64, 96, 128, 256, 384],
    remotePatterns: [
      { protocol: "https", hostname: "**", port: "" },
    ],
    // Block SSRF against private/loopback/metadata IPs & redirect chains in Next.js 16 Image Optimizer
    dangerouslyAllowLocalIP: false,
    maximumRedirects: 0,
    maximumResponseBody: 10_000_000,
    contentDispositionType: "attachment",
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
    // Use WebP format for ultra-fast server Sharp compression (~5ms vs 2000ms AVIF)
    formats: ["image/webp"],
    minimumCacheTTL: 31536000,
  },
  async rewrites() {
    return [
      {
        source: "/og-image.webp",
        destination: "/images/brand/og-image-new.webp",
      },
      {
        source: "/logo-email.webp",
        destination: "/images/brand/logo-email-new.webp",
      },
      {
        source: "/masdika-logo-dark-mode.svg",
        destination: "/images/brand/masdika-logo-dark-mode.svg",
      },
      {
        source: "/masdika-logo-light-mode.svg",
        destination: "/images/brand/masdika-logo-light-mode.svg",
      },
      {
        source: "/forgot-password.webp",
        destination: "/images/auth/forgot-password.webp",
      },
      {
        source: "/:mascot(about|ai-gateway|api-hub|blog|community|contact|event-webinar|file-cdn|herocard1|job-vacancies|kube|list-episodes|looking-glass|managed-apps|managed-db|masdika|object-storage|portofolio|privacy-policy|reseller-api|series|services|skills|sla|term-condition|vps).webp",
        destination: "/images/mascots/:mascot.webp",
      },
    ];
  },
  async headers() {
    return [
      // ── Aggressive static-asset caching (public images, fonts, icons — never /api/*) ──
      {
        source: "/((?!api/).*)\\.(webp|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
      // ── Prevent stale OG preview & favicon caching on Telegram, WhatsApp, & CDNs ──
      {
        source: "/images/brand/og-image.webp",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate, max-age=0" },
          { key: "CDN-Cache-Control", value: "no-store" },
          { key: "Cloudflare-CDN-Cache-Control", value: "no-store" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
      {
        source: "/og-image.webp",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate, max-age=0" },
          { key: "CDN-Cache-Control", value: "no-store" },
          { key: "Cloudflare-CDN-Cache-Control", value: "no-store" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
      {
        source: "/favicon.ico",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
        ],
      },
      // ── Fast-Refresh Edge CDN Caching for Admin-Managed Content (Blog, Series, Events, Vacancies, Community, Portfolio) ──
      // 15s edge cache + 60s SWR: admin edits appear within ~15s while still absorbing L7 GET floods at the CDN edge.
      {
        source: "/:section(blog|series|events|vacancies|community|portfolio|opportunities)",
        headers: [
          { key: "Cache-Control", value: "public, s-maxage=15, stale-while-revalidate=60" },
          { key: "CDN-Cache-Control", value: "public, max-age=15, stale-while-revalidate=60" },
          { key: "Cloudflare-CDN-Cache-Control", value: "public, max-age=15, stale-while-revalidate=60" },
        ],
      },
      {
        source: "/:section(blog|series|events|vacancies|community|portfolio|opportunities)/:slug*",
        headers: [
          { key: "Cache-Control", value: "public, s-maxage=15, stale-while-revalidate=60" },
          { key: "CDN-Cache-Control", value: "public, max-age=15, stale-while-revalidate=60" },
          { key: "Cloudflare-CDN-Cache-Control", value: "public, max-age=15, stale-while-revalidate=60" },
        ],
      },
      // ── Auto-Matched Edge CDN Caching for All Other Public & Future Pages (excludes /api, /dashboard, /admin, auth, /invoice, /_next) ──
      {
        source: "/((?!api(?:/|$)|dashboard(?:/|$)|admin(?:/|$)|login(?:/|$)|register(?:/|$)|forgot-password(?:/|$)|reset-password(?:/|$)|invoice(?:/|$)|_next(?:/|$)|blog(?:/|$)|series(?:/|$)|events(?:/|$)|vacancies(?:/|$)|community(?:/|$)|portfolio(?:/|$)|opportunities(?:/|$))[^.]*)",
        headers: [
          { key: "Cache-Control", value: "public, s-maxage=300, stale-while-revalidate=3600" },
          { key: "CDN-Cache-Control", value: "public, max-age=300, stale-while-revalidate=3600" },
          { key: "Cloudflare-CDN-Cache-Control", value: "public, max-age=300, stale-while-revalidate=3600" },
        ],
      },
      // ── Security + default headers for all other routes ──
      {
        source: "/(.*)",
        headers: [
          // Clickjacking protection
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // MIME sniffing protection
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Referrer info control
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Legacy XSS filter (for older browsers)
          { key: "X-XSS-Protection", value: "1; mode=block" },
          // Feature/Permission policy — deny all risky APIs
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=(), payment=(), usb=(), bluetooth=(), serial=()" },
          // Force HTTPS for 1 year (production only)
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          // Cross-Origin Resource Policy
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          // Cross-Origin Opener Policy — prevents cross-origin window.opener attacks
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          // Content Security Policy
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // Inline scripts needed for Next.js hydration + Framer Motion + Cloudflare Analytics + Turnstile
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://static.cloudflareinsights.com https://challenges.cloudflare.com",
              // Inline styles needed for Tailwind/CSS-in-JS
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              // Google Fonts
              "font-src 'self' https://fonts.gstatic.com data:",
              // Images: self, base64, and all HTTPS sources (for remote images)
              "img-src 'self' data: blob: https:",
              // YouTube iframes + Cloudflare Turnstile
              "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://challenges.cloudflare.com",
              // API, WebSocket, and third-party connections
              "connect-src 'self' https://api.groq.com wss: ws: https: https://cloudflareinsights.com https://challenges.cloudflare.com",
              // Audio/Video: self and blob
              "media-src 'self' blob:",
              // No plugins (Flash etc.)
              "object-src 'none'",
              // Prevent base tag hijacking
              "base-uri 'self'",
              // Restrict form submissions
              "form-action 'self'",
              // Prevent embedding in foreign iframes
              "frame-ancestors 'self' https://challenges.cloudflare.com",
              // Block upgrade insecure requests in production
              "upgrade-insecure-requests",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

const withBundleAnalyzer = process.env.ANALYZE === "true"
  ? require("@next/bundle-analyzer")({ enabled: true })
  : (cfg: NextConfig) => cfg;

export default withBundleAnalyzer(nextConfig);
