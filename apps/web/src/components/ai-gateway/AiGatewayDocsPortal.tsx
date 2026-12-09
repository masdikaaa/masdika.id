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
            <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {tabs.map((t) => {
                const active = t.id === (currentTab?.id || activeTabId);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTabId(t.id)}
                    className={cn(
                      'px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer outline-none focus:outline-none',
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
            </div>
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
      subtitle: `One API key for ${modelCount || 73}+ chat models and ${imageModelCount || 13} image models, billed per token in Rupiah.`,
      anchors: ['Base URLs', 'Quickstart', 'Supported protocols'],
    },
    authentication: {
      title: 'Authentication',
      subtitle: 'Authenticate gateway inference with AI keys (masdika_ai_...) or manage billing & usage with Masdika API keys (masdika_...).',
      anchors: ['Key types', 'Headers', 'Restrictions & expiry'],
    },
    'coding-tools': {
      title: 'Coding tools & Agents',
      subtitle: 'Connect Claude Code, Codex CLI, opencode, Cursor, Windsurf, Cline, Roo Code, Kilo Code, Copilot, Zed, Continue, Aider, OpenClaw, Hermes Agent, and n8n.',
      anchors: ['Select tool', 'Install & config', 'Recommended models'],
    },
    openai: {
      title: 'OpenAI compatible',
      subtitle: 'Standard Chat Completions endpoint with streaming SSE, tool calling, vision, and JSON mode.',
      anchors: ['Endpoint', 'Request', 'Examples', 'Response'],
    },
    responses: {
      title: 'Responses API',
      subtitle: 'Stateless OpenAI Responses API (/v1/responses) for OpenAI Codex CLI and newer OpenAI SDKs.',
      anchors: ['Endpoint', 'Request', 'Examples', 'Response'],
    },
    images: {
      title: 'Image generation',
      subtitle: 'Create images with POST /v1/images/generations (OpenAI format). Images are kept for 7 days.',
      anchors: ['Endpoints', 'Request', 'Examples', 'Response'],
    },
    anthropic: {
      title: 'Anthropic compatible',
      subtitle: 'Use official Anthropic SDKs and Claude Code with /v1/messages and /v1/messages/count_tokens.',
      anchors: ['Endpoints', 'Base URL rule', 'Examples', 'Response'],
    },
    models: {
      title: 'Models',
      subtitle: 'Discover active chat and image models, context windows, and live Rupiah pricing programmatically.',
      anchors: ['Endpoints', 'Example', 'Response'],
    },
    pricing: {
      title: 'Pricing and billing',
      subtitle: 'Pay-as-you-go per token in Rupiah from your AI Balance - no token bundles or expiring quotas.',
      anchors: ['Pay-as-you-go per token', 'Hold & settle lifecycle', 'Token formula & Peak hours', 'Image billing & Commitment'],
    },
    limits: {
      title: 'Limits and errors',
      subtitle: 'Rate limits, payload caps, response headers, and standard HTTP error codes.',
      anchors: ['Rate & size limits', 'Error codes'],
    },
    management: {
      title: 'Management API',
      subtitle: 'Read prices, balance, usage and metrics, revoke AI keys, top up AI balance, generate images, and chat using a Masdika API key.',
      anchors: ['Base URL & keys', 'Endpoints', 'Top up & Auto top-up', 'Images & Chat', 'Errors'],
    },
  };

  const getPageMarkdown = () => {
    const meta = pageMeta[page];
    return `# ${meta.title}\n\n${meta.subtitle}\n\n- OpenAI Base URL: ${openaiBase}\n- Anthropic Base URL: ${anthropicBase}\n- Management Base URL: ${mgmtBase}\n`;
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
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Base URLs</h3>
                <div className="grid grid-cols-1 gap-2.5">
                  {[
                    { label: 'OpenAI Base URL', url: openaiBase },
                    { label: 'Anthropic Base URL', url: anthropicBase },
                    { label: 'Management API Base URL', url: mgmtBase },
                  ].map((b) => (
                    <div key={b.label} className={cn('rounded-xl border px-4 py-2.5 flex items-center justify-between gap-3', isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{b.label}</div>
                        <code className="text-xs font-mono text-cyan-400 break-all">{b.url}</code>
                      </div>
                      <button type="button" onClick={() => handleCopy(b.url, b.label, `${b.label} copied`)} className="text-zinc-400 hover:text-cyan-400 cursor-pointer shrink-0">
                        {copiedKey === b.label ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Quickstart</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(txt, id) => handleCopy(txt, id)}
                  tabs={[
                    {
                      id: 'curl',
                      label: 'cURL',
                      code: `curl ${openaiBase}/chat/completions \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "${sampleModel}",\n    "messages": [{ "role": "user", "content": "Explain Cloud VPS in 2 sentences." }]\n  }'`,
                    },
                    {
                      id: 'node',
                      label: 'JavaScript',
                      code: `import OpenAI from "openai";\n\nconst client = new OpenAI({\n  baseURL: "${openaiBase}",\n  apiKey: process.env.MASDIKA_AI_KEY,\n});\n\nconst res = await client.chat.completions.create({\n  model: "${sampleModel}",\n  messages: [{ role: "user", content: "Hello!" }],\n});\nconsole.log(res.choices[0].message.content);`,
                    },
                    {
                      id: 'python',
                      label: 'Python',
                      code: `import os\nfrom openai import OpenAI\n\nclient = OpenAI(\n    base_url="${openaiBase}",\n    api_key=os.environ["MASDIKA_AI_KEY"],\n)\n\nres = client.chat.completions.create(\n    model="${sampleModel}",\n    messages=[{"role": "user", "content": "Hello!"}],\n)\nprint(res.choices[0].message.content)`,
                    },
                  ]}
                />
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Supported protocols</h3>
                <div className="space-y-2">
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/chat/completions', desc: 'OpenAI Chat Completions, streaming SSE, tools, vision, reasoning.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/responses', desc: 'OpenAI Responses API for Codex CLI and newer OpenAI SDKs.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/images/generations', desc: 'OpenAI Images API for Seedream, Kling, Vega, Vidu, and Hunyuan Image.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/anthropic/v1/messages', desc: 'Anthropic Messages API for @anthropic-ai/sdk and Claude Code CLI.' }} />
                </div>
              </div>
            </div>
          )}

          {/* PAGE: AUTHENTICATION */}
          {page === 'authentication' && (
            <div className="space-y-6">
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Key types</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className={cn('rounded-xl border p-4 space-y-1.5', isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
                    <div className="flex items-center gap-2 text-xs font-bold text-cyan-400">
                      <ShieldCheck className="w-4 h-4" /> AI Gateway Key
                    </div>
                    <code className="text-xs font-mono text-zinc-300">masdika_ai_...</code>
                    <p className="text-xs text-zinc-400">Used for model inference (/v1/chat/completions, /v1/responses, /v1/messages, /v1/images/generations). Max 25 active keys.</p>
                  </div>
                  <div className={cn('rounded-xl border p-4 space-y-1.5', isDark ? 'bg-[#0b0d12] border-white/[0.08]' : 'bg-slate-50 border-slate-200')}>
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
                      <ShieldCheck className="w-4 h-4" /> Masdika API Key
                    </div>
                    <code className="text-xs font-mono text-zinc-300">masdika_...</code>
                    <p className="text-xs text-zinc-400">Used for Management API (/api/ai/overview, /api/ai/topup, /api/ai/usage, /api/ai/keys, /api/ai/chat).</p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Headers</h3>
                <CodeBox
                  isDark={isDark}
                  copiedKey={copiedKey}
                  onCopy={(t, id) => handleCopy(t, id)}
                  code={`# OpenAI format\nAuthorization: Bearer masdika_ai_YOUR_KEY\n\n# Anthropic format (also supported everywhere)\nx-api-key: masdika_ai_YOUR_KEY`}
                />
              </div>

              <Callout variant="info" title="Restrictions, spend limits & expiry" isDark={isDark}>
                Each AI Gateway key can optionally restrict <strong>Allowed Models</strong>, cap <strong>Monthly Spend Limit (Rp)</strong>, and set an <strong>Expiry Date (days)</strong>. Always keep keys in server/CLI environment variables and never expose them in browser code.
              </Callout>
            </div>
          )}

          {/* PAGE: CODING TOOLS */}
          {page === 'coding-tools' && (
            <div className="space-y-5">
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

                <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                        'px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer',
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
                </div>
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
                  </div>
                );
              })()}
            </div>
          )}

          {/* PAGE: OPENAI COMPATIBLE */}
          {page === 'openai' && (
            <div className="space-y-6">
              <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/chat/completions', desc: 'Chat completions with streaming SSE, tool calling, JSON mode, vision, and reasoning.' }} />
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Request</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'model', type: 'string', desc: `Required. Active model ID (e.g. "${sampleModel}", "glm-5.3", "claude-sonnet-4-6").` },
                    { prop: 'messages', type: 'array', desc: 'Required. List of { role: "system" | "user" | "assistant", content } objects.' },
                    { prop: 'stream?', type: 'boolean', desc: 'Stream Server-Sent Events (SSE) token by token. Default false.' },
                    { prop: 'max_completion_tokens?', type: 'number', desc: 'Maximum generated tokens. Default cap 16,384.' },
                    { prop: 'temperature?', type: 'number', desc: 'Sampling temperature between 0 and 2.' },
                    { prop: 'tools?', type: 'array', desc: 'OpenAI function/tool definitions for tool calling.' },
                    { prop: 'response_format?', type: 'object', desc: 'Use { "type": "json_object" } for structured JSON output.' },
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
                    { id: 'curl', label: 'cURL', code: `curl ${openaiBase}/chat/completions \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "${sampleModel}",\n    "stream": false,\n    "messages": [{ "role": "user", "content": "Hello!" }]\n  }'` },
                    { id: 'js', label: 'JavaScript', code: `import OpenAI from "openai";\nconst client = new OpenAI({ baseURL: "${openaiBase}", apiKey: process.env.MASDIKA_AI_KEY });\nconst res = await client.chat.completions.create({\n  model: "${sampleModel}",\n  messages: [{ role: "user", content: "Hello!" }],\n});\nconsole.log(res.choices[0].message.content);` },
                    { id: 'py', label: 'Python', code: `from openai import OpenAI\nclient = OpenAI(base_url="${openaiBase}", api_key="masdika_ai_YOUR_KEY")\nres = client.chat.completions.create(\n    model="${sampleModel}",\n    messages=[{"role": "user", "content": "Hello!"}],\n)\nprint(res.choices[0].message.content)` },
                    { id: 'go', label: 'Go', code: `client := openai.NewClient(\n  option.WithBaseURL("${openaiBase}"),\n  option.WithAPIKey(os.Getenv("MASDIKA_AI_KEY")),\n)` },
                    { id: 'php', label: 'PHP', code: `$res = Http::withToken(env('MASDIKA_AI_KEY'))\n  ->post('${openaiBase}/chat/completions', [\n    'model' => '${sampleModel}',\n    'messages' => [['role' => 'user', 'content' => 'Hello!']],\n  ])->json();` },
                  ]}
                />
              </div>
            </div>
          )}

          {/* PAGE: RESPONSES API */}
          {page === 'responses' && (
            <div className="space-y-6">
              <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/responses', desc: 'Stateless Responses API for OpenAI Codex CLI and newer OpenAI SDK clients.' }} />
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Request</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'model', type: 'string', desc: 'Required. Active model ID (e.g. "glm-5.3").' },
                    { prop: 'input', type: 'string | array', desc: 'Required. User prompt string or structured input items.' },
                    { prop: 'instructions?', type: 'string', desc: 'Optional system-level instructions.' },
                    { prop: 'max_output_tokens?', type: 'number', desc: 'Maximum output tokens.' },
                    { prop: 'stream?', type: 'boolean', desc: 'Stream SSE events when true.' },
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
                    { id: 'curl', label: 'cURL', code: `curl ${openaiBase}/responses \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{\n    "model": "glm-5.3",\n    "instructions": "Be concise.",\n    "input": "Explain Kubernetes in 2 sentences."\n  }'` },
                    { id: 'js', label: 'JavaScript', code: `import OpenAI from "openai";\nconst client = new OpenAI({ baseURL: "${openaiBase}", apiKey: process.env.MASDIKA_AI_KEY });\nconst res = await client.responses.create({\n  model: "glm-5.3",\n  input: "Explain Kubernetes in 2 sentences.",\n});\nconsole.log(res.output_text);` },
                  ]}
                />
              </div>
            </div>
          )}

          {/* PAGE: IMAGE GENERATION */}
          {page === 'images' && (
            <div className="space-y-6">
              <Callout variant="warning" title="Images are kept for 7 days" isDark={isDark}>
                Generated images are retained for <strong>7 days</strong> and then deleted automatically. Download the ones you want to keep.
              </Callout>
              <div className="space-y-2">
                <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/openai/v1/images/generations', desc: 'Create one or more images. Charged to your AI balance only when images are delivered.' }} />
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/openai/v1/images/generations', desc: 'List image requests of the last 7 days, newest first.' }} />
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/openai/v1/images/generations/{id}', desc: 'Fetch status and image URLs for a specific generation request.' }} />
              </div>
              <div className="space-y-2.5">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Request</h3>
                <PropTable
                  isDark={isDark}
                  rows={[
                    { prop: 'model', type: 'string', desc: 'Image model ID (e.g. "seedream-image-v5.0-flash", "kling-image-v3", "hy-image-v3.5-preview").' },
                    { prop: 'prompt', type: 'string', desc: 'Text prompt describing the desired image.' },
                    { prop: 'size?', type: 'string', desc: 'Supported resolution for the chosen model (e.g. "2048x2048" or "1024x1024").' },
                    { prop: 'n?', type: 'number', desc: 'Number of images to generate (1 up to model maxN).' },
                    { prop: 'images?', type: 'string[]', desc: 'HTTPS reference image URLs (only for models with refImages > 0).' },
                    { prop: 'response_format?', type: '"url" | "b64_json"', desc: 'Return signed image URLs or base64 JSON.' },
                    { prop: 'async?', type: 'boolean', desc: 'Return job ID immediately and poll GET /images/generations/{id}.' },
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
            </div>
          )}

          {/* PAGE: ANTHROPIC COMPATIBLE */}
          {page === 'anthropic' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/anthropic/v1/messages', desc: 'Anthropic Messages API (supports extended thinking, tools, and streaming).' }} />
                <EndpointCard isDark={isDark} item={{ method: 'POST', path: '/api/ai/anthropic/v1/messages/count_tokens', desc: 'Estimate input tokens for a messages request. Free - never charged.' }} />
              </div>
              <Callout variant="info" title="Do not append /v1 to Anthropic baseURL" isDark={isDark}>
                Official Anthropic SDKs and Claude Code append <code className="font-mono text-cyan-400">/v1/messages</code> automatically, so use <code className="font-mono text-cyan-400">{anthropicBase}</code>.
              </Callout>
              <CodeBox
                isDark={isDark}
                copiedKey={copiedKey}
                onCopy={(t, id) => handleCopy(t, id)}
                tabs={[
                  { id: 'js', label: 'JavaScript', code: `import Anthropic from "@anthropic-ai/sdk";\n\nconst client = new Anthropic({\n  baseURL: "${anthropicBase}",\n  apiKey: process.env.MASDIKA_AI_KEY,\n});\n\nconst msg = await client.messages.create({\n  model: "claude-sonnet-4-6",\n  max_tokens: 2000,\n  messages: [{ role: "user", content: "Hello from Anthropic SDK!" }],\n});\nconsole.log(msg.content);` },
                  { id: 'py', label: 'Python', code: `from anthropic import Anthropic\n\nclient = Anthropic(\n    base_url="${anthropicBase}",\n    api_key="masdika_ai_YOUR_KEY",\n)\n\nmsg = client.messages.create(\n    model="claude-sonnet-4-6",\n    max_tokens=2000,\n    messages=[{"role": "user", "content": "Hello from Anthropic SDK!"}],\n)\nprint(msg.content[0].text)` },
                ]}
              />
            </div>
          )}

          {/* PAGE: MODELS */}
          {page === 'models' && (
            <div className="space-y-5">
              <div className="space-y-2">
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/openai/v1/models', desc: 'OpenAI-format list of active models.' }} />
                <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/models', desc: 'Detailed Management API catalog with IDR pricing tiers, peak windows, and imageModels.' }} />
              </div>
              <CodeBox
                isDark={isDark}
                copiedKey={copiedKey}
                onCopy={(t, id) => handleCopy(t, id)}
                code={`curl ${openaiBase}/models \\\n  -H "Authorization: Bearer masdika_ai_YOUR_KEY"`}
              />
            </div>
          )}

          {/* PAGE: PRICING & BILLING */}
          {page === 'pricing' && (
            <div className="space-y-4 text-xs leading-relaxed">
              <Callout variant="info" title="100% Pay-As-You-Go Per Token (No Token Bundles)" isDark={isDark}>
                You do not buy fixed token packs. Simply top up your <strong>AI Balance</strong> in Rupiah from your Masdika Wallet (minimum Rp 10.000, platform fee Rp {topupFeeRp.toLocaleString('id-ID')}) and pay only for the exact tokens each request uses.
              </Callout>

              <div className={cn('rounded-xl border p-4 space-y-2', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                <div className={cn('font-bold text-sm', isDark ? 'text-white' : 'text-slate-900')}>Hold, Settle &amp; Zero Charge on Failure</div>
                <p>Before forwarding a request, the gateway reserves a small estimated hold from your AI Balance. Once the model finishes, only the exact token cost is settled and any unused hold is immediately refunded.</p>
                <p>Failed or rejected upstream requests (<code className="font-mono">4xx/5xx</code>) are <strong>never charged (Rp 0)</strong> - the full hold is released back to your AI Balance.</p>
              </div>

              <div className={cn('rounded-xl border p-4 space-y-2', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                <div className={cn('font-bold text-sm', isDark ? 'text-white' : 'text-slate-900')}>Token Formula, Prompt Caching &amp; Peak Hours (WIB)</div>
                <p>Cost formula: <code className="font-mono text-cyan-400">(input × inputPrice + cached × cachePrice + output × outputPrice) / 1,000,000</code> in Rupiah.</p>
                <p>Cached prompt reads are billed at the lower <code className="font-mono">cachePrice</code>. Models marked with <strong>Peak Pricing</strong> apply peak multipliers on <strong>Monday-Friday, 08:00-11:00 and 13:00-17:00 WIB</strong>.</p>
              </div>

              <div className={cn('rounded-xl border p-4 space-y-2', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                <div className={cn('font-bold text-sm', isDark ? 'text-white' : 'text-slate-900')}>Image Billing &amp; Active Service Commitment Guard</div>
                <p>Image generation is billed <strong>per delivered image</strong> according to the model and resolution. Failed or refused generations cost Rp 0.</p>
                <p>Both manual and Auto Top-Up always protect the wallet balance locked by your active Masdika services (Cloud VPS, Managed Database, Managed Apps, File CDN, Object Storage) so AI top-ups never consume committed service funds.</p>
              </div>
            </div>
          )}

          {/* PAGE: LIMITS & ERRORS */}
          {page === 'limits' && (
            <div className="space-y-5">
              <div className={cn('rounded-xl border p-4 text-xs leading-relaxed space-y-1', isDark ? 'bg-[#0b0d12] border-white/[0.08] text-zinc-300' : 'bg-slate-50 border-slate-200 text-slate-700')}>
                <div>• Gateway rate limit: <strong>600 requests/minute</strong> per account</div>
                <div>• Management API rate limit: <strong>60 requests/second</strong> per key</div>
                <div>• Max request body: <strong>8 MB</strong> · Default output cap: <strong>16,384 tokens</strong></div>
                <div>• Every gateway response includes <code className="font-mono text-cyan-400">x-request-id</code> and <code className="font-mono text-cyan-400">x-masdika-model</code> headers.</div>
              </div>
              <PropTable
                isDark={isDark}
                rows={[
                  { prop: '400', type: 'invalid_request / unsupported_format', desc: 'Invalid JSON, missing model, or invalid parameter.' },
                  { prop: '401', type: 'missing_api_key / invalid_api_key', desc: 'Missing, unknown, expired, or revoked key.' },
                  { prop: '402', type: 'insufficient_balance', desc: 'AI balance cannot cover the request hold. Top up or enable Auto Top-Up.' },
                  { prop: '403', type: 'key_spend_limit_reached / SCOPE_NOT_ALLOWED', desc: 'Key reached its monthly spend limit or lacks required scope.' },
                  { prop: '404 / 410', type: 'model_not_found / model_retired', desc: 'Unknown, disabled, or retired model ID.' },
                  { prop: '413', type: 'request_too_large', desc: 'Request body exceeds 8 MB.' },
                  { prop: '429', type: 'rate_limited', desc: 'Too many requests. Retry with exponential backoff.' },
                  { prop: '502 / 503 / 504', type: 'upstream_error / TIMEOUT', desc: 'Upstream failure or timeout (>95s). Rp 0 charged.' },
                ]}
              />
            </div>
          )}

          {/* PAGE: MANAGEMENT API */}
          {page === 'management' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <h3 className={cn('text-base font-bold', isDark ? 'text-white' : 'text-slate-900')}>Base URL &amp; Authentication</h3>
                <p className={cn('text-xs leading-relaxed', isDark ? 'text-zinc-400' : 'text-slate-600')}>
                  Call <code className="font-mono text-cyan-400">{mgmtBase}</code> with a <strong>Masdika API Key</strong> (<code className="font-mono">masdika_...</code> with <code className="font-mono">AI</code> or <code className="font-mono">ALL</code> scope). AI Gateway keys (<code className="font-mono">masdika_ai_...</code>) are rejected here.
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
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/models', desc: 'All active chat models & imageModels with IDR pricing.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/overview', desc: 'AI balance, wallet balance, auto top-up settings, and top-up packs.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/usage', desc: 'Monthly per-model totals and latest 100 requests (?keyId, ?model, ?limit, ?page).' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/metrics', desc: 'Hourly (24h) or daily (7d/30d) WIB series, p95 latency, cache hit rate.' }} />
                  <EndpointCard isDark={isDark} item={{ method: 'GET', path: '/api/ai/keys', desc: 'List AI Gateway keys (without secrets).' }} />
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
