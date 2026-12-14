'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Cpu,
  FileText,
  Image as ImageIcon,
  Info,
  KeyRound,
  List,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Terminal,
  Wallet,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { HorizontalScrollRow } from '@/components/ui/HorizontalScrollRow';
import { AiToolIcon, type QuickstartDocId } from './AiToolIcons';

export type DocPageId =
  | 'overview'
  | 'authentication'
  | 'coding-tools'
  | 'openai'
  | 'responses'
  | 'images'
  | 'anthropic'
  | 'models'
  | 'pricing'
  | 'limits'
  | 'management';

interface PropRow {
  prop: string;
  type: string;
  desc: string;
}

interface EndpointCardItem {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  desc: string;
  badges?: string[];
}

interface ExampleTab {
  id: string;
  label: string;
  code: string;
}

interface AiGatewayDocsPortalProps {
  isDark: boolean;
  openaiBase: string;
  anthropicBase: string;
  mgmtBase: string;
  sampleModel: string;
  modelCount: number;
  imageModelCount: number;
  topupFeeRp: number;
}

const SIDEBAR_GROUPS: {
  title?: string;
  items: { id: DocPageId; label: string }[];
}[] = [
  {
    items: [
      { id: 'overview', label: 'Overview' },
      { id: 'authentication', label: 'Authentication' },
      { id: 'coding-tools', label: 'Coding tools' },
    ],
  },
  {
    title: 'Reference',
    items: [
      { id: 'openai', label: 'OpenAI compatible' },
      { id: 'responses', label: 'Responses API' },
      { id: 'images', label: 'Image generation' },
      { id: 'anthropic', label: 'Anthropic compatible' },
      { id: 'models', label: 'Models' },
      { id: 'pricing', label: 'Pricing and billing' },
      { id: 'limits', label: 'Limits and errors' },
    ],
  },
  {
    title: 'Management',
    items: [{ id: 'management', label: 'Management API' }],
  },
];

function DocPageIcon({
  id,
  active,
  isDark,
}: {
  id: DocPageId;
  active: boolean;
  isDark: boolean;
}) {
  const cls = cn('w-3.5 h-3.5 shrink-0', active ? 'text-slate-950' : isDark ? 'text-cyan-400' : 'text-cyan-600');
  switch (id) {
    case 'overview':
      return <BookOpen className={cls} />;
    case 'authentication':
      return <KeyRound className={cls} />;
    case 'coding-tools':
      return <Terminal className={cls} />;
    case 'openai':
      return <AiToolIcon id="responses" active={active} isDark={isDark} className="w-3.5 h-3.5 shrink-0" />;
    case 'responses':
      return <Zap className={cls} />;
    case 'images':
      return <ImageIcon className={cls} />;
    case 'anthropic':
      return <AiToolIcon id="anthropic" active={active} isDark={isDark} className="w-3.5 h-3.5 shrink-0" />;
    case 'models':
      return <Cpu className={cls} />;
    case 'pricing':
      return <Wallet className={cls} />;
    case 'limits':
      return <ShieldAlert className={cls} />;
    case 'management':
      return <Sliders className={cls} />;
  }
}

function MethodBadge({ method }: { method: EndpointCardItem['method'] }) {
  const styles =
    method === 'POST'
      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
      : method === 'GET'
      ? 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30'
      : method === 'PUT'
      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
      : 'bg-rose-500/15 text-rose-400 border-rose-500/30';

  return (
    <span
      className={cn(
        'inline-flex items-center justify-center px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border uppercase shrink-0',
        styles,
      )}
    >
      {method}
    </span>
  );
}

function EndpointCard({
  item,
  isDark,
}: {
  item: EndpointCardItem;
  isDark: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border px-4 py-3 space-y-1',
        isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200',
      )}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <MethodBadge method={item.method} />
        <code className={cn('text-xs font-mono font-semibold break-all', isDark ? 'text-white' : 'text-slate-900')}>
          {item.path}
        </code>
        {item.badges?.map((b) => (
          <span
            key={b}
            className={cn(
              'px-2 py-0.5 rounded-md text-[10px] font-mono border',
              isDark ? 'bg-white/[0.04] border-white/[0.08] text-zinc-400' : 'bg-white border-slate-200 text-slate-600',
            )}
          >
            {b}
          </span>
        ))}
      </div>
      <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>{item.desc}</p>
    </div>
  );
}

