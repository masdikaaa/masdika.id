"use client";

import { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/components/ThemeProvider";
import { cn } from "@/lib/utils";
import { MacCodeEditor } from "@/components/ui/MacCodeEditor";
import {
  ChevronLeft,
  ChevronRight,
  Globe,
  GitBranch,
  Cpu,
  HardDrive,
  Check,
  Sparkles,
  RefreshCw,
  Terminal,
  MapPin,
  Lock,
  Boxes,
  Code2,
  AlertTriangle,
  Zap,
  Search,
  X,
  Rocket,
  ShieldCheck,
  Plus,
  Trash2,
  Eye,
  EyeOff,
} from "lucide-react";
import { SiGithub, SiGitlab } from "react-icons/si";
import {
  SiNodedotjs,
  SiPython,
  SiGo,
  SiPhp,
  SiHtml5,
  SiDocker,
  SiLaravel,
  SiNextdotjs,
  SiFastapi,
  SiDjango,
  SiNestjs,
  SiRubyonrails,
  SiRust,
  SiVite,
  SiAstro,
  SiSvelte,
  SiRemix,
  SiWordpress,
} from "react-icons/si";
import { toast } from "sonner";
import { ServiceVoucherInput, type AppliedServiceVoucher } from "@/components/checkout/ServiceVoucherInput";
import { ServiceTermsCheckbox } from "@/components/checkout/ServiceTermsCheckbox";
import { AdminCheckbox } from "@/components/ui/AdminCheckbox";
import { Select } from "@/components/ui/Select";
import {
  OFFICIAL_APP_PLATFORM_PLANS,
  AppPlatformPlan,
} from "@/lib/app-platform-plans";
import { formatRupiah } from "@/lib/billing";

function generateRandomSuffix(): string {
  return Math.random().toString(36).substring(2, 6);
}

function generateAutoSubdomain(appName: string): string {
  const clean = appName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 14);
  const prefix = clean || "web";
  return `${prefix}-${generateRandomSuffix()}`;
}

interface FrameworkItem {
  id: string;
  name: string;
  category: "FULLSTACK" | "BACKEND" | "FRONTEND" | "CUSTOM";
  desc: string;
  icon: any;
  color: string;
  bgColor: string;
  defaultPort: number;
  defaultBuild: string;
  defaultStart: string;
}

const FRAMEWORKS: FrameworkItem[] = [
  {
    id: "DOCKERFILE",
    name: "Native Dockerfile",
    category: "CUSTOM",
    desc: "Build directly from your repository Dockerfile or inline editor (Recommended)",
    icon: SiDocker,
    color: "text-[#2496ED]",
    bgColor: "bg-[#2496ED]/10 border-[#2496ED]/25",
    defaultPort: 80,
    defaultBuild: "",
    defaultStart: "",
  },
  {
    id: "LARAVEL",
    name: "Laravel",
    category: "FULLSTACK",
    desc: "Artisan, Blade, Eloquent, PHP 8.3 (Patched) & Apache mod_rewrite",
    icon: SiLaravel,
    color: "text-[#FF2D20]",
    bgColor: "bg-[#FF2D20]/10 border-[#FF2D20]/25",
    defaultPort: 80,
    defaultBuild: "",
    defaultStart: "",
  },
  {
    id: "NEXTJS",
    name: "Next.js",
    category: "FULLSTACK",
    desc: "App Router, SSR, Server Components & API routes",
    icon: SiNextdotjs,
    color: "text-slate-950 dark:text-white",
    bgColor: "bg-slate-950/10 border-slate-950/20 dark:bg-white/10 dark:border-white/25",
    defaultPort: 3000,
    defaultBuild: "npm run build",
    defaultStart: "npm start",
  },
  {
    id: "NODEJS",
    name: "Node.js (Express)",
    category: "BACKEND",
    desc: "Fast unopinionated REST APIs, Fastify & microservices",
    icon: SiNodedotjs,
    color: "text-[#5FA04E]",
    bgColor: "bg-[#5FA04E]/10 border-[#5FA04E]/25",
    defaultPort: 3000,
    defaultBuild: "npm run build",
    defaultStart: "npm start",
  },
  {
    id: "FASTAPI",
    name: "FastAPI",
    category: "BACKEND",
    desc: "High performance async Python REST APIs with Pydantic",
    icon: SiFastapi,
    color: "text-[#009688]",
    bgColor: "bg-[#009688]/10 border-[#009688]/25",
    defaultPort: 8000,
    defaultBuild: "",
    defaultStart: "uvicorn main:app --host 0.0.0.0 --port 8000",
  },
  {
    id: "DJANGO",
    name: "Django",
    category: "FULLSTACK",
    desc: "Batteries-included full-stack Python web framework",
    icon: SiDjango,
    color: "text-[#44B78B]",
    bgColor: "bg-[#44B78B]/10 border-[#44B78B]/25",
    defaultPort: 8000,
    defaultBuild: "python manage.py collectstatic --noinput",
    defaultStart: "gunicorn wsgi:application --bind 0.0.0.0:8000",
  },
  {
    id: "PYTHON",
    name: "Python (Flask)",
    category: "BACKEND",
    desc: "Flask, Streamlit, automated scrapers & Python scripts",
    icon: SiPython,
    color: "text-[#3776AB]",
    bgColor: "bg-[#3776AB]/10 border-[#3776AB]/25",
    defaultPort: 8000,
    defaultBuild: "",
    defaultStart: "python app.py",
  },
  {
    id: "GOLANG",
    name: "Go (Golang)",
    category: "BACKEND",
    desc: "High concurrency compiled microservices in Gin or Fiber",
    icon: SiGo,
    color: "text-[#00ADD8]",
    bgColor: "bg-[#00ADD8]/10 border-[#00ADD8]/25",
    defaultPort: 8080,
    defaultBuild: "",
    defaultStart: "./server",
  },
  {
    id: "PHP",
    name: "PHP / Apache",
    category: "BACKEND",
    desc: "Hardened PHP 8.3 runtime with Apache rewrite & security headers",
    icon: SiPhp,
    color: "text-[#777BB4]",
    bgColor: "bg-[#777BB4]/10 border-[#777BB4]/25",
    defaultPort: 80,
    defaultBuild: "",
    defaultStart: "",
  },
  {
    id: "NESTJS",
    name: "NestJS",
    category: "BACKEND",
    desc: "Progressive enterprise TypeScript Node.js backend",
    icon: SiNestjs,
    color: "text-[#E0234E]",
    bgColor: "bg-[#E0234E]/10 border-[#E0234E]/25",
    defaultPort: 3000,
    defaultBuild: "npm run build",
    defaultStart: "npm run start:prod",
  },
  {
    id: "RUBY",
    name: "Ruby on Rails",
    category: "FULLSTACK",
    desc: "Convention over configuration full-stack Ruby app",
    icon: SiRubyonrails,
    color: "text-[#CC0000]",
    bgColor: "bg-[#CC0000]/10 border-[#CC0000]/25",
    defaultPort: 3000,
    defaultBuild: "bundle exec rails assets:precompile",
    defaultStart: "bundle exec rails server -b 0.0.0.0 -p 3000",
  },
  {
    id: "RUST",
    name: "Rust (Actix / Axum)",
    category: "BACKEND",
    desc: "Blazing fast memory-safe compiled web services",
    icon: SiRust,
    color: "text-[#B7410E] dark:text-[#DEA584]",
    bgColor: "bg-[#B7410E]/10 border-[#B7410E]/25",
    defaultPort: 8080,
    defaultBuild: "cargo build --release",
    defaultStart: "./server",
  },
  {
    id: "STATIC",
    name: "Static HTML",
    category: "FRONTEND",
    desc: "Pure HTML, CSS, JavaScript served via high-speed Nginx",
    icon: SiHtml5,
    color: "text-[#E34F26]",
    bgColor: "bg-[#E34F26]/10 border-[#E34F26]/25",
    defaultPort: 80,
    defaultBuild: "",
    defaultStart: "",
  },
  {
    id: "VITE",
    name: "Vite (React / Vue)",
    category: "FRONTEND",
    desc: "Ultra-fast frontend SPA build with Nginx reverse proxy",
    icon: SiVite,
    color: "text-[#646CFF]",
    bgColor: "bg-[#646CFF]/10 border-[#646CFF]/25",
    defaultPort: 80,
    defaultBuild: "npm run build",
    defaultStart: "",
  },
  {
    id: "ASTRO",
    name: "Astro",
    category: "FULLSTACK",
    desc: "Content-driven modern web framework for fast websites",
    icon: SiAstro,
    color: "text-[#BC52EE]",
    bgColor: "bg-[#BC52EE]/10 border-[#BC52EE]/25",
    defaultPort: 4321,
    defaultBuild: "npm run build",
    defaultStart: "npm start",
  },
  {
    id: "SVELTE",
    name: "SvelteKit",
    category: "FULLSTACK",
    desc: "Cybernetically enhanced reactive web applications",
    icon: SiSvelte,
    color: "text-[#FF3E00]",
    bgColor: "bg-[#FF3E00]/10 border-[#FF3E00]/25",
    defaultPort: 3000,
    defaultBuild: "npm run build",
    defaultStart: "node build",
  },
  {
    id: "REMIX",
    name: "Remix",
    category: "FULLSTACK",
    desc: "Edge-ready full stack web framework by Shopify",
    icon: SiRemix,
    color: "text-[#3992FF]",
    bgColor: "bg-[#3992FF]/10 border-[#3992FF]/25",
    defaultPort: 3000,
    defaultBuild: "npm run build",
    defaultStart: "npm start",
  },
  {
    id: "WORDPRESS",
    name: "WordPress",
    category: "FULLSTACK",
    desc: "World's most popular CMS & blogging platform",
    icon: SiWordpress,
    color: "text-[#21759B]",
    bgColor: "bg-[#21759B]/10 border-[#21759B]/25",
    defaultPort: 80,
    defaultBuild: "",
    defaultStart: "",
  },
];

const DOCKERFILE_TEMPLATES: { label: string; port: number; content: string }[] = [
  {
    label: "Node.js / Next.js",
    port: 3000,
    content: `FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json yarn.lock* pnpm-lock.yaml* ./
RUN if [ -f pnpm-lock.yaml ]; then corepack enable && pnpm install --frozen-lockfile; \\
    elif [ -f yarn.lock ]; then corepack enable && yarn install --frozen-lockfile; \\
    elif [ -f package-lock.json ]; then npm ci; \\
    else npm install; fi
COPY . .
RUN if node -e "const p=require('./package.json'); process.exit(p.scripts&&p.scripts.build?0:1)" 2>/dev/null; then npm run build; fi

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app ./
EXPOSE 3000
CMD ["npm", "start"]`,
  },
  {
    label: "PHP / Laravel",
    port: 80,
    content: `FROM composer:2 AS vendor
WORKDIR /app
ENV COMPOSER_NO_BLOCKING=1
ENV COMPOSER_NO_SECURITY_BLOCKING=1
COPY . /app
RUN if [ -f composer.json ]; then composer install --no-dev --prefer-dist --optimize-autoloader --no-interaction --no-scripts --ignore-platform-reqs --no-security-blocking && composer dump-autoload --optimize --no-dev --no-scripts --ignore-platform-reqs; fi

FROM node:20-alpine AS frontend
WORKDIR /app
COPY --from=vendor /app /app
RUN if [ -f package.json ]; then (if [ -f package-lock.json ]; then npm ci; else npm install; fi) && if node -e "const p=require('./package.json'); process.exit(p.scripts&&p.scripts.build?0:1)" 2>/dev/null; then npm run build; fi; fi

FROM php:8.4-apache
WORKDIR /var/www/html
ENV APACHE_DOCUMENT_ROOT=/var/www/html/public
RUN apt-get update && apt-get install -y --no-install-recommends libpq-dev libzip-dev libicu-dev libpng-dev libjpeg-dev libfreetype6-dev libsqlite3-dev \\
    && docker-php-ext-configure gd --with-freetype --with-jpeg \\
    && docker-php-ext-install -j$(nproc) pdo pdo_mysql pdo_pgsql pgsql pdo_sqlite bcmath intl zip gd opcache \\
    && rm -rf /var/lib/apt/lists/*
COPY --from=frontend /app /var/www/html/
RUN rm -f /var/www/html/.env.example && mkdir -p database storage/framework/sessions storage/framework/views storage/framework/cache storage/logs bootstrap/cache \\
    && touch database/database.sqlite \\
    && chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache /var/www/html/database \\
    && chmod -R 775 /var/www/html/storage /var/www/html/bootstrap/cache /var/www/html/database
RUN cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini" 2>/dev/null || true \\
    && a2enmod rewrite headers \\
    && sed -ri -e 's!/var/www/html!/var/www/html/public!g' /etc/apache2/sites-available/*.conf \\
    && sed -ri -e 's!/var/www/!/var/www/html/public!g' /etc/apache2/apache2.conf /etc/apache2/conf-available/*.conf
EXPOSE 80
CMD ["sh", "-c", "if [ -z \\"$APP_KEY\\" ] && ! grep -q '^APP_KEY=base64:' .env 2>/dev/null; then export APP_KEY=\\"base64:$(head -c 32 /dev/urandom | base64)\\"; fi && exec apache2-foreground"]`,
  },
  {
    label: "Python / FastAPI",
    port: 8000,
    content: `FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1
COPY . .
RUN if [ -f requirements.txt ]; then pip install --no-cache-dir -r requirements.txt; fi
EXPOSE 8000
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]`,
  },
  {
    label: "Go / Fiber",
    port: 8080,
    content: `FROM golang:1.23-alpine AS builder
WORKDIR /app
COPY go.mod go.sum* ./
RUN if [ -f go.mod ]; then go mod download; fi
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o server .

FROM alpine:latest
WORKDIR /app
RUN apk --no-cache add ca-certificates
COPY --from=builder /app/server .
EXPOSE 8080
CMD ["./server"]`,
  },
  {
    label: "Static HTML / Nginx",
    port: 80,
    content: `FROM nginx:alpine
COPY . /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]`,
  },
  {
    label: "Rust / Axum",
    port: 8080,
    content: `FROM rust:1.82-alpine AS builder
WORKDIR /app
RUN apk add --no-cache musl-dev pkgconfig openssl-dev
COPY . .
RUN cargo build --release

FROM alpine:3.20
WORKDIR /app
RUN apk add --no-cache ca-certificates libgcc
COPY --from=builder /app/target/release/* /usr/local/bin/
EXPOSE 8080
CMD ["sh", "-c", "exec $(find /usr/local/bin -maxdepth 1 -type f -executable | head -n 1)"]`,
  },
];

