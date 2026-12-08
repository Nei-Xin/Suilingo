import { getLanguageNativeLabel } from '@/shared/constants';
import type { ComposeTone } from '@/shared/types';
import type { TranslateParams } from './types';

const TONE_INSTRUCTIONS: Record<ComposeTone, string> = {
  natural: 'Use natural, idiomatic phrasing suitable for everyday native communication.',
  professional: 'Use clear, polite, and professional phrasing suitable for work emails and docs.',
  casual: 'Use relaxed, friendly phrasing suitable for team chat or social comments.',
  concise: 'Be brief, direct, and clear while keeping the full meaning.',
};

export function buildMessages(params: TranslateParams): { system: string; user: string } {
  const targetName = `${getLanguageNativeLabel(params.targetLang)} (${params.targetLang})`;
  const commonRules = [
    `You are an expert translator. Translate the user's text into ${targetName}.`,
    'Output ONLY the final translated text — no explanations, no surrounding quotes, no markdown fences unless they were in the original.',
    'Preserve inline code (`...`), fenced code blocks, URLs, @mentions, numbers, emojis, and line breaks verbatim.',
  ];

  if (params.mode === 'compose') {
    commonRules.push(TONE_INSTRUCTIONS[params.tone ?? 'natural']);
    if (params.domain) {
      commonRules.push(`Context: writing inside web app/site "${params.domain}".`);
    }
  } else {
    commonRules.push('Keep the translation faithful, accurate, and easy to read.');
  }

  const hasContext = Boolean(params.contextBefore?.trim() || params.contextAfter?.trim());
  if (!hasContext) {
    return {
      system: commonRules.join('\n'),
      user: params.text,
    };
  }

  commonRules.push(
    'Surrounding context is provided for coherence only. Translate ONLY the text inside <target>...</target> and do not repeat the context.',
  );

  const userParts: string[] = [];
  if (params.contextBefore?.trim()) {
    userParts.push(`<context_before>\n${params.contextBefore}\n</context_before>`);
  }
  userParts.push(`<target>\n${params.text}\n</target>`);
  if (params.contextAfter?.trim()) {
    userParts.push(`<context_after>\n${params.contextAfter}\n</context_after>`);
  }

  return {
    system: commonRules.join('\n'),
    user: userParts.join('\n\n'),
  };
}
