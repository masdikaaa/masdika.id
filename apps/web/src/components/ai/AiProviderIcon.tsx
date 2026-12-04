'use client';

import React from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

interface AiProviderMeta {
  src: string;
  label: string;
  monochrome?: boolean;
}

const PROVIDER_ICON_MAP: Array<{ match: RegExp; meta: AiProviderMeta }> = [
  { match: /(?:^|[^a-z])(openai|gpt|o1-|o3-|o4-|chatgpt)/i, meta: { src: '/images/ai/openai.svg', label: 'OpenAI', monochrome: true } },
  { match: /(?:^|[^a-z])(anthropic|claude)/i, meta: { src: '/images/ai/anthropic.svg', label: 'Anthropic' } },
  { match: /(?:^|[^a-z])(qwen|wand-vega|wan)/i, meta: { src: '/images/ai/qwen.svg', label: 'Qwen' } },
  { match: /(?:^|[^a-z])(deepseek)/i, meta: { src: '/images/ai/deepseek.svg', label: 'DeepSeek' } },
  { match: /(?:^|[^a-z])(hunyuan|hy-image|hy4)/i, meta: { src: '/images/ai/hunyuan.svg', label: 'Hunyuan' } },
  { match: /(?:^|[^a-z])(glm|zhipu|chatglm)/i, meta: { src: '/images/ai/glm.svg', label: 'GLM' } },
  { match: /(?:^|[^a-z])(kimi|moonshot)/i, meta: { src: '/images/ai/kimi.svg', label: 'Kimi' } },
  { match: /(?:^|[^a-z])(minimax)/i, meta: { src: '/images/ai/minimax.svg', label: 'MiniMax' } },
  { match: /(?:^|[^a-z])(google|gemini|gemma|imagen)/i, meta: { src: '/images/ai/google.svg', label: 'Google' } },
  { match: /(?:^|[^a-z])(meta|llama)/i, meta: { src: '/images/ai/meta.svg', label: 'Meta' } },
  { match: /(?:^|[^a-z])(grok|xai)/i, meta: { src: '/images/ai/grok.svg', label: 'Grok', monochrome: true } },
  { match: /(?:^|[^a-z])(mistral|codestral|pixtral)/i, meta: { src: '/images/ai/mistral.svg', label: 'Mistral' } },
  { match: /(?:^|[^a-z])(flux)/i, meta: { src: '/images/ai/flux.svg', label: 'Flux', monochrome: true } },
  { match: /(?:^|[^a-z])(kling)/i, meta: { src: '/images/ai/kling.svg', label: 'Kling' } },
  { match: /(?:^|[^a-z])(vidu)/i, meta: { src: '/images/ai/vidu.svg', label: 'Vidu' } },
  { match: /(?:^|[^a-z])(seedream|bytedance|doubao)/i, meta: { src: '/images/ai/seedream.svg', label: 'Seedream' } },
];

export function resolveAiProviderIcon(
  provider?: string | null,
  modelId?: string | null,
  name?: string | null,
): AiProviderMeta | null {
  const candidates = [provider, modelId, name].filter(Boolean) as string[];
  for (const raw of candidates) {
    for (const entry of PROVIDER_ICON_MAP) {
      if (entry.match.test(raw)) {
        return entry.meta;
      }
    }
  }
  return null;
}

export function AiProviderIcon({
  provider,
  modelId,
  name,
  size = 16,
  onCyan = false,
  onLight = false,
  className,
}: {
  provider?: string | null;
  modelId?: string | null;
  name?: string | null;
  size?: number;
  onCyan?: boolean;
  onLight?: boolean;
  className?: string;
}) {
  const meta = resolveAiProviderIcon(provider, modelId, name);
  if (!meta) {
    return (
      <Sparkles
        style={{ width: size, height: size }}
        className={cn(
          'shrink-0',
          onCyan ? 'text-slate-950' : onLight ? 'text-slate-700' : 'text-cyan-400',
          className,
        )}
      />
    );
  }

  return (
    <img
      src={meta.src}
      alt={meta.label}
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={cn(
        'object-contain shrink-0',
        meta.monochrome && !onCyan && !onLight && 'dark:invert',
        className,
      )}
    />
  );
}
