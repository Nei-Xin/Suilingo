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

export type ComposeToneMode = 'default' | 'custom';

export type ComposeTone = string;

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
  endpointKeys?: Partial<Record<'provider' | 'readingProviderOverride', Record<string, string>>>;
  readingProviderOverride: ProviderProfile & { enabled: boolean };
}

export interface HotkeyBinding {
  code: string;
  alt: boolean;
  ctrl: boolean;
  shift: boolean;
  meta: boolean;
}

export interface UserSettings {
  enabled: boolean;
  disabledDomains: string[];
  readingTargetLang: LanguageCode;
  composeTargetLang: LanguageCode;
  readingTrigger: ReadingTriggerMode;
  readingShowOriginal: boolean;
  composeEnabled: boolean;
  composeToneMode: ComposeToneMode;
  composeCustomTone: string;
  draftPersistenceEnabled: boolean;
  draftTtlHours: number;
  hotkeys: {
    toggleCompose: HotkeyBinding;
    triggerTranslate: HotkeyBinding;
  };
}

export interface DraftRecord {
  translationConfig?: string;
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
