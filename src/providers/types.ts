import type { ComposeTone, LanguageCode, ProviderProfile, TranslateErrorCode } from '@/shared/types';

export interface TranslateParams {
  mode: 'reading' | 'compose';
  text: string;
  targetLang: LanguageCode;
  tone?: ComposeTone;
  contextBefore?: string;
  contextAfter?: string;
  domain?: string;
}

export interface ProviderStreamCallbacks {
  onDelta: (delta: string, fullText: string) => void;
}

export interface TestConnectionResult {
  latencyMs: number;
  sample: string;
}

export interface TranslationProvider {
  translateStream(
    profile: ProviderProfile,
    params: TranslateParams,
    callbacks: ProviderStreamCallbacks,
    signal: AbortSignal,
  ): Promise<string>;
  testConnection(profile: ProviderProfile, signal: AbortSignal): Promise<TestConnectionResult>;
}

export class ProviderError extends Error {
  readonly code: TranslateErrorCode;

  constructor(code: TranslateErrorCode, message: string) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
  }
}

export function isLocalBaseUrl(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  } catch {
    return false;
  }
}
