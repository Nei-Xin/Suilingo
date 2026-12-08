export type LanguageCode =
  | 'zh-CN'
  | 'zh-TW'
  | 'en'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'es'
  | 'pt'
  | 'ru'
  | 'ar';

export type ComposeTone = 'natural' | 'professional' | 'casual' | 'concise';

export type ReadingTriggerMode = 'icon' | 'instant' | 'hotkey';

export type ProviderType = 'openai-compatible' | 'gemini';

export interface ProviderProfile {
  type: ProviderType;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface SecretsConfig {
  provider: ProviderProfile;
  readingProviderOverride: ProviderProfile & { enabled: boolean };
}

export interface HotkeyBinding {
  code: string;
  alt: boolean;
  ctrl: boolean;
  shift: boolean;
  meta: boolean;
}

export interface SiteOverride {
  readingTargetLang?: LanguageCode;
  composeTargetLang?: LanguageCode;
  composeTone?: ComposeTone;
  composeAutoFill?: boolean;
}

export interface UserSettings {
  enabled: boolean;
  readingTargetLang: LanguageCode;
  composeTargetLang: LanguageCode;
  readingTrigger: ReadingTriggerMode;
  readingShowOriginal: boolean;
  composeEnabled: boolean;
  composeAutoFill: boolean;
  composeDebounceMs: number;
  composeAutoFillDelayMs: number;
  composeTone: ComposeTone;
  draftPersistenceEnabled: boolean;
  draftTtlHours: number;
  disabledDomains: string[];
  siteOverrides: Record<string, SiteOverride>;
  hotkeys: {
    toggleCompose: HotkeyBinding;
    triggerTranslate: HotkeyBinding;
    toggleAutoFill: HotkeyBinding;
  };
}

export interface DraftRecord {
  key: string;
  sourceText: string;
  translatedText: string;
  manualTargetText: string | null;
  updatedAt: number;
  url: string;
}

export type TranslateErrorCode =
  | 'NO_API_KEY'
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'PROVIDER_ERROR';

export interface ProviderStatus {
  configured: boolean;
  providerType: ProviderType;
  model: string;
}
