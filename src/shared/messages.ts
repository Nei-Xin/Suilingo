import type {
  ComposeTone,
  DraftRecord,
  LanguageCode,
  ProviderProfile,
  ProviderStatus,
  TranslateErrorCode,
} from './types';

export const TRANSLATE_PORT_NAME = 'suilingo-translate';

export const TRANSLATION_FIRST_RESPONSE_MS = 60_000;
export const TRANSLATION_STREAM_IDLE_MS = 30_000;
export const TRANSLATION_HEARTBEAT_MS = 10_000;

export interface TranslateRequestPayload {
  requestId: string;
  mode: 'reading' | 'compose';
  text: string;
  targetLang: LanguageCode;
  tone?: ComposeTone;
  bypassCache?: boolean;
  contextBefore?: string;
  contextAfter?: string;
  domain?: string;
}

export type PortRequest =
  | { type: 'TRANSLATE_START'; payload: TranslateRequestPayload }
  | { type: 'TRANSLATE_CANCEL'; requestId: string };

export type PortResponse =
  | { type: 'TRANSLATE_PENDING'; requestId: string }
  | { type: 'TRANSLATE_CHUNK'; requestId: string; delta: string; fullText: string }
  | { type: 'TRANSLATE_DONE'; requestId: string; fullText: string; cached: boolean }
  | { type: 'TRANSLATE_ERROR'; requestId: string; code: TranslateErrorCode; message: string };

export type DraftRequest =
  | { type: 'DRAFT_GET'; key: string; ttlHours: number }
  | { type: 'DRAFT_SAVE'; record: Omit<DraftRecord, 'updatedAt'>; ttlHours: number }
  | { type: 'DRAFT_REMOVE'; key: string };

export type RuntimeMessage =
  | DraftRequest
  | { type: 'TEST_PROVIDER'; profile: ProviderProfile }
  | { type: 'OPEN_OPTIONS' }
  | { type: 'GET_PROVIDER_STATUS' }
  | { type: 'CLEAR_CACHE' };

export type TestProviderResponse =
  | { ok: true; latencyMs: number; sample: string }
  | { ok: false; code: TranslateErrorCode; message: string };

export type GetProviderStatusResponse = ProviderStatus;
