import type {
  LanguageCode,
  ProviderProfile,
  SecretsConfig,
  UserSettings,
} from './types';

export interface LanguageOption {
  code: LanguageCode;
  label: string;
  nativeLabel: string;
}

export const LANGUAGES: LanguageOption[] = [
  { code: 'zh-CN', label: '简体中文', nativeLabel: '简体中文' },
  { code: 'zh-TW', label: '繁體中文', nativeLabel: '繁體中文' },
  { code: 'en', label: '英语', nativeLabel: 'English' },
  { code: 'ja', label: '日语', nativeLabel: '日本語' },
  { code: 'ko', label: '韩语', nativeLabel: '한국어' },
  { code: 'fr', label: '法语', nativeLabel: 'Français' },
  { code: 'de', label: '德语', nativeLabel: 'Deutsch' },
  { code: 'es', label: '西班牙语', nativeLabel: 'Español' },
  { code: 'pt', label: '葡萄牙语', nativeLabel: 'Português' },
  { code: 'ru', label: '俄语', nativeLabel: 'Русский' },
  { code: 'ar', label: '阿拉伯语', nativeLabel: 'العربية' },
];

export interface ProviderPreset {
  id: string;
  label: string;
  profile: Omit<ProviderProfile, 'apiKey'>;
  requiresApiKey: boolean;
}

function preset(id: string, label: string, baseUrl: string, model: string,
  type: ProviderProfile['type'] = 'openai-compatible'): ProviderPreset {
  return { id, label, profile: { type, baseUrl, model }, requiresApiKey: id !== 'ollama' };
}

const openAI = preset('openai', 'OpenAI', 'https://api.openai.com/v1', 'gpt-4o-mini');
export const PROVIDER_PRESETS: ProviderPreset[] = [
  openAI,
  preset('gemini', 'Google Gemini', 'https://generativelanguage.googleapis.com/v1beta', 'gemini-2.5-flash', 'gemini'),
  preset('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat'),
  preset('openrouter', 'OpenRouter', 'https://openrouter.ai/api/v1', 'openai/gpt-4o-mini'),
  preset('ollama', '本地 Ollama', 'http://localhost:11434/v1', 'qwen2.5:7b'),
  { ...openAI, id: 'custom', label: '自定义 OpenAI 兼容', profile: { ...openAI.profile } },
];

export const STORAGE_KEYS = {
  SETTINGS: 'suilingo_settings',
  SECRETS: 'suilingo_secrets',
  DRAFTS: 'suilingo_drafts',
  PROVIDER_REVISION: 'suilingo_provider_revision',
} as const;

export const DEFAULT_SETTINGS: UserSettings = {
  enabled: true,
  disabledDomains: [],
  readingTargetLang: 'zh-CN',
  composeTargetLang: 'en',
  readingTrigger: 'icon',
  readingShowOriginal: true,
  composeEnabled: true,
  composeToneMode: 'default',
  composeCustomTone: '',
  draftPersistenceEnabled: true,
  draftTtlHours: 24,
  hotkeys: {
    toggleCompose: { code: 'Enter', alt: true, ctrl: false, shift: false, meta: false },
    triggerTranslate: { code: 'KeyT', alt: true, ctrl: false, shift: false, meta: false },
  },
};

export const DEFAULT_SECRETS: SecretsConfig = {
  provider: { ...openAI.profile, apiKey: '' },
  readingProviderOverride: { ...openAI.profile, apiKey: '', enabled: false },
};

export function getLanguageLabel(code: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

export function getLanguageNativeLabel(code: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === code)?.nativeLabel ?? code;
}
