import type { ProviderType } from '@/shared/types';
import { GeminiProvider } from './gemini';
import { OpenAICompatibleProvider } from './openai-compatible';
import type { TranslationProvider } from './types';

const openaiProvider = new OpenAICompatibleProvider();
const geminiProvider = new GeminiProvider();

export function getProvider(type: ProviderType): TranslationProvider {
  return type === 'gemini' ? geminiProvider : openaiProvider;
}

export * from './types';
export * from './prompts';
export { OpenAICompatibleProvider } from './openai-compatible';
export { GeminiProvider } from './gemini';