const QUICK_STARTERS = [
  {
    name: "Laravel Demo",
    framework: "LARAVEL",
    gitUrl: "https://github.com/laravel/laravel.git",
    branch: "11.x",
    port: 80,
  },
  {
    name: "Next.js Demo",
    framework: "NEXTJS",
    gitUrl: "https://github.com/vercel/next-learn-starter.git",
    branch: "master",
    port: 3000,
  },
  {
    name: "FastAPI Demo",
    framework: "FASTAPI",
    gitUrl: "https://github.com/tiangolo/fastapi.git",
    branch: "master",
    port: 8000,
  },
  {
    name: "Go Fiber Demo",
    framework: "GOLANG",
    gitUrl: "https://github.com/gofiber/recipes.git",
    branch: "master",
    port: 8080,
  },
];

const CATEGORIES = [
  { id: "ALL", label: "All Frameworks" },
  { id: "FULLSTACK", label: "Fullstack" },
  { id: "BACKEND", label: "Backend / API" },
  { id: "FRONTEND", label: "Frontend" },
  { id: "CUSTOM", label: "Custom" },
] as const;

export default function NewAppPlatformPage() {
  const router = useRouter();
  const { theme } = useTheme();
  const isDark = theme === "dark";

  // Form State
  const [name, setName] = useState("");
  const [appliedVoucher, setAppliedVoucher] = useState<AppliedServiceVoucher | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [sourceType, setSourceType] = useState<"GIT" | "IMAGE">("GIT");
  const [dockerImage, setDockerImage] = useState("");
  const [showRegistryAuth, setShowRegistryAuth] = useState(false);
  const [registryUsername, setRegistryUsername] = useState("");
  const [registryPassword, setRegistryPassword] = useState("");
  const [showRegPwdText, setShowRegPwdText] = useState(false);
  const [preDeployCommand, setPreDeployCommand] = useState("");
  const [gitUrl, setGitUrl] = useState("");
  const [isPrivateRepo, setIsPrivateRepo] = useState(false);
  const [gitToken, setGitToken] = useState("");
  const [gitUser, setGitUser] = useState("");
  const [branch, setBranch] = useState("main");
  const [buildMode, setBuildMode] = useState<"DOCKERFILE" | "AUTO" | "BUILDPACK">("DOCKERFILE");
  const [dockerfileSource, setDockerfileSource] = useState<"REPO" | "INLINE">("REPO");
  const [inlineDockerfile, setInlineDockerfile] = useState(DOCKERFILE_TEMPLATES[0].content);
  const [buildType, setBuildType] = useState("DOCKERFILE");
  const [dockerfilePath, setDockerfilePath] = useState("Dockerfile");
  const [rootDirectory, setRootDirectory] = useState("/");
  const [buildCommand, setBuildCommand] = useState("");
  const [startCommand, setStartCommand] = useState("");
  const [appPort, setAppPort] = useState(80);
  const [envVars, setEnvVars] = useState("");
  const [envEditorMode, setEnvEditorMode] = useState<"kv" | "raw">("kv");
  const [revealedEnvRows, setRevealedEnvRows] = useState<Record<number, boolean>>({});
  const [subdomain, setSubdomain] = useState("");
  const [mounted, setMounted] = useState(false);
  const [detectingRepo, setDetectingRepo] = useState(false);
  const [detectedBadge, setDetectedBadge] = useState<string | null>(null);
  const [branchManuallyEdited, setBranchManuallyEdited] = useState(false);
  const [dockerfileManuallyEdited, setDockerfileManuallyEdited] = useState(false);
  const [detectedDetails, setDetectedDetails] = useState<{
    language?: string;
    runtimeVersion?: string;
    resolvedRuntimeTag?: string;
    isEol?: boolean;
    eolReason?: string;
    packageManager?: string;
    manifestFile?: string;
    dependencies?: string[];
    hasGitDependencies?: boolean;
    defaultPort?: number;
    suggestedBuildCommand?: string;
    suggestedStartCommand?: string;
  } | null>(null);

  // Git Provider Integration & Repo Picker State
  const [ghConnected, setGhConnected] = useState(false);
  const [ghProvider, setGhProvider] = useState<string | null>(null);
  const [ghOauthConfigured, setGhOauthConfigured] = useState(false);
  const [glOauthConfigured, setGlOauthConfigured] = useState(false);
  const [gitAccounts, setGitAccounts] = useState<{
    github: { connected: boolean; username: string | null };
    gitlab: { connected: boolean; username: string | null };
  }>({
    github: { connected: false, username: null },
    gitlab: { connected: false, username: null },
  });
  const [ghUsername, setGhUsername] = useState<string | null>(null);
  const [ghRepos, setGhRepos] = useState<any[]>([]);
  const [ghBranches, setGhBranches] = useState<string[]>([]);
  const [branchPage, setBranchPage] = useState(1);
  const BRANCHES_PER_PAGE = 12;
  const [ghPatProvider, setGhPatProvider] = useState<"auto" | "github" | "gitlab" | "bitbucket">("auto");
  const [ghPatInput, setGhPatInput] = useState("");
  const [showGhPatBox, setShowGhPatBox] = useState(false);
  const [ghLoading, setGhLoading] = useState(false);
  const [repoSearch, setRepoSearch] = useState("");
  const [repoPage, setRepoPage] = useState(1);
  const REPOS_PER_PAGE = 6;

  // Advanced PaaS Options (Health Check, Persistent Volume, Cache, PR Previews)
  const [healthCheckPath, setHealthCheckPath] = useState("");
  const [persistentVolumePath, setPersistentVolumePath] = useState("");
  const [persistentVolumeGb, setPersistentVolumeGb] = useState(0);
  const [enableBuildCache, setEnableBuildCache] = useState(true);
  const [prPreviewEnabled, setPrPreviewEnabled] = useState(false);
  const [selectedGhRepo, setSelectedGhRepo] = useState("");
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  // Framework UI Navigation (Category, Search, Pagination)
  const [frameworkCategory, setFrameworkCategory] = useState<string>("ALL");
  const [frameworkSearch, setFrameworkSearch] = useState<string>("");
  const [frameworkPage, setFrameworkPage] = useState<number>(1);
  const FRAMEWORKS_PER_PAGE = 6;

  // Dynamic Plans State (matching Managed App plans from live DB)
  const [availablePlans, setAvailablePlans] = useState<AppPlatformPlan[]>(OFFICIAL_APP_PLATFORM_PLANS);
  const [selectedPlan, setSelectedPlan] = useState<AppPlatformPlan>(OFFICIAL_APP_PLATFORM_PLANS[1]); // Default 1C2G

  // Commitment & Balance States
  const [userBalance, setUserBalance] = useState<number>(0);
  const [activeCommitment, setActiveCommitment] = useState<number>(0);
  const [loadingBalance, setLoadingBalance] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(false);
  const [clusterCapacity, setClusterCapacity] = useState<{
    available: boolean;
    status: string;
    capacityPercent: number;
    allocatedCpu: number;
    totalCpu: number;
    cpuPercent: number;
    allocatedMemoryMb: number;
    totalMemoryMb: number;
    memoryPercent: number;
    allocatedStorageGb: number;
    totalStorageGb: number;
    storagePercent: number;
    userMessage?: string;
    serviceEnabled?: boolean;
  } | null>(null);

  // Fetch dynamic plans & billing commitment on mount
  useEffect(() => {
    document.title = "Deploy Web Application - App Platform | Masdika Cloud";
    setMounted(true);
    setSubdomain((prev) => (prev ? prev : `web-${generateRandomSuffix()}`));

    // Fetch cluster capacity
    fetch("/api/user/app-platform/capacity")
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setClusterCapacity(json.data);
        }
      })
      .catch(() => {});

    // Fetch GitHub & GitLab Connections & Repositories
    const refreshGitConnections = () => {
      fetch("/api/user/app-platform/github")
        .then((res) => res.json())
        .then((json) => {
          if (json.success) {
            setGhConnected(Boolean(json.connected));
            setGhProvider(json.provider || null);
            setGhOauthConfigured(Boolean(json.oauthConfigured));
            setGlOauthConfigured(Boolean(json.gitlabOauthConfigured));
            setGhUsername(json.githubUsername || null);
            if (json.accounts) {
              setGitAccounts({
                github: {
                  connected: Boolean(json.accounts.github?.connected),
                  username: json.accounts.github?.username || null,
                },
                gitlab: {
                  connected: Boolean(json.accounts.gitlab?.connected),
                  username: json.accounts.gitlab?.username || null,
                },
              });
            }
            setGhRepos(Array.isArray(json.repos) ? json.repos : []);
          }
        })
        .catch(() => {});
    };
    refreshGitConnections();

    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("github_connected") === "1") toast.success("GitHub account connected!");
      if (sp.get("gitlab_connected") === "1") toast.success("GitLab account connected!");
      const ghErr = sp.get("github_error");
      const glErr = sp.get("gitlab_error");
      if (ghErr === "oauth_not_configured") {
        toast.info("GitHub OAuth is not configured on the server yet. You can connect using a Personal Access Token (PAT) below.");
        setGhPatProvider("github");
        setShowGhPatBox(true);
      } else if (ghErr) {
        toast.error(`GitHub connection failed (${ghErr})`);
      }
      if (glErr === "oauth_not_configured") {
        toast.info("GitLab OAuth is not configured on the server yet. You can connect using a Personal Access Token (PAT) below.");
        setGhPatProvider("gitlab");
        setShowGhPatBox(true);
      } else if (glErr) {
        toast.error(`GitLab connection failed (${glErr})`);
      }
    }

    // Fetch user balance and active monthly commitment
    fetch("/api/user/billing")
      .then((res) => res.json())
      .then((data) => {
        if (data.data?.balance !== undefined) {
          setUserBalance(data.data.balance);
        }
        if (data.data?.commitment?.totalMonthly !== undefined) {
          setActiveCommitment(data.data.commitment.totalMonthly);
        } else if (data.data?.activeMonthlyCommitment !== undefined) {
          setActiveCommitment(data.data.activeMonthlyCommitment);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingBalance(false));

    // Fetch dynamic plans from DB (Admin editable in /admin/plans)
    fetch("/api/public/plans")
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.data)) {
          const dbPlans = data.data.filter(
            (p: any) => p.service === "APP_PLATFORM" && p.isActive
          );
          if (dbPlans.length > 0) {
            const mapped: AppPlatformPlan[] = dbPlans.map((p: any) => {
              let parsed: any = {};
              try {
                parsed = JSON.parse(p.limits);
              } catch {
                parsed = {};
              }
              const planCode =
                parsed.planCode ||
                p.name.replace(/[^0-9a-zA-Z]/g, "").slice(-4).toUpperCase() ||
                "CUSTOM";
              const cpuVal = Number(parsed.cpuShares) || parseFloat(parsed.cpu || "1") || 1.0;
              const memMb =
                Number(parsed.memoryMb) ||
                (parsed.ram?.includes("GB") ? parseFloat(parsed.ram) * 1024 : 1024);
              const storageGb =
                Number(parsed.storageGb) ||
                (parsed.storage ? parseInt(parsed.storage, 10) : 10);

              return {
                id: `app-${planCode.toLowerCase()}`,
                name: p.name,
                planCode,
                cpuLabel: parsed.cpu || `${cpuVal} CPU`,
                ramLabel: parsed.ram || `${(memMb / 1024).toFixed(1)} GB RAM`,
                diskLabel: `${storageGb} GB SSD`,
                cpuShares: cpuVal,
                memoryMb: memMb,
                storageGb,
                monthlyPrice: p.price,
                hourlyRate: p.hourlyPrice || Math.max(1, Math.round(p.price / 720)),
                popular: Boolean(p.isPopular),
                badge: p.isPopular ? "Popular" : undefined,
                planId: p.id,
              };
            });
            setAvailablePlans(mapped);
            const popular = mapped.find((pl) => pl.popular) || mapped[1] || mapped[0];
            setSelectedPlan(popular);
          }
        }
      })
      .catch(() => {});
  }, []);

  // Filter frameworks
  const filteredFrameworks = useMemo(() => {
    return FRAMEWORKS.filter((fw) => {
      const matchCat =
        frameworkCategory === "ALL" || fw.category === frameworkCategory;
      const matchQuery =
        !frameworkSearch.trim() ||
        fw.name.toLowerCase().includes(frameworkSearch.toLowerCase()) ||
        fw.desc.toLowerCase().includes(frameworkSearch.toLowerCase()) ||
        fw.id.toLowerCase().includes(frameworkSearch.toLowerCase());
      return matchCat && matchQuery;
    });
  }, [frameworkCategory, frameworkSearch]);

  const totalFrameworkPages = Math.max(
    1,
    Math.ceil(filteredFrameworks.length / FRAMEWORKS_PER_PAGE)
  );

  const currentFrameworks = useMemo(() => {
    const start = (frameworkPage - 1) * FRAMEWORKS_PER_PAGE;
    return filteredFrameworks.slice(start, start + FRAMEWORKS_PER_PAGE);
  }, [filteredFrameworks, frameworkPage]);

  // Reset pagination on category or search change
  useEffect(() => {
    setFrameworkPage(1);
  }, [frameworkCategory, frameworkSearch]);

  // Update defaults when framework changes
  const handleFrameworkChange = (fwId: string) => {
    setBuildType(fwId);
    if (fwId === "DOCKERFILE") {
      setBuildMode("DOCKERFILE");
    }
    const fw = FRAMEWORKS.find((f) => f.id === fwId);
    if (fw) {
      setAppPort(fw.defaultPort);
      setBuildCommand(fw.defaultBuild);
      setStartCommand(fw.defaultStart);
    }
  };

  // Auto-generate subdomain from app name while allowing custom overrides
  const handleNameChange = (val: string) => {
    setName(val);
    if (!subdomain || subdomain.startsWith("web-") || subdomain.includes("-")) {
      const generated = generateAutoSubdomain(val);
      setSubdomain(generated);
    }
  };

  const handleRegenerateSubdomain = () => {
    const fresh = generateAutoSubdomain(name || "app");
    setSubdomain(fresh);
    toast.success("New subdomain generated");
  };

  // Quick Preset Selector
  const handleApplyPreset = (preset: (typeof QUICK_STARTERS)[number]) => {
    setGitUrl(preset.gitUrl);
    setBranch(preset.branch);
    setBuildMode("AUTO");
    handleFrameworkChange(preset.framework);
    if (!name) {
      setName(preset.name);
      setSubdomain(generateAutoSubdomain(preset.name));
    }
    toast.success(`Loaded ${preset.name} template`);
  };

  const handleConnectGithubPat = async () => {
    if (!ghPatInput.trim()) {
      toast.error("Please enter a Git Personal Access Token");
      return;
    }
    setGhLoading(true);
    try {
      const res = await fetch("/api/user/app-platform/github", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: ghPatInput.trim(), provider: ghPatProvider }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        const providerLabel =
          json.provider === "gitlab" ? "GitLab" : json.provider === "bitbucket" ? "Bitbucket" : "GitHub";
        toast.success(`Connected ${providerLabel} as @${json.githubUsername}`);
        setShowGhPatBox(false);
        setGhPatInput("");
        const listRes = await fetch("/api/user/app-platform/github");
        const listJson = await listRes.json();
        if (listJson.success) {
          setGhConnected(Boolean(listJson.connected));
          setGhProvider(listJson.provider || json.provider || null);
          setGhUsername(listJson.githubUsername || null);
          if (listJson.accounts) {
            setGitAccounts({
              github: {
                connected: Boolean(listJson.accounts.github?.connected),
                username: listJson.accounts.github?.username || null,
              },
              gitlab: {
                connected: Boolean(listJson.accounts.gitlab?.connected),
                username: listJson.accounts.gitlab?.username || null,
              },
            });
          }
          setGhRepos(Array.isArray(listJson.repos) ? listJson.repos : []);
        }
      } else {
        toast.error(json.error || "Failed to connect Git account");
      }
    } catch {
      toast.error("Connection error");
    } finally {
      setGhLoading(false);
    }
  };

  const handleDisconnectGithub = async (targetProvider?: "github" | "gitlab") => {
    const query = targetProvider ? `?provider=${targetProvider}` : "";
    await fetch(`/api/user/app-platform/github${query}`, { method: "DELETE" });
    const listRes = await fetch("/api/user/app-platform/github");
    const listJson = await listRes.json().catch(() => null);
    if (listJson?.success) {
      setGhConnected(Boolean(listJson.connected));
      setGhProvider(listJson.provider || null);
      setGhUsername(listJson.githubUsername || null);
      if (listJson.accounts) {
        setGitAccounts({
          github: {
            connected: Boolean(listJson.accounts.github?.connected),
            username: listJson.accounts.github?.username || null,
          },
          gitlab: {
            connected: Boolean(listJson.accounts.gitlab?.connected),
            username: listJson.accounts.gitlab?.username || null,
          },
        });
      }
      setGhRepos(Array.isArray(listJson.repos) ? listJson.repos : []);
    } else {
      setGhConnected(false);
      setGhProvider(null);
      setGhUsername(null);
      setGitAccounts({ github: { connected: false, username: null }, gitlab: { connected: false, username: null } });
      setGhRepos([]);
    }
    setGhBranches([]);
    setBranchPage(1);
    toast.success(targetProvider ? `${targetProvider === "gitlab" ? "GitLab" : "GitHub"} account disconnected` : "Git account disconnected");
  };

  const handleSelectGithubRepo = async (fullName: string) => {
    const repoObj = ghRepos.find((r) => r.fullName === fullName);
    if (!repoObj) return;
    setGitUrl(repoObj.cloneUrl);
    setBranch(repoObj.defaultBranch || "main");
    setBranchManuallyEdited(false);
    if (!name) {
      setName(repoObj.name);
      setSubdomain(generateAutoSubdomain(repoObj.name));
    }
    // Fetch branches for dropdown
    const providerQuery = repoObj.provider ? `&provider=${encodeURIComponent(repoObj.provider)}` : "";
    fetch(`/api/user/app-platform/github?repo=${encodeURIComponent(fullName)}${providerQuery}`)
      .then((res) => res.json())
      .then((j) => {
        if (j.success && Array.isArray(j.branches)) {
          setGhBranches(j.branches);
          setBranchPage(1);
        }
      })
      .catch(() => {});
    // Automatically run stack detection
    handleAutoDetectRepo(repoObj.cloneUrl, false);
  };

  const handleAutoDetectRepo = async (overrideUrl?: string, useCurrentBranch = branchManuallyEdited, overrideBranch?: string) => {
    const targetUrl = (overrideUrl ?? gitUrl).trim();
    if (!targetUrl) {
      toast.error("Please enter a Git repository URL first");
      return;
    }
    setDetectingRepo(true);
    setDetectedBadge(null);
    setDetectedDetails(null);
    try {
      const requestedBranch = overrideBranch
        ? overrideBranch.trim()
        : useCurrentBranch && branch.trim()
        ? branch.trim()
        : undefined;
      const res = await fetch("/api/user/app-platform/detect-repo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gitUrl: targetUrl,
          branch: requestedBranch,
          rootDirectory: rootDirectory.trim() || "/",
          gitToken: isPrivateRepo ? gitToken.trim() : undefined,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success && json.detected) {
        const d = json.detected;
        if (d.defaultBranch) setBranch(d.defaultBranch);
        if (Array.isArray(d.branches) && d.branches.length > 0) {
          setGhBranches(d.branches);
          setBranchPage(1);
        }
        setDetectedDetails({
          language: d.language,
          runtimeVersion: d.runtimeVersion,
          resolvedRuntimeTag: d.resolvedRuntimeTag,
          isEol: Boolean(d.isEol),
          eolReason: d.eolReason,
          packageManager: d.packageManager,
          manifestFile: d.manifestFile,
          dependencies: Array.isArray(d.dependencies) ? d.dependencies : [],
          hasGitDependencies: Boolean(d.hasGitDependencies),
          defaultPort: d.defaultPort,
          suggestedBuildCommand: d.suggestedBuildCommand,
          suggestedStartCommand: d.suggestedStartCommand,
        });
        if (d.isEol && d.eolReason) {
          toast.error(`EOL Runtime Rejected: ${d.eolReason}`);
        }
        if (d.hasDockerfile) {
          setBuildMode("DOCKERFILE");
          setDockerfileSource("REPO");
          setBuildType("DOCKERFILE");
          setDockerfilePath("Dockerfile");
          if (d.defaultPort) setAppPort(d.defaultPort);
          setDetectedBadge(d.detectedLabel || "Dockerfile Detected");
          toast.success(`Dockerfile found in repository (branch: ${d.defaultBranch || branch})`);
        } else {
          setBuildMode("DOCKERFILE");
          setDockerfileSource("INLINE");
          setBuildType("DOCKERFILE");

          const fw = String(d.detectedFramework || "").toUpperCase();
          const lang = String(d.language || "").toUpperCase();
          let matchedLabel: string | null = null;
          if (fw === "LARAVEL" || fw === "PHP" || fw === "WORDPRESS" || lang.includes("PHP")) {
            matchedLabel = "PHP / Laravel";
          } else if (fw === "PYTHON" || fw === "FASTAPI" || fw === "DJANGO" || lang.includes("PYTHON")) {
            matchedLabel = "Python / FastAPI";
          } else if (fw === "GOLANG" || lang.includes("GO")) {
            matchedLabel = "Go / Fiber";
          } else if (fw === "RUST" || lang.includes("RUST")) {
            matchedLabel = "Rust / Axum";
          } else if (fw === "STATIC" || lang.includes("HTML")) {
            matchedLabel = "Static HTML / Nginx";
          } else if (
            ["NODEJS", "NEXTJS", "NESTJS", "VITE", "ASTRO", "SVELTE", "REMIX"].includes(fw) ||
            lang.includes("NODE") ||
            lang.includes("JAVASCRIPT") ||
            lang.includes("TYPESCRIPT")
          ) {
            matchedLabel = "Node.js / Next.js";
          }

          const matchedTpl = matchedLabel
            ? DOCKERFILE_TEMPLATES.find((t) => t.label === matchedLabel)
            : undefined;

          if (matchedTpl && !dockerfileManuallyEdited) {
            setInlineDockerfile(matchedTpl.content);
            setAppPort(d.defaultPort || matchedTpl.port);
            setDetectedBadge(`Auto-Filled ${matchedTpl.label} Dockerfile`);
            toast.success(`No Dockerfile in repo - auto-filled ${matchedTpl.label} Dockerfile!`);
          } else {
            if (d.defaultPort) setAppPort(d.defaultPort);
            setDetectedBadge("No Dockerfile - Use Inline Editor");
            toast.info("No Dockerfile found in repository. Switched to Inline Dockerfile Editor.");
          }
        }
      } else {
        toast.error(json.error || "Failed to inspect repository");
      }
    } catch {
      toast.error("Failed to inspect repository");
    } finally {
      setDetectingRepo(false);
    }
  };

  // Commitment & Cost Calculations
  const currentCost = selectedPlan.monthlyPrice;
  const currentHourlyRate =
    selectedPlan.hourlyRate || Math.max(1, Math.ceil(currentCost / 720));
  const effectiveMonthlyCost = appliedVoucher ? appliedVoucher.discountedMonthlyPrice : currentCost;
  const effectiveHourlyRate = appliedVoucher ? appliedVoucher.discountedHourlyRate : currentHourlyRate;
  const totalRequiredBalance = activeCommitment + effectiveMonthlyCost;
  const isBalanceInsufficient =
    !loadingBalance && userBalance < totalRequiredBalance;
  const shortfall = Math.max(0, totalRequiredBalance - userBalance);

  const isClusterFull = Boolean(
    clusterCapacity &&
      (!clusterCapacity.available ||
        clusterCapacity.status === "FULL" ||
        clusterCapacity.status === "OFFLINE")
  );
  const isPlanExceedsCapacity = Boolean(
    clusterCapacity &&
      clusterCapacity.totalMemoryMb > 0 &&
      clusterCapacity.totalMemoryMb - clusterCapacity.allocatedMemoryMb <
        selectedPlan.memoryMb
  );
  const isServiceDisabled = clusterCapacity?.serviceEnabled === false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) {
      toast.error("Please enter an application name");
      return;
    }
    if (!termsAccepted) {
      toast.error("Please agree to the Terms of Service and Privacy Policy.");
      return;
    }
    if (sourceType === "IMAGE") {
      if (!dockerImage.trim()) {
        toast.error("Please enter a Docker image reference (e.g. nginx:alpine or ghcr.io/user/api:v1)");
        return;
      }
    } else {
      if (!gitUrl.trim()) {
        toast.error("Please enter a valid Git repository URL");
        return;
      }
      if (detectedDetails?.isEol) {
        toast.error(detectedDetails.eolReason || "End-of-Life (EOL) language version is rejected by security policy.");
        return;
      }
    }
    if (isServiceDisabled) {
      toast.error("App Platform is currently disabled by administrator.");
      return;
    }
    if (isClusterFull || isPlanExceedsCapacity) {
      toast.error(
        clusterCapacity?.userMessage ||
          "The App Platform cluster is currently at full capacity. Deployments are temporarily paused."
      );
      return;
    }
    if (isBalanceInsufficient) {
      toast.error(
        `Insufficient balance. You need at least ${formatRupiah(totalRequiredBalance)} to deploy this application.`
      );
      return;
    }

    setLoading(true);
    const toastId = toast.loading("Validating repository & provisioning build...");

    let effectiveGitUrl = gitUrl.trim();
    if (isPrivateRepo && gitToken.trim()) {
      const defaultUser = effectiveGitUrl.includes("gitlab") ? "oauth2" : "git";
      const userPart = gitUser.trim() ? encodeURIComponent(gitUser.trim()) : defaultUser;
      const tokenPart = encodeURIComponent(gitToken.trim());
      effectiveGitUrl = effectiveGitUrl.replace(
        /^(https?:\/\/)([^@]+@)?/,
        `$1${userPart}:${tokenPart}@`
      );
    }

    try {
      const res = await fetch("/api/user/app-platform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          gitUrl: sourceType === "IMAGE" ? `docker://${dockerImage.trim()}` : effectiveGitUrl,
          dockerImage: sourceType === "IMAGE" ? dockerImage.trim() : undefined,
          registryUsername: sourceType === "IMAGE" && showRegistryAuth ? registryUsername.trim() : undefined,
          registryPassword: sourceType === "IMAGE" && showRegistryAuth ? registryPassword.trim() : undefined,
          branch: sourceType === "IMAGE" ? "registry" : (branch.trim() || "main"),
          buildMode: sourceType === "IMAGE" ? "IMAGE" : "DOCKERFILE",
          buildType: sourceType === "IMAGE" ? "IMAGE" : "DOCKERFILE",
          dockerfilePath: dockerfilePath.trim() || "Dockerfile",
          rootDirectory: rootDirectory.trim() || "/",
          buildCommand:
            sourceType === "GIT" && dockerfileSource === "INLINE"
              ? inlineDockerfile.trim() || null
              : null,
          startCommand: null,
          preDeployCommand: preDeployCommand.trim() || null,
          appPort: Number(appPort) || 80,
          envVars: envVars.trim() || null,
          subdomain: subdomain.trim().toLowerCase(),
          planCode: selectedPlan.planCode,
          billingMode: "PAYG",
          voucherCode: appliedVoucher?.code || undefined,
          healthCheckPath: healthCheckPath.trim() || null,
          persistentVolumePath: persistentVolumePath.trim() || null,
          persistentVolumeGb: Number(persistentVolumeGb) || 0,
          enableBuildCache,
          prPreviewEnabled,
        }),
      });

      const json = await res.json();
      if (res.ok && json.success) {
        toast.success("Application created! Build pipeline has been queued.", {
          id: toastId,
        });
        router.push(`/dashboard/app-platform/${json.data.id}`);
      } else {
        toast.error(json.error || "Failed to deploy application", { id: toastId });
      }
    } catch {
      toast.error("An unexpected connection error occurred", { id: toastId });
    } finally {
      setLoading(false);
    }
  };

  const previewSubdomain = subdomain.trim()
    ? subdomain.trim().toLowerCase()
    : "web-app";
  const previewDomain = `${previewSubdomain}.app.masdikacloud.my.id`;

  const activeFrameworkObj =
    FRAMEWORKS.find((f) => f.id === buildType) || FRAMEWORKS[0];
  const ActiveFwIcon = activeFrameworkObj.icon;

  return (
    <div className="space-y-6 max-w-full pb-16">
      {/* Back Navigation */}
      <div>
        <Link
          href="/dashboard/app-platform"
          className={cn(
            "inline-flex items-center gap-2 text-xs font-medium px-3.5 py-2 rounded-xl transition-all border w-fit cursor-pointer",
            isDark
              ? "text-zinc-400 hover:text-white bg-[#0a0a0c] hover:bg-white/[0.04] border-white/[0.08] hover:border-cyan-500/40"
              : "text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border-slate-200/90 shadow-2xs"
          )}
        >
          <ChevronLeft className="w-4 h-4" />
          Back to App Platform
        </Link>
      </div>

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1
              className={cn(
                "text-xl sm:text-2xl font-bold tracking-tight",
                isDark ? "text-white" : "text-slate-900"
              )}
            >
              Deploy Web Application
            </h1>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold border shrink-0",
                isDark
                  ? "bg-cyan-500/10 text-cyan-400 border-cyan-500/20"
                  : "bg-cyan-50 text-cyan-700 border-cyan-200"
              )}
            >
              <SiDocker className="w-3 h-3 shrink-0" />
              BuildKit Container Build
            </span>
          </div>
          <p
            className={cn(
              "text-xs sm:text-sm font-medium mt-1 max-w-2xl",
              isDark ? "text-zinc-400" : "text-slate-500"
            )}
          >
            Deploy Laravel, Next.js, FastAPI, Go, and 18+ frameworks directly
            from Git with auto SSL and isolated container runtime.
          </p>
        </div>

        {/* Region Badge */}
        <div
          className={cn(
            "inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold shrink-0 self-start sm:self-center transition-all",
            isDark
              ? "bg-[#0a0a0c] border-white/[0.08] text-zinc-300"
              : "bg-white border-slate-200/90 text-slate-700 shadow-2xs"
          )}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>
            Region:{" "}
            <strong className={isDark ? "text-white" : "text-slate-900"}>
              Sidoarjo (ID-SDA)
            </strong>
          </span>
        </div>
      </div>

      {/* 2-Column Layout */}
      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
      >
        {/* Left Column (Inputs & Options) - spans 2 cols */}
        <div className="lg:col-span-2 space-y-6">
          {/* Section 1: Git Repository & Starters */}
          <div
            id="step-source"
            className={cn(
              "scroll-mt-24 rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b pb-3 border-white/[0.06]">
              <div className="flex items-center gap-2.5">
                {sourceType === "IMAGE" ? (
                  <SiDocker className="w-5 h-5 text-[#2496ED]" />
                ) : (
                  <GitBranch className="w-5 h-5 text-cyan-400" />
                )}
                <h2
                  className={cn(
                    "text-base font-bold",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  1. Application Source
                </h2>
              </div>
              <div className={cn(
                "grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-xl border w-full sm:w-auto",
                isDark ? "border-white/10 bg-black/40" : "border-slate-200 bg-slate-50"
              )}>
                <button
                  type="button"
                  onClick={() => setSourceType("GIT")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center whitespace-nowrap",
                    sourceType === "GIT"
                      ? "bg-cyan-400 text-slate-950 font-bold shadow-xs"
                      : isDark ? "text-zinc-400 hover:text-white" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Git Repository
                </button>
                <button
                  type="button"
                  onClick={() => setSourceType("IMAGE")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer text-center whitespace-nowrap",
                    sourceType === "IMAGE"
                      ? "bg-cyan-400 text-slate-950 font-bold shadow-xs"
                      : isDark ? "text-zinc-400 hover:text-white" : "text-slate-600 hover:text-slate-900"
                  )}
                >
                  Docker Registry
                </button>
              </div>
            </div>

            {sourceType === "IMAGE" ? (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label
                      className={cn(
                        "block text-xs font-bold uppercase tracking-wider mb-2",
                        isDark ? "text-zinc-300" : "text-slate-700"
                      )}
                    >
                      Docker Image Reference <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required={sourceType === "IMAGE"}
                      value={dockerImage}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDockerImage(val);
                        if (!name.trim()) {
                          const seg = val.trim().split("/").pop()?.split(":")[0]?.split("@")[0] || "";
                          if (seg.length >= 2) {
                            setName(seg);
                            setSubdomain(generateAutoSubdomain(seg));
                          }
                        }
                      }}
                      placeholder="e.g. ghcr.io/username/api:v1 or nginx:alpine"
                      className={cn(
                        "w-full px-4 py-2.5 rounded-xl text-sm border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                        isDark
                          ? "bg-black/30 border-white/10 text-white placeholder-zinc-500"
                          : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                      )}
                    />
                    <p className="text-[11px] text-zinc-500 mt-1.5">
                      Supports Docker Hub, GitHub Container Registry (<code>ghcr.io</code>), GitLab Registry, Quay, and public/private OCI registries. Skips BuildKit completely.
                    </p>
                  </div>

                  <div>
                    <label
                      className={cn(
                        "block text-xs font-bold uppercase tracking-wider mb-2",
                        isDark ? "text-zinc-300" : "text-slate-700"
                      )}
                    >
                      Container Port <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={65535}
                      value={appPort}
                      onChange={(e) => setAppPort(Number(e.target.value) || 80)}
                      placeholder="80"
                      className={cn(
                        "w-full px-4 py-2.5 rounded-xl text-sm border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                        isDark
                          ? "bg-black/30 border-white/10 text-white"
                          : "bg-slate-50 border-slate-200 text-slate-900"
                      )}
                    />
                    <p className="text-[11px] text-zinc-500 mt-1.5">
                      Port exposed inside image (e.g. 80, 3000, 8080).
                    </p>
                  </div>
                </div>

                {/* Private Registry Auth Toggle */}
                <div
                  className={cn(
                    "p-3.5 rounded-xl border space-y-3",
                    isDark ? "bg-black/30 border-white/[0.06]" : "bg-slate-50 border-slate-200"
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                        Private Registry Credentials (Optional)
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        Enable if pulling from a private repository on GHCR, Docker Hub, or GitLab Registry.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowRegistryAuth((v) => !v)}
                      className={cn(
                        "w-full sm:w-auto px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer shrink-0",
                        showRegistryAuth
                          ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-400"
                          : isDark
                          ? "bg-white/5 border-white/10 text-zinc-300 hover:text-white"
                          : "bg-white border-slate-200 text-slate-700"
                      )}
                    >
                      {showRegistryAuth ? "Disable Auth" : "Add Credentials"}
                    </button>
                  </div>

                  {showRegistryAuth && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                          Registry Username
                        </label>
                        <input
                          type="text"
                          autoComplete="off"
                          value={registryUsername}
                          onChange={(e) => setRegistryUsername(e.target.value)}
                          placeholder="username"
                          className={cn(
                            "w-full px-3 py-2 rounded-lg text-xs font-mono border focus:outline-none focus:border-cyan-400",
                            isDark ? "bg-[#09090b] border-white/10 text-white" : "bg-white border-slate-200 text-slate-900"
                          )}
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                          Password / Personal Access Token
                        </label>
                        <div className="relative flex items-center">
                          <input
                            type={showRegPwdText ? "text" : "password"}
                            autoComplete="off"
                            value={registryPassword}
                            onChange={(e) => setRegistryPassword(e.target.value)}
                            placeholder="ghp_... / dckr_pat_..."
                            className={cn(
                              "w-full pl-3 pr-9 py-2 rounded-lg text-xs font-mono border focus:outline-none focus:border-cyan-400",
                              isDark ? "bg-[#09090b] border-white/10 text-white" : "bg-white border-slate-200 text-slate-900"
                            )}
                          />
                          <button
                            type="button"
                            onClick={() => setShowRegPwdText((v) => !v)}
                            className="absolute right-2.5 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                          >
                            {showRegPwdText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
            <>
            <div>
              {/* Git Provider Integration & Repository Picker */}
              <div
                className={cn(
                  "p-3.5 rounded-xl border space-y-3 mb-3",
                  isDark ? "bg-black/30 border-white/[0.08]" : "bg-slate-50 border-slate-200"
                )}
              >
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <GitBranch className="w-4 h-4 text-cyan-400" />
                      <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>
                        Git Accounts
                      </span>
                      <span className={cn("text-[11px] hidden sm:inline", isDark ? "text-zinc-500" : "text-slate-500")}>
                        • Connect GitHub or GitLab to pick repositories directly
                      </span>
                    </div>
                    <span className={cn("text-[11px] font-semibold shrink-0", isDark ? "text-zinc-400" : "text-slate-600")}>
                      {(gitAccounts.github.connected ? 1 : 0) + (gitAccounts.gitlab.connected ? 1 : 0)} of 2 connected
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* GitHub Card */}
                    <div
                      className={cn(
                        "flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border",
                        gitAccounts.github.connected
                          ? isDark
                            ? "bg-emerald-500/[0.06] border-emerald-500/30"
                            : "bg-emerald-50/70 border-emerald-200"
                          : isDark
                          ? "bg-[#09090b] border-white/[0.08]"
                          : "bg-white border-slate-200"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={cn("w-9 h-9 rounded-full flex items-center justify-center shrink-0", isDark ? "bg-white/10 text-white" : "bg-slate-900 text-white")}>
                          <SiGithub className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>GitHub</span>
                            <span className={cn("text-[11px]", isDark ? "text-zinc-500" : "text-slate-500")}>github.com</span>
                          </div>
                          <p className={cn("text-[11px] truncate", gitAccounts.github.connected ? "text-emerald-500 font-semibold" : isDark ? "text-zinc-400" : "text-slate-500")}>
                            {gitAccounts.github.connected ? `Connected as @${gitAccounts.github.username || "github-user"}` : "Not connected"}
                          </p>
                        </div>
                      </div>
                      {gitAccounts.github.connected ? (
                        <button
                          type="button"
                          onClick={() => handleDisconnectGithub("github")}
                          className="px-3 py-1.5 rounded-full text-[11px] font-bold border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                        >
                          Disconnect
                        </button>
                      ) : ghOauthConfigured ? (
                        <a
                          href="/api/auth/github/login?returnTo=/dashboard/app-platform/new"
                          className="px-4 py-1.5 rounded-full text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors cursor-pointer shrink-0"
                        >
                          Connect
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setGhPatProvider("github");
                            setShowGhPatBox(true);
                          }}
                          className="px-4 py-1.5 rounded-full text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors cursor-pointer shrink-0"
                        >
                          Connect
                        </button>
                      )}
                    </div>

                    {/* GitLab Card */}
                    <div
                      className={cn(
                        "flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border",
                        gitAccounts.gitlab.connected
                          ? isDark
                            ? "bg-emerald-500/[0.06] border-emerald-500/30"
                            : "bg-emerald-50/70 border-emerald-200"
                          : isDark
                          ? "bg-[#09090b] border-white/[0.08]"
                          : "bg-white border-slate-200"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#FC6D26]/15 border border-[#FC6D26]/30 text-[#FC6D26] flex items-center justify-center shrink-0">
                          <SiGitlab className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>GitLab</span>
                            <span className={cn("text-[11px]", isDark ? "text-zinc-500" : "text-slate-500")}>gitlab.com</span>
                          </div>
                          <p className={cn("text-[11px] truncate", gitAccounts.gitlab.connected ? "text-emerald-500 font-semibold" : isDark ? "text-zinc-400" : "text-slate-500")}>
                            {gitAccounts.gitlab.connected ? `Connected as @${gitAccounts.gitlab.username || "gitlab-user"}` : "Not connected"}
                          </p>
                        </div>
                      </div>
                      {gitAccounts.gitlab.connected ? (
                        <button
                          type="button"
                          onClick={() => handleDisconnectGithub("gitlab")}
                          className="px-3 py-1.5 rounded-full text-[11px] font-bold border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 cursor-pointer shrink-0"
                        >
                          Disconnect
                        </button>
                      ) : glOauthConfigured ? (
                        <a
                          href="/api/auth/gitlab/login?returnTo=/dashboard/app-platform/new"
                          className="px-4 py-1.5 rounded-full text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors cursor-pointer shrink-0"
                        >
                          Connect
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setGhPatProvider("gitlab");
                            setShowGhPatBox(true);
                          }}
                          className="px-4 py-1.5 rounded-full text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 transition-colors cursor-pointer shrink-0"
                        >
                          Connect
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {showGhPatBox && (
                  <div className="flex flex-col sm:flex-row gap-2 pt-1">
                    <div className="sm:w-36 shrink-0">
                      <Select
                        value={ghPatProvider}
                        onChange={(val) => setGhPatProvider(val as any)}
                        options={[
                          { value: "auto", label: "Auto Detect" },
                          { value: "github", label: "GitHub" },
                          { value: "gitlab", label: "GitLab" },
                          { value: "bitbucket", label: "Bitbucket" },
                        ]}
                      />
                    </div>
                    <input
                      type="password"
                      autoComplete="off"
                      value={ghPatInput}
                      onChange={(e) => setGhPatInput(e.target.value)}
                      placeholder={
                        ghPatProvider === "gitlab"
                          ? "glpat-... or GitLab Access Token"
                          : ghPatProvider === "bitbucket"
                          ? "Bitbucket Access Token"
                          : "ghp_... (GitHub) or glpat-... (GitLab)"
                      }
                      className={cn(
                        "flex-1 px-3 py-2 rounded-lg text-xs font-mono border focus:outline-none focus:border-cyan-400",
                        isDark ? "bg-[#09090b] border-white/10 text-white" : "bg-white border-slate-200 text-slate-900"
                      )}
                    />
                    <button
                      type="button"
                      disabled={ghLoading}
                      onClick={handleConnectGithubPat}
                      className="px-4 py-2 rounded-lg text-xs font-bold bg-cyan-400 hover:bg-cyan-300 text-slate-950 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {ghLoading ? "Connecting..." : "Save & Load Repos"}
                    </button>
                  </div>
                )}

                {ghConnected && (
                  ghRepos.length > 0 ? (() => {
                    const q = repoSearch.trim().toLowerCase();
                    const filteredRepos = q
                      ? ghRepos.filter(
                          (r) =>
                            String(r.fullName || "").toLowerCase().includes(q) ||
                            String(r.language || "").toLowerCase().includes(q)
                        )
                      : ghRepos;
                    const totalRepoPages = Math.max(1, Math.ceil(filteredRepos.length / REPOS_PER_PAGE));
                    const safeRepoPage = Math.min(repoPage, totalRepoPages);
                    const paginatedRepos = filteredRepos.slice(
                      (safeRepoPage - 1) * REPOS_PER_PAGE,
                      safeRepoPage * REPOS_PER_PAGE
                    );

                    return (
                      <div className="space-y-3 pt-1">
                        <div className="space-y-2">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                            Select Repository ({filteredRepos.length}
                            {q ? ` of ${ghRepos.length}` : ""})
                          </label>
                          <div className="relative w-full">
                            <Search className={cn("w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none", isDark ? "text-zinc-500" : "text-slate-400")} />
                            <input
                              type="text"
                              value={repoSearch}
                              onChange={(e) => {
                                setRepoSearch(e.target.value);
                                setRepoPage(1);
                              }}
                              placeholder="Search repository..."
                              className={cn(
                                "w-full pl-9 pr-3.5 py-2 rounded-xl text-xs border outline-none focus:border-cyan-400 transition-colors",
                                isDark
                                  ? "bg-[#09090b] border-white/10 text-white placeholder:text-zinc-500"
                                  : "bg-white border-slate-200 text-slate-900 placeholder:text-slate-400"
                              )}
                            />
                          </div>
                        </div>

                        {paginatedRepos.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {paginatedRepos.map((r) => {
                              const isPicked = selectedGhRepo === r.fullName;
                              return (
                                <button
                                  key={r.id || r.fullName}
                                  type="button"
                                  onClick={() => {
                                    setSelectedGhRepo(r.fullName);
                                    handleSelectGithubRepo(r.fullName);
                                  }}
                                  className={cn(
                                    "flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition-all cursor-pointer",
                                    isPicked
                                      ? "bg-cyan-400/15 border-cyan-400 ring-1 ring-cyan-400/40"
                                      : isDark
                                      ? "bg-[#09090b] border-white/[0.08] hover:border-cyan-500/40"
                                      : "bg-white border-slate-200 hover:border-cyan-400"
                                  )}
                                >
                                  <div className="min-w-0">
                                    <div className={cn("text-xs font-bold truncate", isPicked ? "text-cyan-400" : isDark ? "text-white" : "text-slate-900")}>
                                      {r.fullName}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-zinc-400">
                                      <span className="uppercase font-semibold">{r.provider || "git"}</span>
                                      <span>•</span>
                                      <span>{r.private ? "Private" : "Public"}</span>
                                      {r.language && (
                                        <>
                                          <span>•</span>
                                          <span className="truncate">{r.language}</span>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                  {isPicked && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-cyan-400 text-slate-950 shrink-0">
                                      Selected
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className={cn("px-3.5 py-2.5 rounded-xl border text-xs", isDark ? "bg-[#09090b] border-white/[0.08] text-zinc-400" : "bg-white border-slate-200 text-slate-600")}>
                            No repositories match &ldquo;{repoSearch}&rdquo;.
                          </div>
                        )}

                        {totalRepoPages > 1 && (
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[11px] text-zinc-400">
                              Page {safeRepoPage} of {totalRepoPages}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={safeRepoPage <= 1}
                                onClick={() => setRepoPage((p) => Math.max(1, p - 1))}
                                className={cn(
                                  "px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                  isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-slate-100"
                                )}
                              >
                                Prev
                              </button>
                              <button
                                type="button"
                                disabled={safeRepoPage >= totalRepoPages}
                                onClick={() => setRepoPage((p) => Math.min(totalRepoPages, p + 1))}
                                className={cn(
                                  "px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                  isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-700 hover:bg-slate-100"
                                )}
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}

                        {ghBranches.length > 0 && (
                          <div>
                            <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                              Select Branch
                            </label>
                            <Select
                              value={branch}
                              onChange={(val) => setBranch(String(val))}
                              options={ghBranches.map((b) => ({ value: b, label: b }))}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })() : (
                    <div className={cn("px-3.5 py-2.5 rounded-xl border text-xs", isDark ? "bg-[#09090b] border-white/[0.08] text-zinc-400" : "bg-white border-slate-200 text-slate-600")}>
                      No repositories found in your connected Git account. Create one on GitHub/GitLab or paste a repository URL below.
                    </div>
                  )
                )}
              </div>
            </div>

            <div className="space-y-4 pt-1">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    className={cn(
                      "block text-xs font-bold uppercase tracking-wider",
                      isDark ? "text-zinc-300" : "text-slate-700"
                    )}
                  >
                    Repository URL <span className="text-rose-400">*</span>
                  </label>
                  {detectedBadge && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                      <Sparkles className="w-3 h-3" />
                      Detected: {detectedBadge}
                    </span>
                  )}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    required
                    value={gitUrl}
                    onChange={(e) => {
                      setGitUrl(e.target.value);
                      setBranchManuallyEdited(false);
                      setDockerfileManuallyEdited(false);
                      setDetectedBadge(null);
                      setDetectedDetails(null);
                      setGhBranches([]);
                    }}
                    placeholder="https://github.com/username/repository.git"
                    className={cn(
                      "flex-1 px-4 py-2.5 rounded-xl text-sm border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                      isDark
                        ? "bg-black/30 border-white/10 text-white placeholder-zinc-500"
                        : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                    )}
                  />
                  <button
                    type="button"
                    disabled={detectingRepo || !gitUrl.trim()}
                    onClick={() => handleAutoDetectRepo()}
                    className={cn(
                      "px-4 py-2.5 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50",
                      isDark
                        ? "bg-cyan-500/10 border-cyan-500/30 text-cyan-400 hover:bg-cyan-500/20"
                        : "bg-cyan-50 border-cyan-200 text-cyan-700 hover:bg-cyan-100"
                    )}
                  >
                    <Sparkles className={cn("w-3.5 h-3.5", detectingRepo && "animate-spin")} />
                    <span>{detectingRepo ? "Inspecting..." : "Inspect Repo"}</span>
                  </button>
                </div>
                <p className="text-[11px] text-zinc-500 mt-1.5">
                  Paste any Git HTTPS URL (use <strong>Connect Git Account</strong> above for private GitHub/GitLab repositories).
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label
                      className={cn(
                        "block text-xs font-bold uppercase tracking-wider",
                        isDark ? "text-zinc-300" : "text-slate-700"
                      )}
                    >
                      Branch
                    </label>
                    {ghBranches.length > 0 && (
                      <span className="text-[10px] font-semibold text-cyan-400">
                        {ghBranches.length} branches found
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => {
                      setBranch(e.target.value);
                      setBranchManuallyEdited(true);
                    }}
                    placeholder="main"
                    className={cn(
                      "w-full px-4 py-2.5 rounded-xl text-sm border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                      isDark
                        ? "bg-black/30 border-white/10 text-white"
                        : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                  {ghBranches.length > 0 && (() => {
                    const totalBranchPages = Math.max(1, Math.ceil(ghBranches.length / BRANCHES_PER_PAGE));
                    const safePage = Math.min(branchPage, totalBranchPages);
                    const visibleBranches = ghBranches.slice(
                      (safePage - 1) * BRANCHES_PER_PAGE,
                      safePage * BRANCHES_PER_PAGE
                    );
                    return (
                      <div className="mt-2 space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {visibleBranches.map((bName) => (
                            <button
                              key={bName}
                              type="button"
                              onClick={() => {
                                setBranch(bName);
                                setBranchManuallyEdited(true);
                                if (gitUrl.trim()) {
                                  handleAutoDetectRepo(gitUrl, true, bName);
                                }
                              }}
                              className={cn(
                                "px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border transition-colors cursor-pointer",
                                branch === bName
                                  ? "bg-cyan-500/20 text-cyan-400 border-cyan-500/40"
                                  : isDark
                                  ? "bg-white/[0.03] text-zinc-400 border-white/10 hover:text-white hover:border-white/20"
                                  : "bg-slate-100 text-slate-600 border-slate-200 hover:text-slate-900"
                              )}
                            >
                              {bName}
                            </button>
                          ))}
                        </div>
                        {totalBranchPages > 1 && (
                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-[10px] text-zinc-500 font-mono">
                              Showing {(safePage - 1) * BRANCHES_PER_PAGE + 1}-{Math.min(safePage * BRANCHES_PER_PAGE, ghBranches.length)} of {ghBranches.length}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={safePage <= 1}
                                onClick={() => setBranchPage((p) => Math.max(1, p - 1))}
                                className={cn(
                                  "px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                  isDark
                                    ? "bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10"
                                    : "bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200"
                                )}
                              >
                                Prev
                              </button>
                              <span className="px-1.5 text-[10px] font-mono text-zinc-400">
                                {safePage}/{totalBranchPages}
                              </span>
                              <button
                                type="button"
                                disabled={safePage >= totalBranchPages}
                                onClick={() => setBranchPage((p) => Math.min(totalBranchPages, p + 1))}
                                className={cn(
                                  "px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                  isDark
                                    ? "bg-white/5 border-white/10 text-zinc-300 hover:bg-white/10"
                                    : "bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200"
                                )}
                              >
                                Next
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <label
                    className={cn(
                      "block text-xs font-bold uppercase tracking-wider mb-2",
                      isDark ? "text-zinc-300" : "text-slate-700"
                    )}
                  >
                    Root Directory
                  </label>
                  <input
                    type="text"
                    value={rootDirectory}
                    onChange={(e) => setRootDirectory(e.target.value)}
                    placeholder="/"
                    className={cn(
                      "w-full px-4 py-2.5 rounded-xl text-sm border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                      isDark
                        ? "bg-black/30 border-white/10 text-white"
                        : "bg-slate-50 border-slate-200 text-slate-900"
                    )}
                  />
                </div>
              </div>

              {detectedDetails && (detectedDetails.language || (detectedDetails.dependencies && detectedDetails.dependencies.length > 0)) && (
                <div
                  className={cn(
                    "p-3.5 rounded-xl border space-y-2.5 transition-all",
                    isDark
                      ? "bg-emerald-500/[0.04] border-emerald-500/20"
                      : "bg-emerald-50/60 border-emerald-200"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-500">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        Smart Inspection: {detectedBadge || detectedDetails.language}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
                      {detectedDetails.runtimeVersion && (
                        <span className={cn("px-2 py-0.5 rounded border", isDark ? "bg-black/30 border-white/10 text-zinc-300" : "bg-white border-slate-200 text-slate-700")}>
                          Runtime: {detectedDetails.runtimeVersion}
                        </span>
                      )}
                      {detectedDetails.packageManager && (
                        <span className={cn("px-2 py-0.5 rounded border", isDark ? "bg-black/30 border-white/10 text-zinc-300" : "bg-white border-slate-200 text-slate-700")}>
                          {detectedDetails.packageManager}
                          {detectedDetails.manifestFile ? ` (${detectedDetails.manifestFile})` : ""}
                        </span>
                      )}
                      {detectedDetails.defaultPort && (
                        <span className={cn("px-2 py-0.5 rounded border", isDark ? "bg-black/30 border-white/10 text-cyan-400" : "bg-white border-slate-200 text-cyan-700")}>
                          Port {detectedDetails.defaultPort}
                        </span>
                      )}
                    </div>
                  </div>

                  {detectedDetails.dependencies && detectedDetails.dependencies.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-zinc-400">
                        Detected Dependencies / Requirements ({detectedDetails.dependencies.length}):
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {detectedDetails.dependencies.slice(0, 12).map((dep) => (
                          <span
                            key={dep}
                            className={cn(
                              "px-2 py-0.5 rounded-md text-[11px] font-mono border",
                              isDark
                                ? "bg-black/40 border-white/10 text-zinc-300"
                                : "bg-white border-slate-200 text-slate-700"
                            )}
                          >
                            {dep}
                          </span>
                        ))}
                        {detectedDetails.dependencies.length > 12 && (
                          <span className="text-[11px] text-zinc-400 self-center">
                            +{detectedDetails.dependencies.length - 12} more
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {detectedDetails.hasGitDependencies && (
                    <p className="text-[11px] text-amber-400 font-medium">
                      Git-based package dependency detected (`git+https://`) - full toolchain with Git enabled automatically.
                    </p>
                  )}

                  {detectedDetails.isEol && (
                    <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-400 text-xs font-semibold">
                      EOL Security Policy: {detectedDetails.eolReason}
                    </div>
                  )}
                </div>
              )}
            </div>
            </>
            )}
          </div>

          {/* Section 2: Build & Release Configuration */}
          <div
            id="step-build"
            className={cn(
              "scroll-mt-24 rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
            {/* Header with Active Selection Pill */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-3 border-white/[0.06]">
              <div className="flex items-center gap-2.5">
                <Code2 className="w-5 h-5 text-cyan-400" />
                <h2
                  className={cn(
                    "text-base font-bold",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  2. Build &amp; Release Pipeline
                </h2>
              </div>

              {/* Active Selection Badge */}
              <div className={cn(
                "inline-flex items-center gap-2 px-2.5 py-1 rounded-xl border text-xs font-semibold shrink-0 self-start sm:self-auto",
                isDark ? "bg-cyan-500/10 border-cyan-500/25 text-cyan-400" : "bg-cyan-50 border-cyan-200 text-cyan-700"
              )}>
                <SiDocker className="w-3.5 h-3.5" />
                <span>
                  Engine: <strong>{sourceType === "IMAGE" ? "Direct Registry Pull" : "Dockerfile (BuildKit)"}</strong>
                </span>
              </div>
            </div>

            {/* NATIVE DOCKERFILE (REPO OR INLINE EDITOR) - Only shown for GIT mode */}
            {sourceType === "GIT" && (
              <div
                className={cn(
                  "p-4 rounded-xl border space-y-4",
                  isDark ? "bg-black/30 border-white/[0.06]" : "bg-slate-50 border-slate-200"
                )}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <span className={cn("text-xs font-bold uppercase tracking-wider", isDark ? "text-zinc-400" : "text-slate-600")}>
                    Dockerfile Source
                  </span>
                  <div className={cn(
                    "grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 rounded-xl border w-full sm:w-auto",
                    isDark ? "border-white/10 bg-black/40" : "border-slate-200 bg-white"
                  )}>
                    <button
                      type="button"
                      onClick={() => setDockerfileSource("REPO")}
                      className={cn(
                        "px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer text-center whitespace-nowrap truncate",
                        dockerfileSource === "REPO"
                          ? "bg-cyan-400 text-slate-950 font-bold shadow-xs"
                          : isDark
                          ? "text-zinc-400 hover:text-white"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      From Git Repo
                    </button>
                    <button
                      type="button"
                      onClick={() => setDockerfileSource("INLINE")}
                      className={cn(
                        "px-3 py-2 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-semibold transition-all cursor-pointer text-center whitespace-nowrap truncate",
                        dockerfileSource === "INLINE"
                          ? "bg-cyan-400 text-slate-950 font-bold shadow-xs"
                          : isDark
                          ? "text-zinc-400 hover:text-white"
                          : "text-slate-600 hover:text-slate-900"
                      )}
                    >
                      Write / Edit Inline
                    </button>
                  </div>
                </div>

                {dockerfileSource === "REPO" ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Dockerfile Path in Repository
                      </label>
                      <input
                        type="text"
                        value={dockerfilePath}
                        onChange={(e) => setDockerfilePath(e.target.value)}
                        placeholder="Dockerfile"
                        className={cn(
                          "w-full px-3 py-2 rounded-xl text-xs border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                          isDark
                            ? "bg-black/30 border-white/10 text-white"
                            : "bg-white border-slate-200 text-slate-900"
                        )}
                      />
                      <p className="text-[11px] text-zinc-500 mt-1">
                        Auto-reads <code>Dockerfile</code> from your Git repository root or subfolder (e.g. <code>docker/Dockerfile</code>).
                      </p>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Container Exposed Port
                      </label>
                      <input
                        type="number"
                        value={appPort}
                        onChange={(e) => setAppPort(Number(e.target.value))}
                        placeholder="80"
                        className={cn(
                          "w-full px-3 py-2 rounded-xl text-xs border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                          isDark
                            ? "bg-black/30 border-white/10 text-white"
                            : "bg-white border-slate-200 text-slate-900"
                        )}
                      />
                      <p className="text-[11px] text-zinc-500 mt-1">
                        TCP port exposed by your Dockerfile (e.g. 80, 3000, 8080).
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <span className={cn("text-[11px] font-medium shrink-0", isDark ? "text-zinc-400" : "text-slate-500")}>
                        Quick Templates:
                      </span>
                      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-1.5">
                        {DOCKERFILE_TEMPLATES.map((tpl) => {
                          const isSelectedTpl = inlineDockerfile.trim() === tpl.content.trim();
                          return (
                            <button
                              key={tpl.label}
                              type="button"
                              onClick={() => {
                                setInlineDockerfile(tpl.content);
                                setAppPort(tpl.port);
                                setDockerfileManuallyEdited(false);
                              }}
                              className={cn(
                                "px-2.5 py-1.5 sm:py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer text-center truncate",
                                isSelectedTpl
                                  ? "bg-cyan-500/20 border-cyan-500/50 text-cyan-400"
                                  : isDark
                                  ? "bg-white/5 border-white/10 text-zinc-300 hover:bg-cyan-500/15 hover:border-cyan-500/30 hover:text-cyan-400"
                                  : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                              )}
                            >
                              {tpl.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      Tip: BuildKit builds this Dockerfile directly. Make sure <code className="text-cyan-400 font-mono">COPY . .</code> runs before any build command (e.g. <code className="text-cyan-400 font-mono">npm run build</code>).
                    </p>

                    <MacCodeEditor
                      value={inlineDockerfile}
                      onChange={(val) => {
                        setInlineDockerfile(val);
                        setDockerfileManuallyEdited(true);
                      }}
                      filename="Dockerfile"
                      badge="custom-container"
                      placeholder="FROM node:22-alpine..."
                      rows={11}
                      isDark={isDark}
                      textColorClassName={isDark ? "text-emerald-300 placeholder-zinc-600" : "text-slate-800 placeholder-slate-400"}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                          Container Exposed Port
                        </label>
                        <input
                          type="number"
                          value={appPort}
                          onChange={(e) => setAppPort(Number(e.target.value))}
                          placeholder="3000"
                          className={cn(
                            "w-full px-3 py-2 rounded-xl text-xs border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                            isDark
                              ? "bg-black/30 border-white/10 text-white"
                              : "bg-white border-slate-200 text-slate-900"
                          )}
                        />
                      </div>
                      <div className="flex items-end pb-2">
                        <p className="text-[11px] text-zinc-500">
                          Your custom Dockerfile will be built directly with BuildKit and packaged into your container image.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Pre-Deploy / Release Command (Database Migration) */}
            <div
              className={cn(
                "p-4 rounded-xl border space-y-2",
                isDark ? "bg-black/30 border-white/[0.06]" : "bg-slate-50 border-slate-200"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className={cn("text-xs font-bold uppercase tracking-wider flex items-center gap-1.5", isDark ? "text-zinc-300" : "text-slate-700")}>
                  <Rocket className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Pre-Deploy / Release Command (Optional)</span>
                </label>
                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                  Auto Rollback on Failure
                </span>
              </div>
              <input
                type="text"
                value={preDeployCommand}
                onChange={(e) => setPreDeployCommand(e.target.value)}
                placeholder="e.g. php artisan migrate --force or npx prisma migrate deploy"
                className={cn(
                  "w-full px-3.5 py-2.5 rounded-xl text-xs font-mono border transition-colors focus:outline-none focus:border-cyan-400",
                  isDark
                    ? "bg-[#0a0a0c] border-white/10 text-white placeholder-zinc-500"
                    : "bg-white border-slate-200 text-slate-900 placeholder-slate-400"
                )}
              />
              <p className="text-[11px] text-zinc-500">
                Runs inside an isolated Kubernetes Job using your new image &amp; environment variables before traffic switches. If it exits with an error, rollout is automatically aborted so your live web never goes down.
              </p>
            </div>

            {/* Advanced Production Options (Collapsible so main flow stays clean) */}
            <div
              className={cn(
                "rounded-xl border transition-colors",
                isDark ? "bg-black/20 border-white/[0.06]" : "bg-slate-50/70 border-slate-200"
              )}
            >
              <button
                type="button"
                onClick={() => setShowAdvancedOptions(!showAdvancedOptions)}
                className="w-full p-4 flex items-center justify-between gap-3 text-left cursor-pointer"
              >
                <div className="min-w-0">
                  <span className={cn("text-xs font-bold uppercase tracking-wider block", isDark ? "text-zinc-300" : "text-slate-700")}>
                    Advanced Production Options (Optional)
                  </span>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Health check probe, persistent disk mount, Docker build cache, and PR preview deployments.
                  </p>
                </div>
                <span className="text-xs font-bold text-cyan-400 shrink-0 min-w-[88px] text-right">
                  {showAdvancedOptions ? "Hide ▲" : "Configure ▼"}
                </span>
              </button>

              {showAdvancedOptions && (
                <div className={cn("px-4 pb-4 pt-3 border-t space-y-4", isDark ? "border-white/[0.06]" : "border-slate-200")}>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Health Check Path
                      </label>
                      <input
                        type="text"
                        value={healthCheckPath}
                        onChange={(e) => setHealthCheckPath(e.target.value)}
                        placeholder="/health or /"
                        className={cn(
                          "w-full h-[42px] px-3.5 rounded-xl text-xs border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                          isDark ? "bg-black/40 border-white/10 text-white" : "bg-white border-slate-200 text-slate-900"
                        )}
                      />
                      <p className="text-[10px] text-zinc-500 mt-1">Zero-downtime readiness probe</p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Persistent Volume Path
                      </label>
                      <input
                        type="text"
                        value={persistentVolumePath}
                        onChange={(e) => setPersistentVolumePath(e.target.value)}
                        placeholder="/var/www/html/storage"
                        className={cn(
                          "w-full h-[42px] px-3.5 rounded-xl text-xs border font-mono transition-colors focus:outline-none focus:border-cyan-400",
                          isDark ? "bg-black/40 border-white/10 text-white" : "bg-white border-slate-200 text-slate-900"
                        )}
                      />
                      <p className="text-[10px] text-zinc-500 mt-1">Mount permanent disk across redeploys</p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1.5">
                        Volume Size (GB)
                      </label>
                      <Select
                        value={persistentVolumeGb}
                        onChange={(val) => setPersistentVolumeGb(Number(val))}
                        className="h-[42px] px-3.5 py-0 text-xs font-mono"
                        options={[
                          { value: 0, label: "Disabled (Ephemeral)" },
                          { value: 1, label: "1 GB Persistent Disk" },
                          { value: 5, label: "5 GB Persistent Disk" },
                          { value: 10, label: "10 GB Persistent Disk" },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className={cn("p-3 rounded-xl border", isDark ? "bg-black/30 border-white/[0.06]" : "bg-white border-slate-200")}>
                      <AdminCheckbox
                        checked={enableBuildCache}
                        onChange={setEnableBuildCache}
                        label={
                          <div>
                            <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>Registry Layer Build Cache</div>
                            <div className="text-[10px] text-zinc-500 font-normal">Cache Docker layers in cluster registry for faster rebuilds</div>
                          </div>
                        }
                      />
                    </div>

                    <div className={cn("p-3 rounded-xl border", isDark ? "bg-black/30 border-white/[0.06]" : "bg-white border-slate-200")}>
                      <AdminCheckbox
                        checked={prPreviewEnabled}
                        onChange={setPrPreviewEnabled}
                        label={
                          <div>
                            <div className={cn("text-xs font-bold", isDark ? "text-white" : "text-slate-900")}>PR Preview Environments</div>
                            <div className="text-[10px] text-zinc-500 font-normal">Auto-deploy temporary preview URLs on Pull Requests</div>
                          </div>
                        }
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Section 3: Compute Plan Selection (Matching Managed App 100%) */}
          <div
            className={cn(
              "rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 border-b pb-3 border-white/[0.06]">
              <div className="flex items-center gap-2.5">
                <Cpu className="w-5 h-5 text-cyan-400 shrink-0" />
                <h2
                  className={cn(
                    "text-base font-bold tracking-tight",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  3. Compute Tier &amp; Plan
                </h2>
              </div>
              <span className={cn("text-xs font-medium shrink-0", isDark ? "text-zinc-400" : "text-slate-500")}>
                10 GB SSD Storage Included
              </span>
            </div>

            <div className="space-y-2.5">
              {availablePlans.map((plan) => {
                const isSelected = selectedPlan.planCode === plan.planCode;
                const isPlanDisabled = Boolean(
                  clusterCapacity &&
                    (!clusterCapacity.available ||
                      clusterCapacity.status === "FULL" ||
                      clusterCapacity.status === "OFFLINE" ||
                      (clusterCapacity.totalMemoryMb > 0 &&
                        clusterCapacity.totalMemoryMb -
                          clusterCapacity.allocatedMemoryMb <
                          plan.memoryMb))
                );

                return (
                  <div
                    key={plan.planCode}
                    onClick={() => !isPlanDisabled && setSelectedPlan(plan)}
                    className={cn(
                      "relative p-4 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4",
                      isPlanDisabled
                        ? "opacity-60 cursor-not-allowed border-dashed bg-white/[0.01]"
                        : "cursor-pointer",
                      isSelected && !isPlanDisabled
                        ? isDark
                          ? "bg-cyan-500/10 border-cyan-400 ring-1 ring-cyan-400/40 shadow-md"
                          : "bg-cyan-50/90 border-cyan-500 ring-1 ring-cyan-500/30 shadow-xs"
                        : isDark
                        ? "bg-[#09090b] border-white/[0.08] hover:border-white/[0.16] hover:bg-white/[0.02]"
                        : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 shadow-2xs"
                    )}
                  >
                    <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                      <div
                        className={cn(
                          "w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-all shadow-2xs",
                          isSelected && !isPlanDisabled
                            ? activeFrameworkObj.bgColor
                            : isDark
                            ? "bg-white/[0.03] border-white/[0.08]"
                            : "bg-slate-100 border-slate-200"
                        )}
                      >
                        <ActiveFwIcon
                          className={cn(
                            "w-5 h-5",
                            isSelected && !isPlanDisabled
                              ? activeFrameworkObj.color
                              : isDark
                              ? "text-zinc-400"
                              : "text-slate-500"
                          )}
                        />
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h4
                            className={cn(
                              "text-sm font-bold tracking-tight",
                              isDark ? "text-white" : "text-slate-900"
                            )}
                          >
                            {activeFrameworkObj.name} ({plan.planCode})
                          </h4>
                          {plan.popular && !isPlanDisabled && (
                            <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider bg-cyan-400 text-slate-950">
                              Popular
                            </span>
                          )}
                        </div>
                        <p
                          className={cn(
                            "text-xs leading-relaxed line-clamp-1",
                            isDark ? "text-zinc-400" : "text-slate-500"
                          )}
                        >
                          {activeFrameworkObj.name} with {plan.cpuShares} CPU and {plan.memoryMb >= 1024 ? `${plan.memoryMb / 1024}GB` : `${plan.memoryMb}MB`} RAM
                        </p>
                        <div className="flex items-center gap-x-2.5 sm:gap-x-3 gap-y-1 mt-1 text-[11px] text-[var(--text-muted)] font-medium flex-wrap">
                          <span className="flex items-center gap-1 whitespace-nowrap shrink-0">
                            <Cpu className="w-3 h-3 text-cyan-400" />
                            {plan.cpuLabel}
                          </span>
                          <span className="shrink-0 text-zinc-500">•</span>
                          <span className="flex items-center gap-1 whitespace-nowrap shrink-0">
                            <Zap className="w-3 h-3 text-cyan-400" />
                            {plan.ramLabel}
                          </span>
                          <span className="shrink-0 text-zinc-500">•</span>
                          <span
                            className={cn(
                              "font-bold whitespace-nowrap shrink-0",
                              isDark ? "text-zinc-200" : "text-slate-800"
                            )}
                          >
                            {formatRupiah(plan.monthlyPrice)}/month
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 self-stretch sm:self-auto pt-2 sm:pt-0 border-t sm:border-0 border-inherit">
                      {/* Stock / Capacity Status Badge */}
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border",
                          isPlanDisabled
                            ? isDark
                              ? "bg-red-500/10 text-red-400 border-red-500/20"
                              : "bg-red-50 text-red-700 border-red-200"
                            : isDark
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        )}
                      >
                        <span
                          className={cn(
                            "w-1.5 h-1.5 rounded-full",
                            isPlanDisabled
                              ? "bg-red-400"
                              : "bg-emerald-400 animate-pulse"
                          )}
                        />
                        {isPlanDisabled ? "Full Capacity" : "Available"}
                      </span>

                      <div
                        className={cn(
                          "w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all",
                          isSelected && !isPlanDisabled
                            ? "border-cyan-400 bg-cyan-400/20 shadow-xs"
                            : isDark
                            ? "border-zinc-600"
                            : "border-slate-300"
                        )}
                      >
                        {isSelected && !isPlanDisabled && (
                          <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-xs shadow-cyan-400/60" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 4: App Identity & Configuration */}
          {/* Section 3: App Identity & Environment Variables */}
          <div
            id="step-deploy"
            className={cn(
              "scroll-mt-24 rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-4",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
            <div className="flex items-center gap-2.5 border-b pb-3 border-white/[0.06]">
              <Globe className="w-5 h-5 text-cyan-400" />
              <h2
                className={cn(
                  "text-base font-bold",
                  isDark ? "text-white" : "text-slate-900"
                )}
              >
                3. App Identity &amp; Environment Variables
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  className={cn(
                    "block text-xs font-bold uppercase tracking-wider mb-2",
                    isDark ? "text-zinc-300" : "text-slate-700"
                  )}
                >
                  Application Name <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="e.g. my-laravel-app"
                  className={cn(
                    "w-full px-4 py-2.5 rounded-xl text-sm border transition-colors focus:outline-none focus:border-cyan-400",
                    isDark
                      ? "bg-black/30 border-white/10 text-white"
                      : "bg-slate-50 border-slate-200 text-slate-900"
                  )}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label
                    className={cn(
                      "block text-xs font-bold uppercase tracking-wider",
                      isDark ? "text-zinc-300" : "text-slate-700"
                    )}
                  >
                    Auto Subdomain <span className="text-rose-400">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={handleRegenerateSubdomain}
                    className="text-[11px] text-cyan-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Regenerate</span>
                  </button>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    required
                    value={subdomain}
                    suppressHydrationWarning
                    onChange={(e) =>
                      setSubdomain(
                        e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")
                      )
                    }
                    placeholder="e.g. web-a0gt"
                    className={cn(
                      "w-full px-3.5 py-2.5 rounded-xl border text-sm font-mono font-medium transition-all focus:outline-none focus:ring-2 focus:ring-cyan-400/20 focus:border-cyan-400",
                      isDark
                        ? "bg-black/30 border-white/10 text-white placeholder-zinc-500"
                        : "bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400"
                    )}
                  />
                </div>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Prefix for <span className="font-mono text-cyan-400">*.app.masdikacloud.my.id</span>
                </p>
              </div>
            </div>

            {/* Live Domain Preview Alert */}
            <div
              className={cn(
                "p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs",
                isDark
                  ? "bg-cyan-500/10 border-cyan-500/20 text-cyan-300"
                  : "bg-cyan-50 border-cyan-200 text-cyan-800"
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium shrink-0">
                  <Lock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>Target HTTPS URL:</span>
                </span>
                <span className="text-[10px] uppercase font-bold shrink-0 bg-cyan-400/20 px-2 py-0.5 rounded sm:hidden">
                  Auto SSL Active
                </span>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-2 min-w-0">
                <strong className="font-mono text-xs font-bold text-cyan-400 break-all leading-normal" suppressHydrationWarning>
                  https://{previewDomain}
                </strong>
                <span className="hidden sm:inline-block text-[10px] uppercase font-bold shrink-0 bg-cyan-400/20 px-2 py-0.5 rounded">
                  Auto SSL Active
                </span>
              </div>
            </div>

            {/* Environment Variables (Key-Value Builder + Raw .env Paste) */}
            <div className="pt-3 border-t border-white/[0.06] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Environment Variables</span>
                  </label>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    Mounted into Kubernetes Pod OS env at runtime (overrides any static <code className="font-mono text-cyan-400">.env</code> baked in the image).
                  </p>
                </div>

                <div className={cn(
                  "inline-flex p-0.5 rounded-lg border self-start sm:self-auto shrink-0",
                  isDark ? "bg-black/40 border-white/10" : "bg-slate-100 border-slate-200"
                )}>
                  <button
                    type="button"
                    onClick={() => setEnvEditorMode("kv")}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer",
                      envEditorMode === "kv"
                        ? "bg-cyan-400 text-slate-950 font-bold"
                        : isDark ? "text-zinc-400 hover:text-white" : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    Key-Value
                  </button>
                  <button
                    type="button"
                    onClick={() => setEnvEditorMode("raw")}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer",
                      envEditorMode === "raw"
                        ? "bg-cyan-400 text-slate-950 font-bold"
                        : isDark ? "text-zinc-400 hover:text-white" : "text-slate-600 hover:text-slate-900"
                    )}
                  >
                    Raw .env
                  </button>
                </div>
              </div>

              {envEditorMode === "kv" ? (() => {
                const parsedRows = envVars
                  .split(/\r?\n/)
                  .filter((line) => line.trim() && !line.trim().startsWith("#"))
                  .map((line) => {
                    const eqIdx = line.indexOf("=");
                    if (eqIdx === -1) return { key: line.trim(), value: "" };
                    return {
                      key: line.slice(0, eqIdx).trim(),
                      value: line.slice(eqIdx + 1),
                    };
                  });
                const rowsToRender = parsedRows.length > 0 ? parsedRows : [{ key: "", value: "" }];

                const commitRows = (nextRows: { key: string; value: string }[]) => {
                  const serialized = nextRows
                    .filter((r) => r.key.trim() !== "" || r.value !== "")
                    .map((r) => `${r.key.trim()}=${r.value}`)
                    .join("\n");
                  setEnvVars(serialized);
                };

                return (
                  <div className="space-y-2">
                    {rowsToRender.map((row, idx) => {
                      const isRevealed = Boolean(revealedEnvRows[idx]);
                      return (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <input
                            type="text"
                            value={row.key}
                            onChange={(e) => {
                              const next = [...rowsToRender];
                              next[idx] = { ...next[idx], key: e.target.value.replace(/\s+/g, "_") };
                              commitRows(next);
                            }}
                            placeholder="APP_ENV"
                            className={cn(
                              "sm:col-span-5 px-3 py-2 rounded-xl border text-xs font-mono focus:outline-none focus:border-cyan-400",
                              isDark ? "bg-black/30 border-white/10 text-cyan-300 placeholder-zinc-600" : "bg-slate-50 border-slate-200 text-slate-900"
                            )}
                          />
                          <div className="sm:col-span-6 relative flex items-center">
                            <input
                              type={isRevealed ? "text" : "password"}
                              autoComplete="off"
                              value={row.value}
                              onChange={(e) => {
                                const next = [...rowsToRender];
                                next[idx] = { ...next[idx], value: e.target.value };
                                commitRows(next);
                              }}
                              placeholder="value"
                              className={cn(
                                "w-full pl-3 pr-9 py-2 rounded-xl border text-xs font-mono focus:outline-none focus:border-cyan-400",
                                isDark ? "bg-black/30 border-white/10 text-white placeholder-zinc-600" : "bg-slate-50 border-slate-200 text-slate-900"
                              )}
                            />
                            <button
                              type="button"
                              onClick={() => setRevealedEnvRows((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                              className="absolute right-2.5 text-zinc-500 hover:text-zinc-300 cursor-pointer"
                              title={isRevealed ? "Hide value" : "Show value"}
                            >
                              {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const next = rowsToRender.filter((_, rIdx) => rIdx !== idx);
                              commitRows(next);
                            }}
                            className={cn(
                              "sm:col-span-1 p-2 rounded-xl border flex items-center justify-center cursor-pointer transition-colors",
                              isDark ? "border-white/10 text-zinc-400 hover:text-rose-400 hover:border-rose-500/30" : "border-slate-200 text-slate-500 hover:text-rose-600"
                            )}
                            title="Remove variable"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const base = parsedRows.length > 0 ? parsedRows : [];
                          setEnvVars([...base.map((r) => `${r.key}=${r.value}`), "NEW_KEY="].join("\n"));
                        }}
                        className={cn(
                          "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors",
                          isDark ? "bg-white/5 border-white/10 text-cyan-400 hover:bg-cyan-500/10" : "bg-slate-100 border-slate-200 text-cyan-700 hover:bg-cyan-50"
                        )}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Variable</span>
                      </button>
                      <span className="text-[11px] text-zinc-500">
                        Tip: Switch to <strong>Raw .env</strong> to paste a full <code className="font-mono">.env</code> file at once.
                      </span>
                    </div>
                  </div>
                );
              })() : (
                <MacCodeEditor
                  value={envVars}
                  onChange={setEnvVars}
                  filename=".env"
                  badge="KEY=VALUE per line"
                  placeholder={"APP_KEY=base64:...\nDB_CONNECTION=mysql\nDB_HOST=192.168.79.20"}
                  rows={5}
                  isDark={isDark}
                />
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Sticky Summary & Commitment Breakdown (Exact Match with Gambar 2 / Managed App) */}
        <div className="lg:col-span-1 lg:sticky lg:top-24 space-y-4">
          <div
            className={cn(
              "rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-5",
              isDark ? "bg-[#09090b] border-white/[0.08]" : "bg-white border-slate-200/90"
            )}
          >
            <div>
              <h3
                className={cn(
                  "text-base sm:text-lg font-bold tracking-tight",
                  isDark ? "text-white" : "text-slate-900"
                )}
              >
                Deployment Summary
              </h3>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <p
                  className={cn(
                    "text-[11px] font-semibold uppercase tracking-wider mb-1.5",
                    isDark ? "text-zinc-500" : "text-slate-400"
                  )}
                >
                  App Type
                </p>
                <div
                  className={cn(
                    "flex items-center gap-2 font-bold text-sm",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  <span
                    className={cn(
                      "w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border shadow-2xs",
                      activeFrameworkObj.bgColor
                    )}
                  >
                    <ActiveFwIcon
                      className={cn("w-3.5 h-3.5", activeFrameworkObj.color)}
                    />
                  </span>
                  <span>{activeFrameworkObj.name}</span>
                </div>
              </div>

              <div>
                <p
                  className={cn(
                    "text-[11px] font-semibold uppercase tracking-wider mb-1",
                    isDark ? "text-zinc-500" : "text-slate-400"
                  )}
                >
                  Template
                </p>
                <p
                  className={cn(
                    "font-bold text-sm",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  {activeFrameworkObj.name} ({selectedPlan.planCode})
                </p>
              </div>

              <div>
                <p
                  className={cn(
                    "text-[11px] font-semibold uppercase tracking-wider mb-1",
                    isDark ? "text-zinc-500" : "text-slate-400"
                  )}
                >
                  Connection Mode
                </p>
                <p
                  className={cn(
                    "font-bold text-sm",
                    isDark ? "text-white" : "text-slate-900"
                  )}
                >
                  Web HTTPS + Auto SSL (Let&apos;s Encrypt)
                </p>
              </div>

              <div
                className={cn(
                  "pt-4 border-t space-y-2",
                  isDark ? "border-white/[0.08]" : "border-slate-100"
                )}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      "text-sm font-bold",
                      isDark ? "text-zinc-400" : "text-slate-500"
                    )}
                  >
                    Estimated Cost
                  </span>
                  <div className="text-right">
                    {appliedVoucher && effectiveMonthlyCost !== currentCost && (
                      <div className={cn("text-xs font-mono line-through", isDark ? "text-zinc-500" : "text-slate-400")}>
                        {formatRupiah(currentCost)}/month
                      </div>
                    )}
                    <span className="text-xl sm:text-2xl font-black text-cyan-400 font-mono tracking-tight">
                      {formatRupiah(effectiveMonthlyCost)}/month
                    </span>
                  </div>
                </div>
                <div
                  className={cn(
                    "text-[11px]",
                    isDark ? "text-zinc-500" : "text-slate-400"
                  )}
                >
                  Billed hourly · ~{formatRupiah(effectiveHourlyRate)}/hr (PAYG)
                </div>
              </div>

              <ServiceVoucherInput
                serviceType="APP_PLATFORM"
                planName={selectedPlan.planCode}
                baseMonthlyPrice={currentCost}
                baseHourlyRate={currentHourlyRate}
                appliedVoucher={appliedVoucher}
                onApply={setAppliedVoucher}
                onRemove={() => setAppliedVoucher(null)}
              />

              {/* Balance check & Commitment Breakdown (Exact match of Managed App) */}
              <div
                className={cn(
                  "pt-3 border-t space-y-2",
                  isDark ? "border-white/[0.08]" : "border-slate-100"
                )}
              >
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span
                      className={isDark ? "text-zinc-400" : "text-slate-600"}
                    >
                      Account Balance:
                    </span>
                    <span
                      className={cn(
                        "font-bold font-mono",
                        !isBalanceInsufficient
                          ? isDark
                            ? "text-emerald-400"
                            : "text-emerald-600"
                          : isDark
                          ? "text-red-400"
                          : "text-red-600"
                      )}
                    >
                      {loadingBalance ? "..." : formatRupiah(userBalance)}
                    </span>
                  </div>

                  {activeCommitment > 0 && (
                    <div
                      className={cn(
                        "flex items-center justify-between text-[11px]",
                        isDark ? "text-zinc-400" : "text-slate-600"
                      )}
                    >
                      <span>Active Services Commitment:</span>
                      <span
                        className={cn(
                          "font-mono font-medium",
                          isDark ? "text-zinc-300" : "text-slate-700"
                        )}
                      >
                        {formatRupiah(activeCommitment)}/mo
                      </span>
                    </div>
                  )}

                  <div
                    className={cn(
                      "flex items-center justify-between text-[11px]",
                      isDark ? "text-zinc-400" : "text-slate-600"
                    )}
                  >
                    <span>New App Estimate:</span>
                    <span
                      className={cn(
                        "font-mono font-medium",
                        isDark ? "text-zinc-300" : "text-slate-700"
                      )}
                    >
                      {formatRupiah(currentCost)}/mo
                    </span>
                  </div>

                  {appliedVoucher && appliedVoucher.discountMonthly > 0 && (
                    <div className="flex items-center justify-between text-[11px] text-emerald-400 font-semibold">
                      <span>Promo Discount ({appliedVoucher.code}):</span>
                      <span className="font-mono">- {formatRupiah(appliedVoucher.discountMonthly)}/mo</span>
                    </div>
                  )}

                  <div
                    className={cn(
                      "flex items-center justify-between text-xs pt-1.5 border-t font-semibold",
                      isDark ? "border-white/[0.06]" : "border-slate-200"
                    )}
                  >
                    <span
                      className={isDark ? "text-zinc-300" : "text-slate-700"}
                    >
                      Total Required Balance:
                    </span>
                    <span
                      className={cn(
                        "font-mono font-bold",
                        !isBalanceInsufficient
                          ? isDark
                            ? "text-cyan-400"
                            : "text-cyan-600"
                          : isDark
                          ? "text-red-400"
                          : "text-red-600"
                      )}
                    >
                      {formatRupiah(totalRequiredBalance)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Insufficient Balance Alert */}
              {isBalanceInsufficient && (
                <div
                  className={cn(
                    "p-3.5 rounded-xl border text-xs space-y-2 transition-colors",
                    isDark
                      ? "bg-red-500/15 border-red-500/35 text-red-200"
                      : "bg-red-50 border-red-300 text-red-950 shadow-xs"
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className={cn(
                        "w-4 h-4 shrink-0 mt-0.5",
                        isDark ? "text-red-400" : "text-red-600"
                      )}
                    />
                    <div>
                      <p
                        className={cn(
                          "font-bold tracking-tight text-xs",
                          isDark ? "text-red-300" : "text-red-900"
                        )}
                      >
                        Insufficient Account Balance
                      </p>
                      <p
                        className={cn(
                          "text-[11px] mt-0.5 leading-relaxed",
                          isDark ? "text-red-200/90" : "text-red-800"
                        )}
                      >
                        Orders require sufficient balance to cover the accumulated
                        monthly commitment of your active services plus this app.
                      </p>
                    </div>
                  </div>
                  <div
                    className={cn(
                      "pl-6.5 pt-2 flex items-center justify-between border-t",
                      isDark ? "border-red-500/25" : "border-red-200"
                    )}
                  >
                    <span
                      className={cn(
                        "text-[11px] font-semibold",
                        isDark ? "text-red-200" : "text-red-900"
                      )}
                    >
                      Shortfall:{" "}
                      <strong
                        className={cn(
                          isDark
                            ? "text-red-300 font-extrabold"
                            : "text-red-700 font-extrabold"
                        )}
                      >
                        {formatRupiah(shortfall)}
                      </strong>
                    </span>
                    <Link
                      href="/dashboard/topup"
                      className={cn(
                        "font-bold underline transition-colors text-xs inline-flex items-center gap-1",
                        isDark
                          ? "text-red-300 hover:text-white"
                          : "text-red-700 hover:text-red-950"
                      )}
                    >
                      Top Up Balance →
                    </Link>
                  </div>
                </div>
              )}

              {/* Service Disabled Alert */}
              {isServiceDisabled && (
                <div
                  className={cn(
                    "rounded-xl p-3.5 border text-xs space-y-1.5",
                    isDark
                      ? "bg-rose-500/10 border-rose-500/20 text-rose-300"
                      : "bg-rose-50 border-rose-200 text-rose-800"
                  )}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                    <span>Service Temporarily Disabled</span>
                  </div>
                  <p className="text-[11px] leading-relaxed opacity-90">
                    New App Platform deployments are currently disabled by administrator.
                  </p>
                </div>
              )}

              {/* Cluster Full / Capacity Alert */}
              {(isClusterFull || isPlanExceedsCapacity) && !isServiceDisabled && (
                <div
                  className={cn(
                    "rounded-xl p-3.5 border text-xs space-y-1.5",
                    isDark
                      ? "bg-amber-500/10 border-amber-500/20 text-amber-300"
                      : "bg-amber-50 border-amber-200 text-amber-800"
                  )}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                    <span>
                      {isClusterFull
                        ? "Cluster at Full Capacity"
                        : "Plan Exceeds Server Capacity"}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed opacity-90">
                    {clusterCapacity?.userMessage ||
                      "Server resources (8 Core CPU / 16 GB RAM / 100 GB SSD) are fully allocated. Please choose a smaller flavor or wait until resources are freed."}
                  </p>
                </div>
              )}

              <ServiceTermsCheckbox checked={termsAccepted} onChange={setTermsAccepted} />

              {/* Deploy Button (Matching Gambar 2 / Managed App Rocket Style) */}
              <button
                type="submit"
                disabled={
                  loading ||
                  !termsAccepted ||
                  isBalanceInsufficient ||
                  isClusterFull ||
                  isPlanExceedsCapacity ||
                  isServiceDisabled
                }
                className={cn(
                  "w-full py-3.5 px-5 rounded-xl font-bold text-sm text-slate-950 transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]",
                  "bg-cyan-400 hover:bg-cyan-300 shadow-cyan-400/25"
                )}
              >
                <Rocket
                  className={cn("w-4 h-4", loading && "animate-spin")}
                />
                <span>
                  {loading
                    ? "Deploying App..."
                    : isServiceDisabled
                    ? "Service Disabled"
                    : isClusterFull
                    ? "Cluster at Full Capacity"
                    : isPlanExceedsCapacity
                    ? "Selected Plan Exceeds Capacity"
                    : "Deploy App"}
                </span>
              </button>

              <div className="space-y-2 pt-2 text-[11px] text-[var(--text-muted)] leading-relaxed">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Web Dashboard with Automated Let&apos;s Encrypt SSL</span>
                </div>
                <div className="flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>Automated Git CI/CD Build &amp; Rolling Deploy</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
