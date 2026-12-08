import { getLanguageNativeLabel } from '@/shared/constants';
import type { TranslateParams } from './types';

const DEFAULT_COMPOSE_TONE_RULE =
  'Use natural, idiomatic phrasing suitable for everyday native communication.';

export function buildMessages(params: TranslateParams): { system: string; user: string } {
  const targetName = `${getLanguageNativeLabel(params.targetLang)} (${params.targetLang})`;
  const commonRules = [
    `You are an expert translator. Translate the user's text into ${targetName}.`,
    'Output ONLY the final translated text — no explanations, no surrounding quotes, no markdown fences unless they were in the original.',
    'Preserve inline code (`...`), fenced code blocks, URLs, @mentions, numbers, emojis, and line breaks verbatim.',
  ];

  if (params.mode === 'compose') {
    const customTone = params.tone?.trim();
    commonRules.push(
      customTone
        ? `Follow this user-specified tone and style: ${customTone}`
        : DEFAULT_COMPOSE_TONE_RULE,
    );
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
