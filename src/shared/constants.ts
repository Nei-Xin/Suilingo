import type {
  ComposeTone,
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

export interface ToneOption {
  value: ComposeTone;
  label: string;
  description: string;
}

export const TONES: ToneOption[] = [
  { value: 'natural', label: '自然地道', description: '贴合母语者日常表达习惯' },
  { value: 'professional', label: '专业正式', description: '适合商务邮件、文档与工作汇报' },
  { value: 'casual', label: '轻松随和', description: '适合团队聊天、社交评论与论坛' },
  { value: 'concise', label: '简洁直接', description: '精简冗余修饰，突出重点信息' },
];

export interface ProviderPreset {
  id: string;
  label: string;
  profile: Omit<ProviderProfile, 'apiKey'>;
  requiresApiKey: boolean;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    profile: {
      type: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    },
    requiresApiKey: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    profile: {
      type: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      model: 'gemini-2.5-flash',
    },
    requiresApiKey: true,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    profile: {
      type: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    },
    requiresApiKey: true,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    profile: {
      type: 'openai-compatible',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
    },
    requiresApiKey: true,
  },
  {
    id: 'ollama',
    label: '本地 Ollama',
    profile: {
      type: 'openai-compatible',
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5:7b',
    },
    requiresApiKey: false,
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容',
    profile: {
      type: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    },
    requiresApiKey: true,
  },
];

export const STORAGE_KEYS = {
  SETTINGS: 'suilingo_settings',
  SECRETS: 'suilingo_secrets',
  DRAFTS: 'suilingo_drafts',
} as const;

export const DEFAULT_SETTINGS: UserSettings = {
  enabled: true,
  readingTargetLang: 'zh-CN',
  composeTargetLang: 'en',
  readingTrigger: 'icon',
  readingShowOriginal: true,
  composeEnabled: true,
  composeAutoFill: false,
  composeDebounceMs: 500,
  composeAutoFillDelayMs: 1000,
  composeTone: 'natural',
  draftPersistenceEnabled: true,
  draftTtlHours: 24,
  disabledDomains: [],
  siteOverrides: {},
  hotkeys: {
    toggleCompose: { code: 'Enter', alt: true, ctrl: false, shift: false, meta: false },
    triggerTranslate: { code: 'KeyT', alt: true, ctrl: false, shift: false, meta: false },
    toggleAutoFill: { code: 'KeyA', alt: true, ctrl: false, shift: true, meta: false },
  },
};

export const DEFAULT_SECRETS: SecretsConfig = {
  provider: {
    type: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  readingProviderOverride: {
    enabled: false,
    type: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
};

export function getLanguageLabel(code: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === code)?.label ?? code;
}

export function getLanguageNativeLabel(code: LanguageCode): string {
  return LANGUAGES.find((l) => l.code === code)?.nativeLabel ?? code;
}
