"use client";

import React, { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { AlertCircle, Loader2, RefreshCw, Terminal as TerminalIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface PodInteractiveTerminalProps {
  appId: number | string;
  subdomain: string;
  isRunning: boolean;
  isDark: boolean;
  wsEndpoint?: string;
  quickCommand?: { cmd: string; nonce: number } | null;
  onSwitchToOneShot?: () => void;
}

function getTerminalTheme(isDark: boolean) {
  return isDark
    ? {
        background: "#090d16",
        foreground: "#e2e8f0",
        cursor: "#22d3ee",
        selectionBackground: "rgba(34, 211, 238, 0.25)",
      }
    : {
        background: "#ffffff",
        foreground: "#0f172a",
        cursor: "#0891b2",
        selectionBackground: "rgba(8, 145, 178, 0.16)",
        black: "#0f172a",
        red: "#dc2626",
        green: "#059669",
        yellow: "#d97706",
        blue: "#0284c7",
        magenta: "#9333ea",
        cyan: "#0891b2",
        white: "#475569",
        brightBlack: "#64748b",
        brightRed: "#ef4444",
        brightGreen: "#10b981",
        brightYellow: "#f59e0b",
        brightBlue: "#0ea5e9",
        brightMagenta: "#a855f7",
        brightCyan: "#06b6d4",
        brightWhite: "#0f172a",
      };
}

export default function PodInteractiveTerminal({
  appId,
  subdomain,
  isRunning,
  isDark,
  wsEndpoint,
  quickCommand,
}: PodInteractiveTerminalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const isDarkRef = useRef(isDark);
  const [status, setStatus] = useState<"idle" | "connecting" | "connected" | "disconnected" | "error">("idle");
  const [statusMsg, setStatusMsg] = useState<string>("");
  const [reconnectTick, setReconnectTick] = useState(0);

  // Hot-swap terminal theme on Dark/Light mode switch WITHOUT tearing down WebSocket or losing PTY session
  useEffect(() => {
    isDarkRef.current = isDark;
    if (termRef.current) {
      termRef.current.options.theme = getTerminalTheme(isDark);
    }
  }, [isDark]);

  // Send preset command directly into active PTY when connected
  useEffect(() => {
    if (!quickCommand?.cmd || status !== "connected") return;
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "input", data: `${quickCommand.cmd}\r` }));
      termRef.current?.focus();
    }
  }, [quickCommand, status]);

  useEffect(() => {
    if (!isRunning || !containerRef.current) {
      setStatus("idle");
      return;
    }

    const term = new Terminal({
      cursorBlink: true,
      disableStdin: true,
      fontSize: 13,
      lineHeight: 1.35,
      fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      scrollback: 5000,
      theme: getTerminalTheme(isDarkRef.current),
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);
    if (containerRef.current.clientWidth > 0 && containerRef.current.clientHeight > 0) {
      fitAddon.fit();
    }

    termRef.current = term;
    fitRef.current = fitAddon;

    setStatus("connecting");
    setStatusMsg(`Connecting to ${subdomain} Linux PTY...`);

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const targetPath = wsEndpoint || `/api/app-platform-shell?appId=${encodeURIComponent(String(appId))}`;
    const wsUrl = `${proto}//${window.location.host}${targetPath}`;
    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    const sendResize = () => {
      try {
        const el = containerRef.current;
        if (!el || el.clientWidth === 0 || el.clientHeight === 0) return;
        const targetFontSize = el.clientWidth < 480 ? 11 : el.clientWidth < 768 ? 12 : 13;
        if (term.options.fontSize !== targetFontSize) {
          term.options.fontSize = targetFontSize;
        }
        fitAddon.fit();
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
        }
      } catch {}
    };

    // Keep Cloudflare/Traefik/Kubernetes WebSocket alive during long pauses (e.g. yum/dnf/apt updates)
    const keepAliveTimer = setInterval(() => {
      try {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      } catch {}
    }, 20_000);

    const enableInteractive = (podLabel?: string) => {
      term.options.disableStdin = false;
      setStatus("connected");
      setStatusMsg(podLabel ? `PTY: ${podLabel}` : "Live PTY");
      sendResize();
      requestAnimationFrame(() => sendResize());
      term.focus();
    };

    ws.onopen = () => {
      setStatusMsg("Initializing shell...");
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === "data" && typeof msg.data === "string") {
          if (term.options.disableStdin) {
            enableInteractive();
          }
          term.write(msg.data);
        } else if (msg.type === "ready") {
          enableInteractive(msg.podName);
        } else if (msg.type === "error") {
          term.options.disableStdin = true;
          setStatus("error");
          setStatusMsg(msg.message || "Failed to attach container PTY");
        } else if (msg.type === "exit") {
          term.options.disableStdin = true;
          setStatus("disconnected");
          setStatusMsg("Shell session closed");
        }
      } catch {}
    };

    ws.onerror = () => {
      term.options.disableStdin = true;
      setStatus("error");
      setStatusMsg("WebSocket PTY connection failed. Check reverse proxy / server WebSocket support.");
    };

    ws.onclose = () => {
      term.options.disableStdin = true;
      setStatus((prev) => (prev === "error" ? "error" : "disconnected"));
    };

    const dataDisposable = term.onData((data) => {
      if (!term.options.disableStdin && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "input", data }));
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      sendResize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      clearInterval(keepAliveTimer);
      resizeObserver.disconnect();
      dataDisposable.dispose();
      try {
        ws.close();
      } catch {}
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      wsRef.current = null;
    };
  }, [appId, subdomain, wsEndpoint, isRunning, reconnectTick]);

  if (!isRunning) {
    return (
      <div className={cn("p-6 font-mono text-xs min-h-[380px] flex items-center justify-center", isDark ? "bg-[#090d16] text-amber-400" : "bg-white text-amber-700")}>
        Container must be RUNNING to open an interactive Linux PTY shell session.
      </div>
    );
  }

  return (
    <div className={cn("flex flex-col min-w-0 transition-colors", isDark ? "bg-[#090d16]" : "bg-white")}>
      <div className={cn(
        "flex items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b text-[11px] font-mono transition-colors",
        isDark ? "border-white/[0.08] bg-[#0b101b]" : "border-slate-200 bg-slate-50/90"
      )}>
        <div className={cn("flex items-center gap-2 min-w-0 flex-1", isDark ? "text-zinc-400" : "text-slate-600")}>
          <TerminalIcon className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
          <span
            title={status === "connected" ? statusMsg || "Live PTY" : statusMsg || undefined}
            className={cn(
              "inline-flex items-center gap-1.5 font-semibold min-w-0 max-w-full",
              status === "connected"
                ? isDark ? "text-emerald-400" : "text-emerald-600"
                : status === "connecting"
                ? isDark ? "text-cyan-400" : "text-cyan-600"
                : status === "error"
                ? isDark ? "text-rose-400" : "text-rose-600"
                : isDark ? "text-amber-400" : "text-amber-600"
            )}
          >
            <span
              className={cn(
                "w-1.5 h-1.5 rounded-full shrink-0",
                status === "connected"
                  ? "bg-emerald-500 animate-pulse"
                  : status === "connecting"
                  ? "bg-cyan-500 animate-pulse"
                  : status === "error"
                  ? "bg-rose-500"
                  : "bg-amber-500"
              )}
            />
            <span className="truncate">
              {status === "connected"
                ? statusMsg || "Live PTY"
                : status === "connecting"
                ? "Connecting..."
                : status === "error"
                ? "Connection Failed"
                : "Disconnected"}
            </span>
          </span>
          <span className={cn("hidden lg:inline truncate", isDark ? "text-zinc-500" : "text-slate-400")}>
            - Tab autocomplete, Ctrl+C, arrow history &amp; interactive CLI supported
          </span>
        </div>
        <button
          type="button"
          onClick={() => setReconnectTick((t) => t + 1)}
          className={cn(
            "inline-flex items-center gap-1 px-2.5 py-0.5 rounded border transition-colors cursor-pointer shrink-0",
            isDark
              ? "border-white/10 bg-white/5 text-zinc-300 hover:text-white hover:bg-white/10"
              : "border-slate-200 bg-white text-slate-700 hover:text-slate-900 hover:bg-slate-100 shadow-2xs"
          )}
        >
          <RefreshCw className={cn("w-3 h-3", status === "connecting" && "animate-spin")} />
          <span>Reconnect</span>
        </button>
      </div>

      <div className={cn("relative w-full h-[340px] sm:h-[430px] p-2.5 sm:p-3 overflow-hidden transition-colors", isDark ? "bg-[#090d16]" : "bg-white")}>
        <div
          ref={containerRef}
          onClick={() => {
            if (status === "connected") termRef.current?.focus();
          }}
          className={cn(
            "w-full h-full transition-opacity duration-200",
            status === "connected" ? "opacity-100" : "opacity-0 pointer-events-none select-none"
          )}
        />

        {status !== "connected" && (
          <div className={cn(
            "absolute inset-0 flex flex-col items-center justify-center p-6 text-center",
            isDark ? "bg-[#090d16]/95" : "bg-white/95"
          )}>
            {status === "connecting" ? (
              <div className="space-y-3 max-w-sm">
                <Loader2 className="w-7 h-7 text-cyan-500 animate-spin mx-auto" />
                <div className={cn("text-xs font-mono font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                  {statusMsg || `Connecting to ${subdomain} PTY...`}
                </div>
                <p className={cn("text-[11px]", isDark ? "text-zinc-500" : "text-slate-500")}>
                  Allocating interactive Linux shell session. Input will unlock automatically once connected.
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-w-md">
                <AlertCircle className="w-7 h-7 text-rose-500 mx-auto" />
                <div className={cn("text-xs font-mono font-semibold", isDark ? "text-zinc-200" : "text-slate-800")}>
                  {statusMsg || "Terminal session disconnected"}
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setReconnectTick((t) => t + 1)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Reconnect PTY</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