function PropTable({ rows, isDark }: { rows: PropRow[]; isDark: boolean }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  return (
    <div
      className={cn(
        'rounded-xl border overflow-hidden divide-y',
        isDark ? 'bg-[#0b0d12] border-white/[0.08] divide-white/[0.06]' : 'bg-white border-slate-200 divide-slate-100',
      )}
    >
      <div
        className={cn(
          'grid grid-cols-12 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider',
          isDark ? 'bg-white/[0.02] text-zinc-500' : 'bg-slate-50 text-slate-500',
        )}
      >
        <div className="col-span-4">Prop</div>
        <div className="col-span-7">Type</div>
        <div className="col-span-1 text-right" />
      </div>
      {rows.map((r, i) => {
        const expanded = openIdx === i;
        return (
          <div key={r.prop}>
            <button
              type="button"
              onClick={() => setOpenIdx(expanded ? null : i)}
              className={cn(
                'w-full grid grid-cols-12 items-center px-4 py-2.5 text-left text-xs transition-colors cursor-pointer',
                isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50',
              )}
            >
              <div className="col-span-4 font-mono font-semibold text-cyan-400 truncate pr-2">{r.prop}</div>
              <div className={cn('col-span-7 font-mono text-[11px] truncate pr-2', isDark ? 'text-zinc-300' : 'text-slate-700')}>
                {r.type}
              </div>
              <div className="col-span-1 flex justify-end text-zinc-500">
                {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </div>
            </button>
            {expanded && (
              <div className={cn('px-4 pb-3 pt-0.5 text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                {r.desc}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function DocTable({
  headers,
  rows,
  isDark,
}: {
  headers: string[];
  rows: (React.ReactNode[])[];
  isDark: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-white border-slate-200',
      )}
    >
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr
            className={cn(
              'border-b text-[11px] font-semibold uppercase tracking-wider',
              isDark ? 'bg-white/[0.03] border-white/[0.08] text-zinc-400' : 'bg-slate-50 border-slate-200 text-slate-500',
            )}
          >
            {headers.map((h) => (
              <th key={h} className="py-2.5 px-3.5 whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={cn('divide-y', isDark ? 'divide-white/[0.06]' : 'divide-slate-100')}>
          {rows.map((cells, idx) => (
            <tr key={idx} className={isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50/70'}>
              {cells.map((cell, cIdx) => (
                <td
                  key={cIdx}
                  className={cn(
                    'py-2.5 px-3.5 align-top leading-relaxed',
                    isDark ? 'text-zinc-300' : 'text-slate-700',
                  )}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CodeBox({
  code,
  tabs,
  isDark,
  copiedKey,
  onCopy,
}: {
  code?: string;
  tabs?: ExampleTab[];
  isDark: boolean;
  copiedKey: string | null;
  onCopy: (text: string, id: string) => void;
}) {
  const [activeTabId, setActiveTabId] = useState<string>(tabs?.[0]?.id || 'default');
  const currentTab = tabs?.find((t) => t.id === activeTabId) || tabs?.[0];
  const displayCode = currentTab ? currentTab.code : code || '';
  const copyId = currentTab ? `tab-${currentTab.id}-${displayCode.slice(0, 16)}` : `code-${displayCode.slice(0, 20)}`;

  return (
    <div
      className={cn(
        'rounded-2xl border overflow-hidden shadow-lg',
        isDark ? 'border-white/[0.1] bg-[#0b0d12]' : 'border-slate-200 bg-white',
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b',
          isDark ? 'bg-[#12151e] border-white/[0.07]' : 'bg-slate-100 border-slate-200',
        )}
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {/* macOS traffic lights */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ff5f56] shrink-0" />
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#ffbd2e] shrink-0" />
            <span className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#27c93f] shrink-0" />
          </div>

          {tabs && tabs.length > 0 ? (
            <HorizontalScrollRow isDark={isDark} className="flex-1 min-w-0" innerClassName="gap-1">
              {tabs.map((t) => {
                const active = t.id === (currentTab?.id || activeTabId);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTabId(t.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer outline-none focus:outline-none',
                      active
                        ? 'bg-cyan-400 text-slate-950 font-bold shadow-2xs'
                        : isDark
                        ? 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70',
                    )}
                  >
                    {t.label}
                  </button>
                );
              })}
            </HorizontalScrollRow>
          ) : (
            <span className={cn('text-[11px] font-mono font-semibold truncate', isDark ? 'text-zinc-400' : 'text-slate-600')}>
              terminal
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onCopy(displayCode, copyId)}
          className={cn(
            'inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer shrink-0 outline-none focus:outline-none',
            isDark ? 'text-cyan-400 hover:text-cyan-300' : 'text-cyan-700 hover:text-cyan-800',
          )}
          title="Copy snippet"
        >
          {copiedKey === copyId ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copiedKey === copyId ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre
        className={cn(
          'p-4 text-[11px] sm:text-xs font-mono overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden leading-relaxed',
          isDark ? 'text-zinc-200 bg-[#0b0d12]' : 'text-slate-800 bg-slate-50/60',
        )}
      >
        <code>{displayCode}</code>
      </pre>
    </div>
  );
}

function Callout({
  variant = 'info',
  title,
  children,
  isDark,
}: {
  variant?: 'info' | 'warning';
  title: string;
  children: React.ReactNode;
  isDark: boolean;
}) {
  const isWarn = variant === 'warning';
  return (
    <div
      className={cn(
        'rounded-xl border p-4 flex items-start gap-3',
        isWarn
          ? isDark
            ? 'bg-amber-500/[0.06] border-amber-500/25'
            : 'bg-amber-50 border-amber-200'
          : isDark
          ? 'bg-cyan-500/[0.06] border-cyan-500/25'
          : 'bg-cyan-50 border-cyan-200',
      )}
    >
      {isWarn ? (
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
      ) : (
        <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
      )}
      <div className="space-y-1 text-xs leading-relaxed">
        <div className={cn('font-bold', isDark ? 'text-white' : 'text-slate-900')}>{title}</div>
        <div className={isDark ? 'text-zinc-300' : 'text-slate-700'}>{children}</div>
      </div>
    </div>
  );
}

export function AiGatewayDocsPortal({
  isDark,
  openaiBase,
  anthropicBase,
  mgmtBase,
  sampleModel,
  modelCount,
  imageModelCount,
  topupFeeRp,
}: AiGatewayDocsPortalProps) {
  const [page, setPage] = useState<DocPageId>('overview');
  const [codingTool, setCodingTool] = useState<QuickstartDocId>('claudecode');
  const [codingToolSearch, setCodingToolSearch] = useState('');
  const [codingToolCategory, setCodingToolCategory] = useState<'ALL' | 'CLI' | 'IDE' | 'AGENT'>('ALL');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const handleCopy = async (text: string, id: string, label = 'Copied to clipboard') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      toast.success(label);
      setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      toast.error('Failed to copy');
    }
  };

  type CodingToolId = Extract<
    QuickstartDocId,
    | 'claudecode'
    | 'codex'
    | 'opencode'
    | 'cline'
    | 'roocode'
    | 'kilocode'
    | 'cursor'
    | 'windsurf'
    | 'copilot'
    | 'zed'
    | 'continue'
    | 'aider'
    | 'openclaw'
    | 'hermes'
    | 'n8n'
  >;

  const codingToolSnippets: Record<
    CodingToolId,
    {
      label: string;
      category: 'CLI' | 'IDE' | 'AGENT';
      protocol: 'Anthropic' | 'Responses' | 'OpenAI';
      baseUrl: string;
      description: string;
      install?: string;
      configPath?: string;
      recommendedModels: string[];
      code: string;
    }
  > = {
    claudecode: {
      label: 'Claude Code',
      category: 'CLI',
      protocol: 'Anthropic',
      baseUrl: anthropicBase,
      description: 'Official Anthropic agentic CLI connected to Masdika Anthropic Messages gateway.',
      install: 'npm install -g @anthropic-ai/claude-code',
      configPath: '~/.claude/settings.json',
      recommendedModels: ['claude-sonnet-4-6', 'glm-5.3', 'deepseek-v4.1-flash', 'kimi-k3'],
      code: `# macOS / Linux (Bash / Zsh)
export ANTHROPIC_BASE_URL="${anthropicBase}"
export ANTHROPIC_AUTH_TOKEN="masdika_ai_YOUR_KEY"
export ANTHROPIC_MODEL="glm-5.3"
export ANTHROPIC_DEFAULT_HAIKU_MODEL="deepseek-v4.1-flash"
claude

# Windows PowerShell
$env:ANTHROPIC_BASE_URL="${anthropicBase}"
$env:ANTHROPIC_AUTH_TOKEN="masdika_ai_YOUR_KEY"
$env:ANTHROPIC_MODEL="glm-5.3"
$env:ANTHROPIC_DEFAULT_HAIKU_MODEL="deepseek-v4.1-flash"
claude`,
    },
    codex: {
      label: 'Codex CLI',
      category: 'CLI',
      protocol: 'Responses',
      baseUrl: openaiBase,
      description: 'OpenAI Codex CLI routing stateless Responses API traffic through Masdika AI Gateway.',
      install: 'npm install -g @openai/codex',
      configPath: '~/.codex/config.toml',
      recommendedModels: ['gpt-5.4', 'glm-5.3', 'deepseek-v4-pro', 'qwen3.8-27b'],
      code: `# ~/.codex/config.toml
model = "glm-5.3"
model_provider = "masdika"

[model_providers.masdika]
name = "Masdika AI Gateway"
base_url = "${openaiBase}"
env_key = "MASDIKA_AI_KEY"
wire_api = "responses"

# Launch:
export MASDIKA_AI_KEY="masdika_ai_YOUR_KEY"
codex`,
    },
    opencode: {
      label: 'opencode',
      category: 'CLI',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Terminal AI coding agent using @ai-sdk/openai-compatible provider.',
      install: 'npm install -g opencode-ai',
      configPath: '~/.config/opencode/opencode.json',
      recommendedModels: ['glm-5.3', 'kimi-k3', 'deepseek-v4-pro', 'deepseek-v4.1-flash'],
      code: `{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "masdika": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Masdika AI Gateway",
      "options": {
        "baseURL": "${openaiBase}",
        "apiKey": "{env:MASDIKA_AI_KEY}"
      },
      "models": {
        "glm-5.3": { "name": "GLM-5.3" },
        "kimi-k3": { "name": "Kimi K3" },
        "deepseek-v4-pro": { "name": "DeepSeek V4 Pro" },
        "deepseek-v4.1-flash": { "name": "DeepSeek V4.1 Flash" }
      }
    }
  }
}`,
    },
    cline: {
      label: 'Cline',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Autonomous VS Code coding agent supporting OpenAI Compatible & Anthropic endpoints.',
      configPath: 'VS Code -> Cline Settings',
      recommendedModels: ['claude-sonnet-4-6', 'glm-5.3', 'deepseek-v4-pro', 'kimi-k3'],
      code: `1. Open Cline extension settings (gear icon)
2. Set API Provider  : OpenAI Compatible
3. Set Base URL      : ${openaiBase}
4. Set API Key       : masdika_ai_YOUR_KEY
5. Set Model ID      : glm-5.3
   (or claude-sonnet-4-6, deepseek-v4-pro, kimi-k3)`,
    },
    roocode: {
      label: 'Roo Code',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Multi-mode VS Code AI coding agent (Architect, Code, Debug) via OpenAI Compatible API.',
      configPath: 'VS Code -> Roo Code Settings',
      recommendedModels: ['claude-sonnet-4-6', 'glm-5.3', 'deepseek-v4-pro', 'qwen3.8-27b'],
      code: `1. Open Roo Code settings in VS Code
2. Choose API Provider : OpenAI Compatible
3. Base URL            : ${openaiBase}
4. API Key             : masdika_ai_YOUR_KEY
5. Model               : glm-5.3 (supports streaming & tool calling)`,
    },
    kilocode: {
      label: 'Kilo Code',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'AI coding assistant extension for VS Code & JetBrains with custom OpenAI providers.',
      configPath: 'Extension -> Provider Settings',
      recommendedModels: ['glm-5.3', 'deepseek-v4.1-flash', 'kimi-k3', 'claude-sonnet-4-6'],
      code: `1. Open Kilo Code Provider Settings
2. Select Provider : OpenAI Compatible
3. Base URL        : ${openaiBase}
4. API Key         : masdika_ai_YOUR_KEY
5. Model ID        : deepseek-v4.1-flash (or glm-5.3)`,
    },
    cursor: {
      label: 'Cursor',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Use any Masdika model inside Cursor Chat & Composer via OpenAI Base URL override.',
      configPath: 'Cursor Settings -> Models',
      recommendedModels: ['glm-5.3', 'deepseek-v4-pro', 'kimi-k3', 'claude-sonnet-4-6'],
      code: `1. Open Cursor Settings -> Models
2. Under "API Keys", paste your key in "OpenAI API Key":
   masdika_ai_YOUR_KEY
3. Enable "Override OpenAI Base URL" and set:
   ${openaiBase}
4. Click "+ Add Model" and add any model ID:
   glm-5.3, deepseek-v4-pro, kimi-k3, claude-sonnet-4-6
5. Click Verify`,
    },
    windsurf: {
      label: 'Windsurf',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Connect Windsurf BYOK / custom OpenAI-compatible provider to Masdika AI Gateway.',
      configPath: 'Windsurf Settings -> Models',
      recommendedModels: ['claude-sonnet-4-6', 'glm-5.3', 'deepseek-v4-pro', 'qwen3.8-27b'],
      code: `1. Open Windsurf Settings -> Cascade / Models
2. Add Custom OpenAI-Compatible Provider:
   - Base URL : ${openaiBase}
   - API Key  : masdika_ai_YOUR_KEY
   - Model ID : glm-5.3 (or claude-sonnet-4-6, deepseek-v4-pro)`,
    },
    copilot: {
      label: 'GitHub Copilot',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Use VS Code Copilot Chat BYOK (Manage Models -> OpenAI Compatible) with Rupiah billing.',
      configPath: 'VS Code -> Copilot Manage Models',
      recommendedModels: ['gpt-5.4', 'claude-sonnet-4-6', 'glm-5.3', 'deepseek-v4.1-flash'],
      code: `1. Open VS Code Chat panel -> Model Picker -> "Manage Models..."
2. Choose "OpenAI Compatible"
3. Endpoint / Base URL : ${openaiBase}
4. API Key               : masdika_ai_YOUR_KEY
5. Model ID              : glm-5.3 (or deepseek-v4.1-flash)`,
    },
    zed: {
      label: 'Zed',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'High-speed Rust editor configured with custom OpenAI-compatible models in settings.json.',
      configPath: '~/.config/zed/settings.json',
      recommendedModels: ['claude-sonnet-4-6', 'glm-5.3', 'deepseek-v4.1-flash', 'qwen3.8-27b'],
      code: `// ~/.config/zed/settings.json
{
  "language_models": {
    "openai": {
      "api_url": "${openaiBase}",
      "available_models": [
        {
          "name": "glm-5.3",
          "display_name": "GLM-5.3 (Masdika)",
          "max_tokens": 128000
        },
        {
          "name": "deepseek-v4.1-flash",
          "display_name": "DeepSeek V4.1 Flash (Masdika)",
          "max_tokens": 128000
        }
      ]
    }
  }
}`,
    },
    continue: {
      label: 'Continue',
      category: 'IDE',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Open-source VS Code & JetBrains assistant for chat, inline edit, and autocomplete.',
      configPath: '~/.continue/config.yaml',
      recommendedModels: ['glm-5.3', 'deepseek-v4.1-flash', 'qwen3.8-27b', 'kimi-k3'],
      code: `name: Masdika AI Gateway
version: 1.0.0
schema: v1
models:
  - name: GLM-5.3 (Masdika)
    provider: openai
    model: glm-5.3
    apiBase: ${openaiBase}
    apiKey: \${{ secrets.MASDIKA_AI_KEY }}
    roles: [chat, edit, apply]`,
    },
    aider: {
      label: 'Aider',
      category: 'CLI',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Git-aware AI pair programming in your terminal via OpenAI-compatible endpoints.',
      install: 'pip install aider-chat',
      configPath: '~/.aider.conf.yml',
      recommendedModels: ['glm-5.3', 'deepseek-v4-pro', 'claude-sonnet-4-6', 'kimi-k3'],
      code: `export OPENAI_API_BASE="${openaiBase}"
export OPENAI_API_KEY="masdika_ai_YOUR_KEY"
aider --model openai/glm-5.3`,
    },
    openclaw: {
      label: 'OpenClaw',
      category: 'AGENT',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Autonomous AI agent & chat assistant (also available as 1-click Managed App on Masdika).',
      configPath: '~/.openclaw/openclaw.json',
      recommendedModels: ['glm-5.3', 'deepseek-v4.1-flash', 'kimi-k3', 'claude-sonnet-4-6'],
      code: `{
  "models": {
    "providers": {
      "masdika": {
        "baseUrl": "${openaiBase}",
        "apiKey": "masdika_ai_YOUR_KEY",
        "api": "openai-completions",
        "models": [
          { "id": "glm-5.3", "name": "GLM-5.3" },
          { "id": "deepseek-v4.1-flash", "name": "DeepSeek V4.1 Flash" }
        ]
      }
    }
  }
}`,
    },
    hermes: {
      label: 'Hermes Agent',
      category: 'AGENT',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Self-hosted autonomous AI agent (also deployable via Masdika Managed Applications).',
      configPath: '~/.hermes/.env',
      recommendedModels: ['glm-5.3', 'deepseek-v4.1-flash', 'qwen3.8-27b', 'kimi-k3'],
      code: `OPENAI_BASE_URL="${openaiBase}"
OPENAI_API_KEY="masdika_ai_YOUR_KEY"
HERMES_MODEL="glm-5.3"`,
    },
    n8n: {
      label: 'n8n',
      category: 'AGENT',
      protocol: 'OpenAI',
      baseUrl: openaiBase,
      description: 'Workflow automation AI Agent & OpenAI Chat Model node using Custom Base URL.',
      configPath: 'Credentials -> OpenAI API',
      recommendedModels: ['deepseek-v4.1-flash', 'glm-5.3', 'qwen3.8-27b', 'hy4'],
      code: `1. In n8n, create/open an "OpenAI" credential
2. API Key  : masdika_ai_YOUR_KEY
3. Base URL : ${openaiBase}
4. In the AI Agent / OpenAI Chat Model node, enter any model ID:
   deepseek-v4.1-flash, glm-5.3, qwen3.8-27b, or hy4`,
    },
  };

  const pageMeta: Record<DocPageId, { title: string; subtitle: string; anchors: string[] }> = {
    overview: {
      title: 'Overview',
      subtitle: `One API key for ${modelCount || 73}+ chat models and ${imageModelCount || 13} image models, compatible with OpenAI & Anthropic APIs, billed per token in Rupiah.`,
      anchors: ['Key capabilities', 'Base URLs', 'Endpoints', 'How it works', 'Quick start', 'For Resellers'],
    },
    authentication: {
      title: 'Authentication',
      subtitle: 'Authenticate gateway inference with AI keys (masdika_ai_...) or manage billing, usage & white-label reseller flows with Masdika API keys (masdika_...).',
      anchors: ['Key formats', 'Sending the key', 'Auth errors', 'Key options & reseller isolation', 'Keep keys secret'],
    },
    'coding-tools': {
      title: 'Coding tools & Agents',
      subtitle: 'Connect Claude Code, Codex CLI, opencode, Cursor, Windsurf, Cline, Roo Code, Kilo Code, Copilot, Zed, Continue, Aider, OpenClaw, Hermes Agent, and n8n.',
      anchors: ['Base URL summary', 'Select tool', 'Install & config', 'Recommended models', 'Tips'],
    },
    openai: {
      title: 'OpenAI compatible',
      subtitle: 'Standard Chat Completions endpoint with streaming SSE, tool calling, JSON mode, vision, and reasoning.',
      anchors: ['Request', 'Examples', 'Response', 'Token usage', 'Streaming', 'Tools, JSON & Vision', 'Response headers'],
    },
    responses: {
      title: 'Responses API',
      subtitle: 'Stateless OpenAI Responses API (/v1/responses) for OpenAI Codex CLI and newer OpenAI SDKs.',
      anchors: ['Request & Input items', 'Examples', 'Response', 'Streaming events', 'Tools & Differences'],
    },
    images: {
      title: 'Image generation',
      subtitle: 'Create images with POST /v1/images/generations (OpenAI format). Images are kept for 7 days.',
      anchors: ['Endpoints', 'Request', 'Examples', 'Response & Async 202', 'Pricing & Errors'],
    },
    anthropic: {
      title: 'Anthropic compatible',
      subtitle: 'Use official Anthropic SDKs and Claude Code with /v1/messages and /v1/messages/count_tokens.',
      anchors: ['Endpoints & Base URL', 'Examples', 'Response & Token usage', 'Streaming & Thinking', 'Claude Code', 'Format conversion'],
    },
    models: {
      title: 'Models',
      subtitle: 'Discover active chat and image models, context windows, and live Rupiah pricing programmatically.',
      anchors: ['List models', 'Response fields', 'Picking a model', 'Retirement & Aliases'],
    },
    pricing: {
      title: 'Pricing and billing',
      subtitle: '100% Pay-as-you-go per token in Rupiah from your AI Balance - transparent for both direct users and resellers.',
      anchors: ['Token prices & example', 'Peak hours (WIB)', 'Holds & settlement', 'Available balance & Top up', 'Reseller margin & Usage'],
    },
    limits: {
      title: 'Limits and errors',
      subtitle: 'Rate limits, payload caps, error body formats, stream errors, HTTP error codes, and retry strategy.',
      anchors: ['Rate limits', 'Sizes & timeouts', 'Error body & Stream errors', 'Error codes', 'Retries'],
    },
    management: {
      title: 'Management API',
      subtitle: 'Read prices, balance, usage and metrics, revoke AI keys, top up AI balance, generate images, and chat using a Masdika API key (ideal for resellers & SaaS).',
      anchors: ['Base URL & Scope', 'Endpoints', 'Prices & Balance', 'Usage & Metrics', 'Top up & Auto top-up', 'Images & Chat', 'Errors'],
    },
  };

  const getPageMarkdown = () => {
    const meta = pageMeta[page];
    return `# ${meta.title}\n\n${meta.subtitle}\n\n## Base URLs\n- OpenAI / Responses / Images Base URL: ${openaiBase}\n- Anthropic Base URL: ${anthropicBase}\n- Management API Base URL: ${mgmtBase}\n\n## Authentication\n- Gateway Inference Key: masdika_ai_YOUR_KEY (Authorization: Bearer or x-api-key)\n- Management API Key: masdika_YOUR_API_KEY (Authorization: Bearer)\n`;
  };

  const meta = pageMeta[page];
  const pageOrder: DocPageId[] = [
    'overview',
    'authentication',
    'coding-tools',
    'openai',
    'responses',
    'images',
    'anthropic',
    'models',
    'pricing',
    'limits',
    'management',
  ];
  const currentIdx = pageOrder.indexOf(page);
  const prevPageId = currentIdx > 0 ? pageOrder[currentIdx - 1] : null;
  const nextPageId = currentIdx < pageOrder.length - 1 ? pageOrder[currentIdx + 1] : null;

  const selectDocPage = (nextId: DocPageId) => {
    setPage(nextId);
    setMobileNavOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className={cn('rounded-2xl border', isDark ? 'bg-[#111115] border-white/[0.08]' : 'bg-white border-slate-200 shadow-2xs')}>
      {/* Sticky Mobile / Tablet TOC & Page Switcher */}
      <div className={cn('md:hidden sticky top-2 z-20 border-b px-3.5 py-2.5 rounded-t-2xl backdrop-blur-md', isDark ? 'bg-[#0b0d12]/95 border-white/[0.08]' : 'bg-slate-50/95 border-slate-200')}>
        <button
          type="button"
          onClick={() => setMobileNavOpen(!mobileNavOpen)}
          className={cn(
            'w-full flex items-center justify-between py-1 text-xs font-semibold cursor-pointer outline-none focus:outline-none',
            isDark ? 'text-white' : 'text-slate-900',
          )}
        >
          <span className="flex items-center gap-2.5">
            <span className="w-3.5 h-3.5 rounded-full border-2 border-cyan-400/80 border-t-cyan-400 shrink-0" />
            <DocPageIcon id={page} active={false} isDark={isDark} />
            <span>{meta.title}</span>
          </span>
          {mobileNavOpen ? <ChevronUp className="w-4 h-4 text-zinc-400" /> : <ChevronDown className="w-4 h-4 text-zinc-400" />}
        </button>

        {mobileNavOpen && (
          <div className="mt-3 space-y-4 pt-3 border-t border-white/[0.06] max-h-[70vh] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* On this page tree (Helipod style) */}
            <div className="space-y-1.5 pl-1">
              <ul className="border-l border-white/[0.1] space-y-2">
                {meta.anchors.map((a, idx) => (
                  <li
                    key={a}
                    className={cn(
                      'pl-3 text-xs leading-snug -ml-px border-l-2',
                      idx === 0
                        ? 'border-cyan-400 text-cyan-400 font-semibold'
                        : isDark
                        ? 'border-transparent text-zinc-400'
                        : 'border-transparent text-slate-600',
                    )}
                  >
                    {a}
                  </li>
                ))}
              </ul>
            </div>

            {/* All Docs Pages */}
            <div className="space-y-3 pt-2 border-t border-white/[0.06]">
              {SIDEBAR_GROUPS.map((grp, gi) => (
                <div key={gi} className="space-y-1.5">
                  {grp.title && (
                    <div className={cn('px-1 text-[10px] font-bold uppercase tracking-wider', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                      {grp.title}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    {grp.items.map((item) => {
                      const active = page === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => selectDocPage(item.id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-[11px] font-semibold transition-all cursor-pointer outline-none focus:outline-none',
                            active
                              ? 'bg-cyan-400 text-slate-950 font-bold shadow-2xs'
                              : isDark
                              ? 'bg-[#111115] border border-white/[0.08] text-zinc-300 hover:text-white'
                              : 'bg-white border border-slate-200 text-slate-700 hover:text-slate-900',
                          )}
                        >
                          <DocPageIcon id={item.id} active={active} isDark={isDark} />
                          <span className="truncate">{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 items-start">
        {/* Left Navigation Sidebar (Desktop & Tablet - Sticky on Scroll) */}
        <aside className={cn('hidden md:block md:col-span-3 md:sticky md:top-6 md:self-start md:max-h-[calc(100vh-3rem)] md:overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:rounded-l-2xl border-r p-4 space-y-5', isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50/70 border-slate-200')}>
          {SIDEBAR_GROUPS.map((grp, gi) => (
            <div key={gi} className="space-y-1">
              {grp.title && (
                <div className={cn('px-3 pb-1 text-[10px] font-bold uppercase tracking-widest', isDark ? 'text-zinc-500' : 'text-slate-500')}>
                  {grp.title}
                </div>
              )}
              <div className="flex flex-col gap-1">
                {grp.items.map((item) => {
                  const active = page === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPage(item.id)}
                      className={cn(
                        'w-full flex items-center gap-2.5 text-left px-3 py-2 rounded-xl text-xs transition-all cursor-pointer outline-none focus:outline-none',
                        active
                          ? 'bg-cyan-400 text-slate-950 font-bold shadow-xs'
                          : isDark
                          ? 'text-zinc-400 font-medium hover:text-white hover:bg-white/[0.04]'
                          : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-200/60',
                      )}
                    >
                      <DocPageIcon id={item.id} active={active} isDark={isDark} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        {/* Main Content */}
        <main className="md:col-span-9 xl:col-span-7 p-5 sm:p-7 space-y-6 min-w-0">
          {/* Page Header */}
          <div className={cn('space-y-3 pb-5 border-b', isDark ? 'border-white/[0.08]' : 'border-slate-200')}>
            <h2 className={cn('text-2xl font-bold tracking-tight', isDark ? 'text-white' : 'text-slate-900')}>
              {meta.title}
            </h2>
            <p className={cn('text-sm leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
              {meta.subtitle}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleCopy(getPageMarkdown(), `md-${page}`, 'Markdown copied')}
                className={cn(
                  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors',
                  isDark ? 'bg-[#0b0d12] border-white/[0.1] text-zinc-300 hover:text-white hover:border-white/20' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100',
                )}
              >
                {copiedKey === `md-${page}` ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <FileText className="w-3.5 h-3.5" />}
                <span>Copy Markdown</span>
              </button>
            </div>
          </div>

          {/* PAGE: OVERVIEW */}
          {page === 'overview' && (
            <div className="space-y-6">
              <div className={cn('rounded-xl border p-4 text-xs leading-relaxed space-y-2.5', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                <p>
                  The <strong>Masdika AI Gateway</strong> gives you one API key for {modelCount || 73}+ chat models and {imageModelCount || 13} image models: DeepSeek, GLM, Kimi, MiniMax, Qwen, Claude, GPT, Hunyuan, and more. Masdika routes every request to the model you name.
                </p>
                <ul className="space-y-1.5 list-disc pl-5">
                  <li><strong>OpenAI compatible:</strong> <code className="font-mono text-cyan-400">POST /v1/chat/completions</code> works with official OpenAI SDKs and any OpenAI-compatible client.</li>
                  <li><strong>Anthropic compatible:</strong> <code className="font-mono text-cyan-400">POST /v1/messages</code> works with official Anthropic SDKs and Claude Code.</li>
                  <li><strong>Responses API:</strong> <code className="font-mono text-cyan-400">POST /v1/responses</code> works with OpenAI Codex CLI and newer OpenAI SDKs.</li>
                  <li><strong>Every model in both formats:</strong> Pick the format your app already speaks; Masdika automatically translates requests and streams between OpenAI and Anthropic formats.</li>
                  <li><strong>Pay per token, in Rupiah:</strong> Charged strictly for actual tokens used from your AI Balance. No subscriptions, no minimum spend, no expiring token packs.</li>
                </ul>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Base URLs</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Format', 'Base URL', 'Primary Endpoint']}
                  rows={[
                    ['OpenAI Chat & Images', <code key="oai" className="font-mono text-cyan-400 break-all">{openaiBase}</code>, <code key="oep" className="font-mono">POST /chat/completions</code>],
                    ['OpenAI Responses', <code key="res" className="font-mono text-cyan-400 break-all">{openaiBase}</code>, <code key="rep" className="font-mono">POST /responses</code>],
                    ['Anthropic Messages', <code key="ant" className="font-mono text-cyan-400 break-all">{anthropicBase}</code>, <code key="aep" className="font-mono">POST /v1/messages</code>],
                    ['Management API', <code key="mgt" className="font-mono text-emerald-400 break-all">{mgmtBase}</code>, <code key="mep" className="font-mono">GET /overview, /usage, /models</code>],
                  ]}
                />
                <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                  OpenAI SDKs expect the base URL to end in <code className="font-mono text-cyan-400">/v1</code>. Anthropic SDKs append <code className="font-mono text-cyan-400">/v1/messages</code> themselves, so their base URL is <code className="font-mono text-cyan-400">{anthropicBase}</code>.
                </p>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Endpoints</h3>
                <div className="space-y-2">
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/chat/completions', desc: 'Create a chat completion in OpenAI format (streaming SSE, tools, JSON mode, vision, reasoning).' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/responses', desc: 'Create a stateless response in OpenAI Responses format (Codex CLI).' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/images/generations', desc: 'Generate images in OpenAI format (Seedream, Kling, Vega, Vidu, Hunyuan Image). Retained 7 days.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/anthropic/v1/messages', desc: 'Create a message in Anthropic format (@anthropic-ai/sdk & Claude Code).' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/anthropic/v1/messages/count_tokens', badges: ['Free'], desc: 'Estimate input tokens for an Anthropic request. Free, never charged.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/openai/v1/models', desc: 'List active models your AI key is allowed to use.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/health', badges: ['No auth'], desc: 'Returns gateway health status (ok).' }} />
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>How it works</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  {[
                    { step: '1. Authenticate', desc: 'Your app or client sends a request using a Masdika AI key (masdika_ai_...).' },
                    { step: '2. Estimate & Hold', desc: 'Gateway verifies key limits, then reserves the max possible cost from your AI Balance (hold).' },
                    { step: '3. Stream Response', desc: 'Request runs on the upstream model and streams tokens back immediately as generated.' },
                    { step: '4. Settle & Refund', desc: 'Gateway reads exact token usage, charges only that amount, and releases unused hold. Failed requests cost Rp 0.' },
                  ].map((s) => (
                    <div key={s.step} className={cn('rounded-xl border p-3.5 space-y-1', isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
                      <div className="font-bold text-cyan-400">{s.step}</div>
                      <p className={cn('leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>{s.desc}</p>
                    </div>
                  ))}
                </div>
                <Callout variant="info" title="Zero-Retention Privacy" isDark={isDark}>
                  Prompts and model answers pass through the gateway only to generate responses. Masdika stores token counts, charges, and latency metrics for billing - never your prompt or response text.
                </Callout>
              </div>

              <div className="space-y-3">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Quick start</h3>
                <div className={cn('rounded-xl border p-4 text-xs space-y-1.5', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                  <div><strong>Step 1:</strong> Create an AI Gateway key (<code className="font-mono text-cyan-400">masdika_ai_...</code>) in <strong>Dashboard → AI Gateway → API Keys</strong>.</div>
                  <div><strong>Step 2:</strong> Top up your <strong>AI Balance</strong> from your Masdika Wallet (min. Rp 10.000) or enable <strong>Auto Top-Up</strong> so production apps never hit <code className="font-mono">402 insufficient_balance</code>.</div>
                  <div><strong>Step 3:</strong> Send your first request using any SDK below:</div>
                </div>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(txt, id) => handleCopy(txt, id)}
                  tabs={[
                    {
                      id: 'curl',
                      label: 'cURL',
                      code: `curl ${openaiBase}/chat/completions \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "${sampleModel}",\n    "messages": [{ "role": "user", "content": "Say hello in Indonesian." }]\n  }'`,
                    },
                    {
                      id: 'node',
                      label: 'JavaScript',
                      code: `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${openaiBase}",\n  apiKey: process.env.MASDIKA_AI_KEY,\n});\n\nconst res = await client.chat.completions.create({\n  model: "${sampleModel}",\n  messages: [{ role: "user", content: "Say hello in Indonesian." }],\n});\nconsole.log(res.choices[0].message.content);`,
                    },
                    {
                      id: 'python',
                      label: 'Python',
                      code: `import os\nfrom openai import OpenAI\n\nclient = OpenAI(\n    base_url="${openaiBase}",\n    api_key=os.environ["MASDIKA_AI_KEY"],\n)\n\nres = client.chat.completions.create(\n    model="${sampleModel}",\n    messages=[{"role": "user", "content": "Say hello in Indonesian."}],\n)\nprint(res.choices[0].message.content)`,
                    },
                  ]}
                />
              </div>

              <Callout variant="info" title="Built for Resellers & White-Label SaaS" isDark={isDark}>
                Want to resell AI access or assign keys to separate clients? Create one <code className="font-mono text-cyan-400">masdika_ai_...</code> key per customer with a <strong>Monthly Spend Limit (Rp)</strong>, <strong>Allowed Models</strong>, and <strong>Expiry</strong>. Track per-key usage in real time via <button type="button" onClick={() => selectDocPage('management')} className="underline text-cyan-400 font-semibold cursor-pointer">Management API</button> (<code className="font-mono">GET /api/ai/usage?keyId=...</code>) and set your own markup.
              </Callout>
            </div>
          )}

          {/* PAGE: AUTHENTICATION */}
          {page === 'authentication' && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Key formats</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className={cn('rounded-xl border p-4 space-y-1.5', isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
                    <div className="flex items-center gap-2 text-xs font-bold text-cyan-400">
                      <ShieldCheck className="w-4 h-4" /> AI Gateway Key
                    </div>
                    <code className="text-xs font-mono text-zinc-300">masdika_ai_...</code>
                    <p className="text-xs text-zinc-400 leading-relaxed">Used for model inference (<code className="font-mono">/chat/completions</code>, <code className="font-mono">/responses</code>, <code className="font-mono">/messages</code>, <code className="font-mono">/images/generations</code>, <code className="font-mono">/models</code>). Up to 25 active keys per account.</p>
                  </div>
                  <div className={cn('rounded-xl border p-4 space-y-1.5', isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
                      <ShieldCheck className="w-4 h-4" /> Masdika API Key
                    </div>
                    <code className="text-xs font-mono text-zinc-300">masdika_...</code>
                    <p className="text-xs text-zinc-400 leading-relaxed">Used for Management API (<code className="font-mono">/api/ai/overview</code>, <code className="font-mono">/api/ai/topup</code>, <code className="font-mono">/api/ai/usage</code>, <code className="font-mono">/api/ai/keys</code>). Needs <code className="font-mono">AI</code> or <code className="font-mono">ALL</code> scope.</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Sending the key</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Header', 'Used by']}
                  rows={[
                    [<code key="b" className="font-mono text-cyan-400">Authorization: Bearer masdika_ai_YOUR_KEY</code>, 'OpenAI SDKs, cURL, Cursor, Cline, Codex, most OpenAI-compatible clients'],
                    [<code key="x" className="font-mono text-cyan-400">x-api-key: masdika_ai_YOUR_KEY</code>, 'Anthropic SDKs, Claude Code (ANTHROPIC_API_KEY)'],
                  ]}
                />
                <p className={cn('text-xs', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                  When both headers are sent, <code className="font-mono text-cyan-400">Authorization</code> takes precedence. Header names and <code className="font-mono">Bearer</code> are case-insensitive.
                </p>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  code={`# OpenAI style\ncurl ${openaiBase}/models \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY"\n\n# Anthropic style (also works on all gateway routes)\ncurl ${openaiBase}/models \\\n  -H "x-api-key: masdika_ai_YOUR_KEY"`}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Auth error codes (401)</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Code', 'Meaning']}
                  rows={[
                    [<code key="m" className="font-mono text-rose-400">missing_api_key</code>, 'No key found in Authorization or x-api-key header.'],
                    [<code key="i" className="font-mono text-rose-400">invalid_api_key</code>, 'Key does not exist, was revoked, or uses the wrong prefix.'],
                    [<code key="e" className="font-mono text-rose-400">expired_api_key</code>, 'Key passed its configured expiry date.'],
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Key options &amp; reseller isolation</h3>
                <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                  All keys share your account AI Balance. For resellers or multi-app setups, create a separate key per client or project so you can monitor spend, cap budgets, and revoke keys individually.
                </p>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'name', type: 'string (required)', desc: 'Label for your key (e.g. "client-acme-prod", "claude-code-dev").' },
                    { prop: 'allowedModels?', type: 'string[]', desc: 'Restrict this key to specific model IDs. Other models return 404 model_not_found, and GET /models returns only allowed models.' },
                    { prop: 'spendLimitMonthly?', type: 'number (Rp)', desc: 'Maximum Rupiah this key can spend in a calendar month (UTC). Once reached, requests return 403 key_spend_limit_reached.' },
                    { prop: 'expiresInDays?', type: 'number', desc: 'Auto-expire key after N days (returns 401 expired_api_key). Leave empty for non-expiring keys.' },
                    { prop: 'rateLimitRpm?', type: 'number', desc: 'Optional per-key requests-per-minute limit on top of the 600 req/min account limit.' },
                  ]}
                />
              </div>

              <Callout variant="warning" title="Keep keys secret" isDark={isDark}>
                Call the gateway from your backend server or CLI environment variables - never ship a <code className="font-mono">masdika_ai_...</code> key inside public frontend/mobile code. If a key leaks, revoke it immediately in the dashboard. Setting a Monthly Spend Limit and Model Allowlist limits blast radius.
              </Callout>
            </div>
          )}

          {/* PAGE: CODING TOOLS */}
          {page === 'coding-tools' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                  Any coding tool that lets you set an OpenAI or Anthropic base URL runs on Masdika models. Pay per token in Rupiah from one AI Balance, using the same <code className="font-mono text-cyan-400">masdika_ai_...</code> key (or one key per client/tool).
                </p>
                <DocTable
                  isDark={isDark}
                  headers={['Tool', 'Protocol Format', 'Base URL']}
                  rows={[
                    ['Codex CLI', 'Responses API', <code key="cx" className="font-mono text-cyan-400 break-all">{openaiBase}</code>],
                    ['Claude Code', 'Anthropic Messages', <code key="cc" className="font-mono text-cyan-400 break-all">{anthropicBase}</code>],
                    ['opencode, Cline, Roo Code, Kilo Code, Continue, Aider, Cursor, Windsurf, Zed, Copilot, OpenClaw, Hermes, n8n', 'OpenAI Chat Completions', <code key="oa" className="font-mono text-cyan-400 break-all">{openaiBase}</code>],
                  ]}
                />
              </div>

              {/* Search & Category Filter */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative w-full sm:w-72 shrink-0">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={codingToolSearch}
                    onChange={(e) => setCodingToolSearch(e.target.value)}
                    placeholder="Search tool or agent..."
                    className={cn(
                      'w-full pl-8 pr-7 py-2 rounded-xl border text-xs outline-none transition-colors focus:border-cyan-500',
                      isDark
                        ? 'bg-[#0b0d12] border-white/[0.08] text-white placeholder:text-zinc-500'
                        : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400',
                    )}
                  />
                  {codingToolSearch && (
                    <button
                      type="button"
                      onClick={() => setCodingToolSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400 hover:text-white cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <HorizontalScrollRow isDark={isDark} innerClassName="gap-1.5">
                  {(
                    [
                      { id: 'ALL', label: `All (${Object.keys(codingToolSnippets).length})` },
                      { id: 'CLI', label: 'CLI' },
                      { id: 'IDE', label: 'IDE & Extensions' },
                      { id: 'AGENT', label: 'Agents & Automation' },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCodingToolCategory(cat.id)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer',
                        codingToolCategory === cat.id
                          ? 'bg-cyan-400 text-slate-950 font-bold'
                          : isDark
                          ? 'bg-white/[0.04] text-zinc-400 hover:text-white'
                          : 'bg-slate-100 text-slate-600 hover:text-slate-900',
                      )}
                    >
                      {cat.label}
                    </button>
                  ))}
                </HorizontalScrollRow>
              </div>

              {/* Clean Responsive Tool Card Grid */}
              {(() => {
                const q = codingToolSearch.trim().toLowerCase();
                const filteredToolIds = (Object.keys(codingToolSnippets) as CodingToolId[]).filter((id) => {
                  const t = codingToolSnippets[id];
                  if (codingToolCategory !== 'ALL' && t.category !== codingToolCategory) return false;
                  if (!q) return true;
                  return (
                    t.label.toLowerCase().includes(q) ||
                    t.description.toLowerCase().includes(q) ||
                    t.protocol.toLowerCase().includes(q)
                  );
                });

                if (filteredToolIds.length === 0) {
                  return (
                    <div
                      className={cn(
                        'rounded-2xl border p-6 text-center text-xs space-y-2',
                        isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-400' : 'bg-slate-50 border-slate-200 text-slate-600',
                      )}
                    >
                      <p>No coding tools found matching &quot;{codingToolSearch}&quot;.</p>
                      <button
                        type="button"
                        onClick={() => {
                          setCodingToolSearch('');
                          setCodingToolCategory('ALL');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-cyan-400 text-slate-950 font-bold cursor-pointer"
                      >
                        Reset Filter
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {filteredToolIds.map((id) => {
                      const active = codingTool === id;
                      const tool = codingToolSnippets[id];
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setCodingTool(id)}
                          className={cn(
                            'group flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all cursor-pointer outline-none focus:outline-none',
                            active
                              ? isDark
                                ? 'bg-cyan-500/10 border-cyan-400/60 shadow-2xs'
                                : 'bg-cyan-50 border-cyan-500 shadow-2xs'
                              : isDark
                              ? 'bg-[#0b0d12] border-white/[0.08] hover:border-white/20'
                              : 'bg-white border-slate-200 hover:border-slate-300',
                          )}
                        >
                          <div
                            className={cn(
                              'w-8 h-8 rounded-lg border flex items-center justify-center shrink-0',
                              active
                                ? isDark
                                  ? 'bg-cyan-500/15 border-cyan-400/40'
                                  : 'bg-white border-cyan-300'
                                : isDark
                                ? 'bg-white/[0.03] border-white/[0.08]'
                                : 'bg-slate-50 border-slate-200',
                            )}
                          >
                            <AiToolIcon id={id} active={false} isDark={isDark} className="w-4 h-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className={cn('text-xs font-bold truncate', active ? 'text-cyan-400' : isDark ? 'text-white' : 'text-slate-900')}>
                              {tool.label}
                            </div>
                            <div className="text-[10px] font-mono text-zinc-500 truncate">{tool.protocol}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}

              {/* Selected Tool Setup Panel */}
              {(() => {
                const activeTool = codingToolSnippets[codingTool as CodingToolId] || codingToolSnippets.claudecode;
                const activeId = (codingTool in codingToolSnippets ? codingTool : 'claudecode') as CodingToolId;
                return (
                  <div className="space-y-3">
                    {/* Tool Header & Base URL */}
                    <div
                      className={cn(
                        'rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3',
                        isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200',
                      )}
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={cn(
                            'w-10 h-10 rounded-xl border flex items-center justify-center shrink-0',
                            isDark ? 'bg-white/[0.04] border-white/[0.08]' : 'bg-white border-slate-200',
                          )}
                        >
                          <AiToolIcon id={activeId} active={false} isDark={isDark} className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className={cn('text-sm font-bold', isDark ? 'text-white' : 'text-slate-900')}>
                              {activeTool.label}
                            </h3>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                              {activeTool.protocol} API
                            </span>
                          </div>
                          <p className={cn('text-xs mt-0.5', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                            {activeTool.description}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleCopy(activeTool.baseUrl, `baseurl-${activeId}`, 'Base URL copied')}
                        className={cn(
                          'inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-[11px] font-mono shrink-0 cursor-pointer transition-colors',
                          isDark
                            ? 'bg-[#09090b] border-white/[0.08] text-cyan-400 hover:border-cyan-500/40'
                            : 'bg-white border-slate-200 text-cyan-700 hover:border-cyan-500/50',
                        )}
                        title="Copy Base URL"
                      >
                        <span className="truncate max-w-[230px]">{activeTool.baseUrl}</span>
                        {copiedKey === `baseurl-${activeId}` ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                        )}
                      </button>
                    </div>

                    {(activeTool.install || activeTool.configPath) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {activeTool.install && (
                          <button
                            type="button"
                            onClick={() => handleCopy(activeTool.install!, `install-${activeId}`, 'Install command copied')}
                            className={cn(
                              'w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-mono cursor-pointer outline-none focus:outline-none text-left',
                              isDark ? 'bg-[#0b0d12] border-white/[0.08] text-emerald-400 hover:border-emerald-500/40' : 'bg-slate-50 border-slate-200 text-emerald-700 hover:border-emerald-500/50',
                            )}
                          >
                            <span className="flex items-center gap-2 min-w-0 flex-1">
                              <span className={cn('font-sans text-[11px] font-semibold shrink-0', isDark ? 'text-zinc-400' : 'text-slate-500')}>Install:</span>
                              <span className="truncate">{activeTool.install}</span>
                            </span>
                            {copiedKey === `install-${activeId}` ? (
                              <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 shrink-0" />
                            )}
                          </button>
                        )}
                        {activeTool.configPath && (
                          <button
                            type="button"
                            onClick={() => handleCopy(activeTool.configPath!, `cfg-${activeId}`, 'Config path copied')}
                            className={cn(
                              'w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs font-mono cursor-pointer outline-none focus:outline-none text-left',
                              isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300 hover:border-cyan-500/40' : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-cyan-500/50',
                            )}
                          >
                            <span className="flex items-center gap-2 min-w-0 flex-1">
                              <span className={cn('font-sans text-[11px] font-semibold shrink-0', isDark ? 'text-zinc-400' : 'text-slate-500')}>Config:</span>
                              <span className="truncate">{activeTool.configPath}</span>
                            </span>
                            {copiedKey === `cfg-${activeId}` ? (
                              <Check className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    <CodeBox isDark={isDark} copiedKey={copiedKey} onCopy={(t, id) => handleCopy(t, id)} code={activeTool.code} />

                    {/* Recommended Models Quick Copy */}
                    <div
                      className={cn(
                        'rounded-xl border p-3.5 space-y-2.5',
                        isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={cn('text-[11px] font-semibold uppercase tracking-wider', isDark ? 'text-zinc-400' : 'text-slate-500')}>
                          Recommended models
                        </span>
                        <span className={cn('text-[10px]', isDark ? 'text-zinc-500' : 'text-slate-400')}>
                          Click to copy
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {activeTool.recommendedModels.map((modelId) => (
                          <button
                            key={modelId}
                            type="button"
                            onClick={() => handleCopy(modelId, `rec-${activeId}-${modelId}`, `Copied ${modelId}`)}
                            className={cn(
                              'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono cursor-pointer transition-colors',
                              isDark
                                ? 'bg-white/[0.03] border-white/[0.08] text-zinc-200 hover:border-cyan-500/40 hover:text-cyan-400'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-cyan-500/50 hover:text-cyan-700',
                            )}
                            title={`Copy model ID ${modelId}`}
                          >
                            <span>{modelId}</span>
                            {copiedKey === `rec-${activeId}-${modelId}` ? (
                              <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                            ) : (
                              <Copy className="w-3 h-3 opacity-60 shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className={cn('rounded-xl border p-4 text-xs space-y-1.5', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-400' : 'bg-slate-50 border-slate-200 text-slate-600')}>
                      <div className={cn('font-bold', isDark ? 'text-white' : 'text-slate-900')}>Tips for coding agents &amp; resellers</div>
                      <div>• <strong>Long agent sessions:</strong> Each turn resends history. Models with prompt caching bill repeated prefixes at the lower cached rate.</div>
                      <div>• <strong>One key per tool/client:</strong> Set a Monthly Spend Limit per key so you can track usage separately or revoke a single key anytime.</div>
                      <div>• <strong>Errors:</strong> <code className="font-mono">402</code> means AI Balance ran out (enable Auto Top-Up); <code className="font-mono">429</code> means rate limit reached.</div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* PAGE: OPENAI COMPATIBLE */}
          {page === 'openai' && (
            <div className="space-y-6">
              <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/chat/completions', desc: 'Create a chat completion. Charged to your AI balance by the tokens used.' }} />

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Request</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'model', type: 'string (required)', desc: `Active model ID from GET /models (e.g. "${sampleModel}", "glm-5.3", "claude-sonnet-4-6").` },
                    { prop: 'messages', type: 'object[] (required)', desc: 'Conversation turns: system, developer, user, assistant, and tool messages.' },
                    { prop: 'stream?', type: 'boolean (default false)', desc: 'Stream the answer as Server-Sent Events (SSE) ending with data: [DONE].' },
                    { prop: 'max_completion_tokens?', type: 'number', desc: 'Max tokens the model may write, reasoning included. Default cap is 16,384 (or model maxOutput if lower).' },
                    { prop: 'max_tokens?', type: 'number', desc: 'Legacy alias for max_completion_tokens.' },
                    { prop: 'temperature?', type: 'number', desc: 'Sampling temperature (0 to 2).' },
                    { prop: 'tools?', type: 'array', desc: 'OpenAI function/tool definitions for tool calling.' },
                    { prop: 'response_format?', type: 'object', desc: 'Use { "type": "json_object" } or { "type": "json_schema", "json_schema": {...} }.' },
                    { prop: 'reasoning_effort?', type: '"low" | "medium" | "high"', desc: 'Controls thinking depth on reasoning models.' },
                    { prop: 'stream_options?', type: 'object', desc: 'Set { "include_usage": true } to include token counts on the final SSE chunk.' },
                  ]}
                />
                <div className={cn('rounded-xl border p-3.5 text-xs space-y-1', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-400' : 'bg-slate-50 border-slate-200 text-slate-600')}>
                  <div>• <strong>Output cap sets the hold:</strong> Before the call, the gateway holds enough balance for the full output cap. Lower <code className="font-mono">max_completion_tokens</code> if you hit <code className="font-mono">402</code> with a small balance.</div>
                  <div>• <strong>Cap above model limit:</strong> Automatically clamped to the model&apos;s max output instead of failing the request.</div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Examples</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  tabs={[
                    { id: 'curl', label: 'cURL', code: `curl ${openaiBase}/chat/completions \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "${sampleModel}",\n    "max_completion_tokens": 2000,\n    "messages": [\n      { "role": "system", "content": "You are a concise assistant." },\n      { "role": "user", "content": "Explain what a VPS is in two sentences." }\n    ]\n  }'` },
                    { id: 'js', label: 'JavaScript', code: `import OpenAI from "openai";\nconst client = new OpenAI({ baseURL: "${openaiBase}", apiKey: process.env.MASDIKA_AI_KEY });\nconst res = await client.chat.completions.create({\n  model: "${sampleModel}",\n  max_completion_tokens: 2000,\n  messages: [\n    { role: "system", content: "You are a concise assistant." },\n    { role: "user", content: "Explain what a VPS is in two sentences." },\n  ],\n});\nconsole.log(res.choices[0].message.content);\nconsole.log(res.usage);` },
                    { id: 'py', label: 'Python', code: `from openai import OpenAI\nclient = OpenAI(base_url="${openaiBase}", api_key="masdika_ai_YOUR_KEY")\nres = client.chat.completions.create(\n    model="${sampleModel}",\n    max_completion_tokens=2000,\n    messages=[\n        {"role": "system", "content": "You are a concise assistant."},\n        {"role": "user", "content": "Explain what a VPS is in two sentences."},\n    ],\n)\nprint(res.choices[0].message.content)\nprint(res.usage)` },
                    { id: 'go', label: 'Go', code: `client := openai.NewClient(\n  option.WithBaseURL("${openaiBase}"),\n  option.WithAPIKey(os.Getenv("MASDIKA_AI_KEY")),\n)` },
                    { id: 'php', label: 'PHP', code: `$res = Http::withToken(env('MASDIKA_AI_KEY'))\n  ->post('${openaiBase}/chat/completions', [\n    'model' => '${sampleModel}',\n    'messages' => [['role' => 'user', 'content' => 'Hello!']],\n  ])->json();` },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Response &amp; Token usage</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  code={`{\n  "id": "chatcmpl-8f3c2a1b9d7e4f60",\n  "object": "chat.completion",\n  "model": "${sampleModel}",\n  "choices": [{\n    "index": 0,\n    "message": { "role": "assistant", "content": "A VPS is a virtual server...", "reasoning_content": "..." },\n    "finish_reason": "stop"\n  }],\n  "usage": {\n    "prompt_tokens": 1250,\n    "completion_tokens": 310,\n    "total_tokens": 1560,\n    "prompt_tokens_details": { "cached_tokens": 1024 },\n    "completion_tokens_details": { "reasoning_tokens": 240 }\n  }\n}`}
                />
                <DocTable
                  isDark={isDark}
                  headers={['Field', 'Meaning', 'Billed as']}
                  rows={[
                    [<code key="pt" className="font-mono text-cyan-400">usage.prompt_tokens</code>, 'Total prompt tokens including cached tokens.', 'Input (minus cached_tokens)'],
                    [<code key="ct" className="font-mono text-cyan-400">prompt_tokens_details.cached_tokens</code>, 'Tokens read from prompt cache.', 'Cached input (cheaper)'],
                    [<code key="ot" className="font-mono text-cyan-400">usage.completion_tokens</code>, 'Everything generated, including reasoning.', 'Output'],
                    [<code key="rt" className="font-mono text-cyan-400">completion_tokens_details.reasoning_tokens</code>, 'Reasoning portion inside completion_tokens.', 'Already inside Output'],
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Streaming, Tools, JSON, Reasoning &amp; Vision</h3>
                <div className={cn('rounded-xl border p-4 text-xs leading-relaxed space-y-2', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                  <div>• <strong>Streaming (SSE):</strong> Reasoning models stream thinking in <code className="font-mono">delta.reasoning_content</code> before <code className="font-mono">delta.content</code>. Send <code className="font-mono">stream_options: &#123; include_usage: true &#125;</code> to receive final usage before <code className="font-mono">data: [DONE]</code>. If you cancel mid-stream, you are charged only for tokens generated so far.</div>
                  <div>• <strong>Keep-alive:</strong> Slow models receive SSE comment lines (<code className="font-mono">: keep-alive</code>) every ~15s so HTTP proxies do not drop connections.</div>
                  <div>• <strong>Tools &amp; JSON:</strong> Standard <code className="font-mono">tools</code>, <code className="font-mono">tool_choice</code>, <code className="font-mono">parallel_tool_calls</code>, and <code className="font-mono">response_format</code> pass through unchanged.</div>
                  <div>• <strong>Vision:</strong> Send <code className="font-mono">image_url</code> parts (<code className="font-mono">https://</code> or <code className="font-mono">data:image/...;base64,...</code>) on vision-capable models (max body 8 MB).</div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Response headers</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Header', 'Meaning']}
                  rows={[
                    [<code key="xri" className="font-mono text-cyan-400">x-request-id</code>, 'Unique request ID (req_...) matching your Usage logs & support tickets. Exposed via CORS.'],
                    [<code key="xmm" className="font-mono text-cyan-400">x-masdika-model</code>, 'Catalog model ID that served and billed the request.'],
                    [<code key="xms" className="font-mono text-cyan-400">x-masdika-model-sunset</code>, 'Included within 30 days of model retirement (ISO 8601 timestamp).'],
                    [<code key="xmr" className="font-mono text-cyan-400">x-masdika-model-replacement</code>, 'Recommended replacement model ID during retirement window.'],
                  ]}
                />
              </div>
            </div>
          )}

          {/* PAGE: RESPONSES API */}
          {page === 'responses' && (
            <div className="space-y-6">
              <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/responses', desc: 'Stateless Responses API for OpenAI Codex CLI and newer OpenAI SDK clients.' }} />
              <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                Responses are <strong>stateless</strong>: every request carries the full conversation in <code className="font-mono">input</code>. <code className="font-mono">previous_response_id</code> and stored server conversations are not available (Codex already sends <code className="font-mono">store: false</code>).
              </p>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Request &amp; Input items</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'model', type: 'string (required)', desc: 'Active model ID from GET /models (e.g. "glm-5.3").' },
                    { prop: 'input', type: 'string | item[] (required)', desc: 'Prompt string or conversation items: messages, function_call, function_call_output, custom_tool_call, reasoning.' },
                    { prop: 'instructions?', type: 'string', desc: 'System instructions placed before all input items.' },
                    { prop: 'max_output_tokens?', type: 'number', desc: 'Maximum output tokens (same default/hold rules as max_completion_tokens).' },
                    { prop: 'stream?', type: 'boolean', desc: 'Stream Responses SSE events (response.created, response.output_text.delta, response.completed).' },
                    { prop: 'tools?', type: 'tool[]', desc: 'function tools, custom (freeform) tools, and MCP namespaces. Built-in tools (web_search, code_interpreter) are ignored.' },
                    { prop: 'reasoning?', type: 'object', desc: '{ "effort": "low" | "medium" | "high" } for reasoning models.' },
                    { prop: 'text.format?', type: 'object', desc: 'json_schema or json_object for structured output.' },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Examples</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  tabs={[
                    { id: 'curl', label: 'cURL', code: `curl ${openaiBase}/responses \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "glm-5.3",\n    "instructions": "Be concise.",\n    "input": "Explain Kubernetes in 2 sentences.",\n    "max_output_tokens": 2000\n  }'` },
                    { id: 'js', label: 'JavaScript', code: `import OpenAI from "openai";\nconst client = new OpenAI({ baseURL: "${openaiBase}", apiKey: process.env.MASDIKA_AI_KEY });\nconst res = await client.responses.create({\n  model: "glm-5.3",\n  input: "Explain Kubernetes in 2 sentences.",\n});\nconsole.log(res.output_text);` },
                    { id: 'py', label: 'Python', code: `from openai import OpenAI\nclient = OpenAI(base_url="${openaiBase}", api_key="masdika_ai_YOUR_KEY")\nres = client.responses.create(model="glm-5.3", input="Explain Kubernetes in 2 sentences.")\nprint(res.output_text)` },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Streaming events &amp; Differences</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Event', 'When']}
                  rows={[
                    [<code key="rc" className="font-mono text-cyan-400">response.created / in_progress</code>, 'Stream start with response object.'],
                    [<code key="rd" className="font-mono text-cyan-400">response.reasoning_summary_text.delta</code>, 'Streaming reasoning summary text.'],
                    [<code key="od" className="font-mono text-cyan-400">response.output_text.delta / .done</code>, 'Streaming answer text chunks and completion.'],
                    [<code key="fc" className="font-mono text-cyan-400">response.function_call_arguments.delta / .done</code>, 'Function call arguments (also custom_tool_call_input.done).'],
                    [<code key="cp" className="font-mono text-cyan-400">response.completed / .incomplete</code>, 'Final response with billed usage object.'],
                  ]}
                />
              </div>
            </div>
          )}

          {/* PAGE: IMAGE GENERATION */}
          {page === 'images' && (
            <div className="space-y-6">
              <Callout variant="warning" title="Images are kept for 7 days" isDark={isDark}>
                Every generated image is stored for <strong>7 days</strong> and then deleted permanently together with its URL. Check <code className="font-mono">expires_at</code> in the response and download images you want to keep.
              </Callout>
              <div className="space-y-2">
                <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/images/generations', desc: 'Create one or more images. Charged to your AI balance only when images are delivered.' }} />
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/openai/v1/images/generations', desc: 'List image requests of the last 7 days, newest first, with fresh links.' }} />
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/openai/v1/images/generations/{id}', desc: 'Fetch status and image URLs for async or long-running generation requests.' }} />
              </div>
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Request</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'model', type: 'string (required)', desc: 'Image model ID (e.g. "seedream-image-v5.0-flash", "kling-image-v3", "hy-image-v3.5-preview").' },
                    { prop: 'prompt', type: 'string (required)', desc: 'Text prompt describing the desired image (up to 4,000 chars).' },
                    { prop: 'size?', type: 'string', desc: 'Supported resolution for the chosen model (e.g. "2048x2048" or "1024x1024").' },
                    { prop: 'n?', type: 'number (default 1)', desc: 'Number of images to generate (1 up to model maxN, e.g. up to 4 on Kling Image 3).' },
                    { prop: 'images?', type: 'string[]', desc: 'HTTPS reference image URLs (only for models with refImages > 0).' },
                    { prop: 'response_format?', type: '"url" | "b64_json"', desc: 'Return signed image URLs (default) or inline base64 JSON.' },
                    { prop: 'async?', type: 'boolean (default false)', desc: 'Return 202 immediately with request ID and poll GET /images/generations/{id}.' },
                  ]}
                />
              </div>
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Examples</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  tabs={[
                    { id: 'curl', label: 'cURL', code: `curl ${openaiBase}/images/generations \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "seedream-image-v5.0-flash",\n    "prompt": "A small wooden boat on a calm lake at sunrise, watercolor"\n  }'` },
                    { id: 'js', label: 'JavaScript', code: `import OpenAI from "openai";\nconst client = new OpenAI({ baseURL: "${openaiBase}", apiKey: process.env.MASDIKA_AI_KEY });\nconst img = await client.images.generate({\n  model: "seedream-image-v5.0-flash",\n  prompt: "A small wooden boat on a calm lake at sunrise, watercolor",\n});\nconsole.log(img.data[0].url);` },
                    { id: 'py', label: 'Python', code: `from openai import OpenAI\nclient = OpenAI(base_url="${openaiBase}", api_key="masdika_ai_YOUR_KEY")\nimg = client.images.generate(\n    model="seedream-image-v5.0-flash",\n    prompt="A small wooden boat on a calm lake at sunrise, watercolor",\n)\nprint(img.data[0].url)` },
                  ]}
                />
              </div>
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Async polling (202) &amp; Image errors</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Status / Code', 'Meaning']}
                  rows={[
                    [<code key="p" className="font-mono text-cyan-400">processing (202)</code>, 'Generation queued/running (>80s or async: true). Poll GET /images/generations/{id}.'],
                    [<code key="s" className="font-mono text-emerald-400">succeeded</code>, 'Images delivered with signed URLs and expires_at timestamp.'],
                    [<code key="f" className="font-mono text-rose-400">failed / 422 / 502 / 504</code>, 'Refused prompt, upstream failure, or timeout. Rp 0 charged.'],
                    [<code key="ex" className="font-mono text-amber-400">410 expired</code>, 'Images were automatically deleted after 7 days.'],
                    [<code key="is" className="font-mono text-rose-400">400 invalid_size / invalid_n</code>, 'Unsupported resolution or n exceeds model maxN.'],
                  ]}
                />
              </div>
            </div>
          )}

          {/* PAGE: ANTHROPIC COMPATIBLE */}
          {page === 'anthropic' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/anthropic/v1/messages', desc: 'Anthropic Messages API (supports extended thinking, tools, vision, and streaming).' }} />
                <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/anthropic/v1/messages/count_tokens', badges: ['Free'], desc: 'Estimate input tokens for a messages request. Free - never charged.' }} />
              </div>
              <Callout variant="info" title="Do not append /v1 to Anthropic baseURL" isDark={isDark}>
                Official Anthropic SDKs and Claude Code append <code className="font-mono text-cyan-400">/v1/messages</code> automatically, so use <code className="font-mono text-cyan-400">{anthropicBase}</code>.
              </Callout>
              <CodeBox
                isDark={isDark}
                copiedKey={copiedKey}
                onCopy={(t, id) => handleCopy(t, id)}
                tabs={[
                  { id: 'curl', label: 'cURL', code: `curl ${anthropicBase}/v1/messages \\\n  -H "x-api-key: masdika_ai_YOUR_KEY" \\\n  -H "anthropic-version: 2023-06-01" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "claude-sonnet-4-6",\n    "max_tokens": 2000,\n    "system": "You are a concise assistant.",\n    "messages": [{ "role": "user", "content": "Explain what a VPS is." }]\n  }'` },
                  { id: 'js', label: 'JavaScript', code: `import Anthropic from "@anthropic-ai/sdk";\n\nconst client = new Anthropic({\n  baseURL: "${anthropicBase}",\n  apiKey: process.env.MASDIKA_AI_KEY,\n});\n\nconst msg = await client.messages.create({\n  model: "claude-sonnet-4-6",\n  max_tokens: 2000,\n  messages: [{ role: "user", content: "Hello from Anthropic SDK!" }],\n});\nconsole.log(msg.content);` },
                  { id: 'py', label: 'Python', code: `from anthropic import Anthropic\n\nclient = Anthropic(\n    base_url="${anthropicBase}",\n    api_key="masdika_ai_YOUR_KEY",\n)\n\nmsg = client.messages.create(\n    model="claude-sonnet-4-6",\n    max_tokens=2000,\n    messages=[{"role": "user", "content": "Hello from Anthropic SDK!"}],\n)\nprint(msg.content[0].text)` },
                ]}
              />

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Token usage &amp; Thinking</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Field', 'Meaning', 'Billed as']}
                  rows={[
                    [<code key="ai" className="font-mono text-cyan-400">usage.input_tokens</code>, 'Non-cached prompt tokens (excludes cache_read).', 'Input'],
                    [<code key="acr" className="font-mono text-cyan-400">cache_read_input_tokens</code>, 'Prompt tokens read from prompt cache.', 'Cached input (cheaper)'],
                    [<code key="acw" className="font-mono text-cyan-400">cache_creation_input_tokens</code>, 'Prompt tokens written to cache.', 'Cache-write / Input price'],
                    [<code key="ao" className="font-mono text-cyan-400">usage.output_tokens</code>, 'Everything written, including thinking.', 'Output'],
                  ]}
                />
                <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                  In streaming mode, final billed counts arrive in <code className="font-mono">message_delta</code>. Send <code className="font-mono">thinking: &#123; &quot;type&quot;: &quot;enabled&quot;, &quot;budget_tokens&quot;: 4096 &#125;</code> for extended thinking (keep <code className="font-mono">budget_tokens</code> below <code className="font-mono">max_tokens</code>).
                </p>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>OpenAI ↔ Anthropic automatic conversion</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Parameter', 'Gateway conversion behaviour']}
                  rows={[
                    ['thinking.budget_tokens', 'Maps to reasoning_effort: <=2048 low, <=8192 medium, >8192 high.'],
                    ['reasoning_effort', 'Maps to thinking budget: minimal 1024, low 2048, medium 8192, high 16384 tokens.'],
                    ['response_format', 'Converted to system JSON schema instructions when calling Anthropic-native models.'],
                    ['stop_sequences', 'Only the first 4 stop sequences are kept on OpenAI-native models.'],
                    ['Tools & Vision', 'Fully translated in both directions (function calls, tool_result, images).'],
                  ]}
                />
              </div>
            </div>
          )}

          {/* PAGE: MODELS */}
          {page === 'models' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/openai/v1/models', desc: 'OpenAI-format list of active models this key is permitted to use.' }} />
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/models', desc: 'Detailed Management API catalog with Rupiah pricing tiers, peak windows, limits, capabilities, and imageModels.' }} />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>List models</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  tabs={[
                    { id: 'curl', label: 'cURL', code: `curl ${openaiBase}/models \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY"` },
                    { id: 'js', label: 'JavaScript', code: `const models = await client.models.list();\nfor await (const m of models) console.log(m.id);` },
                    { id: 'py', label: 'Python', code: `for m in client.models.list():\n    print(m.id)` },
                  ]}
                />
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'id', type: 'string', desc: 'Model ID to pass as model in your chat/responses requests.' },
                    { prop: 'display_name / name', type: 'string', desc: 'Human-readable display name.' },
                    { prop: 'owned_by', type: 'string', desc: 'Catalog owner identifier.' },
                    { prop: 'created / created_at', type: 'number / ISO 8601', desc: 'When the model was added to the catalog.' },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Picking a model &amp; Retirement</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Criteria', 'Why it matters']}
                  rows={[
                    [<strong key="pr">Price</strong>, 'Input, cached input, and output price per 1M tokens in Rupiah. Flash models are cheapest for fast/background tasks.'],
                    [<strong key="cp">Capabilities</strong>, 'Check reasoning, tools, structured_output, vision, and caching in Models & Pricing.'],
                    [<strong key="cx">Context &amp; Max Output</strong>, 'Total tokens a request can hold, and max output tokens per reply (reasoning counts toward output).'],
                    [<strong key="rt">Retirement (410)</strong>, 'Retiring models send x-masdika-model-sunset and x-masdika-model-replacement headers for 30 days before returning 410 model_retired.'],
                  ]}
                />
              </div>
            </div>
          )}

          {/* PAGE: PRICING & BILLING */}
          {page === 'pricing' && (
            <div className="space-y-6 text-xs leading-relaxed">
              <Callout variant="info" title="100% Pay-As-You-Go Per Token (No Token Bundles)" isDark={isDark}>
                You do not buy fixed token packs. Top up your <strong>AI Balance</strong> in Rupiah from your Masdika Wallet (minimum Rp 10.000, platform fee Rp {topupFeeRp.toLocaleString('id-ID')}) and pay strictly for exact tokens used.
              </Callout>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Token prices &amp; example</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Price tier', 'Applies to']}
                  rows={[
                    [<strong key="in">Input</strong>, 'Prompt tokens not read from cache (per 1M tokens in Rupiah).'],
                    [<strong key="ca">Cached input</strong>, 'Repeated prefix tokens read from prompt cache (much cheaper).'],
                    [<strong key="ou">Output</strong>, 'Everything generated by the model, including reasoning/thinking tokens.'],
                  ]}
                />
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  code={`# Example: Rp 2.500 input, Rp 250 cached, Rp 10.000 output per 1M tokens\n# Request: prompt_tokens=12,000 (cached_tokens=8,000), completion_tokens=900\n\ninput   (12,000 - 8,000) × 2,500  / 1,000,000 = Rp 10.00\ncached        8,000      ×   250  / 1,000,000 = Rp  2.00\noutput          900      × 10,000 / 1,000,000 = Rp  9.00\n                                         Total = Rp 21.00`}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Peak hours (WIB, UTC+7)</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Days', 'Peak Hours (WIB)', 'Off-Peak']}
                  rows={[
                    ['Monday to Friday', '08:00 - 11:00 and 13:00 - 17:00 WIB', 'All other hours + full weekends'],
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Holds, settlement &amp; zero-charge failures</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Scenario', 'Charge']}
                  rows={[
                    ['Rejected before model call (invalid key, unknown model, 402, 429)', 'Rp 0 - no hold taken.'],
                    ['Upstream provider error or timeout (5xx) before output starts', 'Rp 0 - hold fully released, recorded at Rp 0 in Usage.'],
                    ['Stream cancelled mid-answer by client', 'Charged only for tokens generated up to disconnect.'],
                    ['Successful completion', 'Exact token usage charged; remaining hold refunded immediately.'],
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Available balance, Auto Top-Up &amp; Resellers</h3>
                <div className={cn('rounded-xl border p-4 space-y-2', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                  <div>• <strong>Available Balance:</strong> <code className="font-mono text-cyan-400">Balance + Free Credit - Held</code>. Promotional Free Credit is always spent first before your paid balance.</div>
                  <div>• <strong>Active Service Commitment Guard:</strong> Manual and Auto Top-Up never consume wallet funds committed to active Masdika services (Cloud VPS, Managed DB, Managed Apps, File CDN, Object Storage).</div>
                  <div>• <strong>For Resellers:</strong> Track exact per-key spend via <code className="font-mono text-cyan-400">GET /api/ai/usage?keyId=...</code>, enforce per-client monthly Rupiah budgets on each key, and apply your own markup in your billing layer.</div>
                </div>
              </div>
            </div>
          )}

          {/* PAGE: LIMITS & ERRORS */}
          {page === 'limits' && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Rate limits &amp; Payload caps</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Limit', 'Scope / Value', 'When exceeded']}
                  rows={[
                    [<strong key="kr-l">Key RPM</strong>, 'Optional per-key requests/minute', <code key="kr" className="font-mono text-rose-400">429 rate_limited</code>],
                    [<strong key="ar-l">Account RPM</strong>, '600 requests/minute across all keys', <code key="ar" className="font-mono text-rose-400">429 rate_limited</code>],
                    [<strong key="ms-l">Monthly Spend Limit</strong>, 'Optional Rupiah cap per key (UTC month)', <code key="ms" className="font-mono text-rose-400">403 key_spend_limit_reached</code>],
                    [<strong key="cc-l">Concurrency</strong>, '20 concurrent in-flight requests/account', <code key="cc" className="font-mono text-rose-400">429 too_many_concurrent_requests</code>],
                    [<strong key="mg-l">Management API</strong>, '60 requests/second per key', <code key="mg" className="font-mono text-rose-400">429 RATE_LIMITED</code>],
                    [<strong key="bd-l">Body / Output Cap</strong>, 'Max 8 MB body · Default 16,384 output tokens', <code key="bd" className="font-mono text-rose-400">413 request_too_large</code>],
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Error body &amp; Stream errors</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  tabs={[
                    { id: 'oai-err', label: 'OpenAI Error', code: `{\n  "error": {\n    "message": "Insufficient balance. Top up your AI balance to continue.",\n    "type": "billing_error",\n    "code": "insufficient_balance"\n  }\n}` },
                    { id: 'ant-err', label: 'Anthropic Error', code: `{\n  "type": "error",\n  "error": {\n    "type": "billing_error",\n    "message": "Insufficient balance. Top up your AI balance to continue."\n  }\n}` },
                    { id: 'sse-err', label: 'Stream Error', code: `# OpenAI SSE\ndata: {"error":{"message":"Upstream unreachable","type":"api_error","code":"upstream_unreachable"}}\ndata: [DONE]\n\n# Anthropic SSE\nevent: error\ndata: {"type":"error","error":{"type":"api_error","message":"Upstream unreachable"}}` },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Error codes</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: '400', type: 'invalid_request / unsupported_format', desc: 'Invalid JSON, missing model, unsupported parameter, or wrong endpoint format. Do not retry unchanged.' },
                    { prop: '401', type: 'missing_api_key / invalid_api_key / expired_api_key', desc: 'Missing, unknown, revoked, or expired key.' },
                    { prop: '402', type: 'insufficient_balance', desc: 'AI Balance cannot cover request hold. Top up, enable Auto Top-Up, or lower max_tokens.' },
                    { prop: '403', type: 'key_spend_limit_reached / SCOPE_NOT_ALLOWED', desc: 'Key reached its monthly spend limit or lacks AI API scope.' },
                    { prop: '404', type: 'model_not_found / not_found', desc: 'Unknown/disabled model, not in key allowlist, or wrong base URL.' },
                    { prop: '410', type: 'model_retired', desc: 'Model was retired. Check error message or x-masdika-model-replacement header.' },
                    { prop: '413', type: 'request_too_large', desc: 'Request body exceeds 8 MB.' },
                    { prop: '429', type: 'rate_limited / too_many_concurrent_requests', desc: 'Rate or concurrency limit reached. Retry with exponential backoff.' },
                    { prop: '500 / 502 / 503 / 504', type: 'internal_error / upstream_error / model_unavailable / TIMEOUT', desc: 'Temporary gateway or upstream error. Rp 0 charged. Retry with backoff or fallback model.' },
                  ]}
                />
              </div>

              <Callout variant="info" title="Retry strategy" isDark={isDark}>
                Retry <code className="font-mono">429, 500, 502, 503</code> using exponential backoff (1s, 2s, 4s...) and honor <code className="font-mono">retry-after</code>. Never retry <code className="font-mono">400, 401, 402, 403, 404, 410, 413</code> unchanged.
              </Callout>
            </div>
          )}

          {/* PAGE: MANAGEMENT API */}
          {page === 'management' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Base URL &amp; Authentication</h3>
                <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                  Call <code className="font-mono text-cyan-400">{mgmtBase}</code> with a <strong>Masdika API Key</strong> (<code className="font-mono">masdika_...</code> with <code className="font-mono">AI</code> or <code className="font-mono">ALL</code> scope). Ideal for resellers, billing automation, and custom dashboards. AI Gateway keys (<code className="font-mono">masdika_ai_...</code>) are rejected here.
                </p>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  code={`curl ${mgmtBase}/overview \\\n  -H "Authorization: Bearer masdika_YOUR_API_KEY"`}
                />
              </div>

              <div className="space-y-2">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Endpoints</h3>
                <div className="space-y-2">
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/models', desc: 'All active chat models & imageModels with IDR pricing tiers, promo discounts, and peak windows.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/overview', desc: 'AI balance, held amount, free credit, wallet balance, auto top-up settings, and packs.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/usage', desc: 'Monthly per-model totals and latest 100 requests (?keyId, ?model, ?limit, ?page).' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/metrics', desc: 'Hourly (24h) or daily (7d/30d) WIB series, p95 latency, cache hit rate.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/keys', desc: 'List active AI Gateway keys (without secrets).' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'DELETE', path: '/api/ai/keys/{keyId}', desc: 'Revoke an AI Gateway key immediately.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/topup', badges: ['charges wallet', 'dryRun', 'Idempotency-Key'], desc: 'Move money from Masdika Wallet to AI Balance via packId or amount.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'PUT', path: '/api/ai/auto-topup', badges: ['dryRun'], desc: 'Enable/configure automatic wallet-to-AI refill.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/images', badges: ['dryRun', 'Idempotency-Key'], desc: 'Generate images billed to AI balance.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/images', desc: 'List image generation requests of the last 7 days.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/images/{requestId}', desc: 'Poll image request status & URLs.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/chat', desc: 'Non-streaming single chat reply billed to AI balance (95s timeout).' }} />
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Top up &amp; Auto top-up</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'packId?', type: 'string', desc: 'Pack ID (e.g. "pack-50k", "pack-100k", "pack-250k", "pack-500k", "pack-1m"). Send either packId or amount.' },
                    { prop: 'amount?', type: 'number', desc: 'Custom top-up amount in Rupiah (minimum Rp 10.000).' },
                    { prop: 'Idempotency-Key', type: 'header (required on live)', desc: '8-128 chars to prevent duplicate wallet charges on retries. Preview first with ?dryRun=true.' },
                  ]}
                />
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  tabs={[
                    { id: 'dry', label: 'Topup Dry Run', code: `curl -X POST "${mgmtBase}/topup?dryRun=true" \\\n  -H "Authorization: Bearer masdika_YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{ "amount": 100000 }'` },
                    { id: 'real', label: 'Topup Execute', code: `curl -X POST ${mgmtBase}/topup \\\n  -H "Authorization: Bearer masdika_YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -H "Idempotency-Key: ai-topup-2026-11-16-0001" \\\n  -d '{ "amount": 100000 }'` },
                    { id: 'auto', label: 'Auto Top-Up', code: `curl -X PUT ${mgmtBase}/auto-topup \\\n  -H "Authorization: Bearer masdika_YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{ "enabled": true, "threshold": 20000, "amount": 100000 }'` },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Images &amp; Chat</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  tabs={[
                    { id: 'img', label: 'Generate Image', code: `curl -X POST ${mgmtBase}/images \\\n  -H "Authorization: Bearer masdika_YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -H "Idempotency-Key: img-2026-11-16-0001" \\\n  -d '{ "model": "kling-image-v3", "prompt": "A lighthouse at dusk, watercolor" }'` },
                    { id: 'chat', label: 'Chat Reply', code: `curl -X POST ${mgmtBase}/chat \\\n  -H "Authorization: Bearer masdika_YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{ "model": "glm-5.3", "messages": [{ "role": "user", "content": "Write a bakery tagline." }], "maxTokens": 200 }'` },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Management API errors</h3>
                <DocTable
                  isDark={isDark}
                  headers={['Status', 'Code', 'When']}
                  rows={[
                    ['401', <code key="ak" className="font-mono text-rose-400">NO_API_KEY / INVALID_API_KEY</code>, 'Missing, revoked, or expired Masdika API key.'],
                    ['403', <code key="sc" className="font-mono text-rose-400">SCOPE_NOT_ALLOWED</code>, 'Key does not have AI or ALL scope enabled.'],
                    ['400', <code key="ik" className="font-mono text-rose-400">IDEMPOTENCY_KEY_REQUIRED / AMOUNT_TOO_SMALL</code>, 'Missing Idempotency-Key or top-up amount below minimum.'],
                    ['402', <code key="iw" className="font-mono text-rose-400">INSUFFICIENT_WALLET</code>, 'Wallet available balance cannot cover top-up.'],
                    ['409', <code key="ip" className="font-mono text-amber-400">REQUEST_IN_PROGRESS</code>, 'Top-up with the same Idempotency-Key is still running.'],
                    ['429', <code key="rl" className="font-mono text-rose-400">RATE_LIMITED</code>, 'Exceeded 60 requests/second on Management API.'],
                  ]}
                />
              </div>
            </div>
          )}

          {/* Previous / Next Page Navigation Cards (Helipod style) */}
          <div className={cn('grid grid-cols-1 sm:grid-cols-2 gap-3 pt-6 border-t', isDark ? 'border-white/[0.08]' : 'border-slate-200')}>
            {prevPageId ? (
              <button
                type="button"
                onClick={() => selectDocPage(prevPageId)}
                className={cn(
                  'rounded-xl border p-4 text-left transition-all cursor-pointer outline-none focus:outline-none space-y-1.5',
                  isDark ? 'bg-[#0b0d12] border-white/[0.08] hover:border-cyan-500/40' : 'bg-slate-50 border-slate-200 hover:border-cyan-500/50',
                )}
              >
                <div className={cn('inline-flex items-center gap-1.5 text-xs font-bold', isDark ? 'text-white' : 'text-slate-900')}>
                  <ChevronLeft className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{pageMeta[prevPageId].title}</span>
                </div>
                <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{pageMeta[prevPageId].subtitle}</p>
              </button>
            ) : (
              <div className="hidden sm:block" />
            )}

            {nextPageId && (
              <button
                type="button"
                onClick={() => selectDocPage(nextPageId)}
                className={cn(
                  'rounded-xl border p-4 text-right transition-all cursor-pointer outline-none focus:outline-none space-y-1.5 sm:col-start-2',
                  isDark ? 'bg-[#0b0d12] border-white/[0.08] hover:border-cyan-500/40' : 'bg-slate-50 border-slate-200 hover:border-cyan-500/50',
                )}
              >
                <div className={cn('inline-flex items-center justify-end gap-1.5 text-xs font-bold w-full', isDark ? 'text-white' : 'text-slate-900')}>
                  <span>{pageMeta[nextPageId].title}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-cyan-400" />
                </div>
                <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{pageMeta[nextPageId].subtitle}</p>
              </button>
            )}
          </div>
        </main>

        {/* Right "On this page" Anchor Rail */}
        <aside className={cn('hidden xl:block xl:col-span-2 xl:sticky xl:top-6 xl:self-start border-l p-5 space-y-3', isDark ? 'border-white/[0.08]' : 'border-slate-200')}>
          <div className={cn('flex items-center gap-1.5 text-[11px] font-semibold', isDark ? 'text-zinc-400' : 'text-slate-600')}>
            <List className="w-3.5 h-3.5" />
            <span>On this page</span>
          </div>
          <ul className="space-y-2 border-l border-white/[0.08] pl-3">
            {meta.anchors.map((a, idx) => (
              <li
                key={a}
                className={cn(
                  'text-xs leading-snug',
                  idx === 0
                    ? 'text-cyan-400 font-semibold'
                    : isDark
                    ? 'text-zinc-500'
                    : 'text-slate-500',
                )}
              >
                {a}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
