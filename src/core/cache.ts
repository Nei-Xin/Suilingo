import type { ComposeTone, LanguageCode, ProviderType } from '@/shared/types';

export class LruCache<V> {
  private readonly maxSize: number;
  private readonly store = new Map<string, V>();

  constructor(maxSize = 500) {
    this.maxSize = Math.max(1, maxSize);
  }

  get size(): number {
    return this.store.size;
  }

  get(key: string): V | undefined {
    const val = this.store.get(key);
    if (val === undefined) return undefined;
    // Refresh recency
    this.store.delete(key);
    this.store.set(key, val);
    return val;
  }

  set(key: string, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, value);
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

export interface CacheKeyParams {
  providerType: ProviderType;
  baseUrl?: string;
  domain?: string;
  model: string;
  mode: 'reading' | 'compose';
  targetLang: LanguageCode;
  tone?: ComposeTone;
  contextBefore?: string;
  contextAfter?: string;
  text: string;
}

function stableHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function buildTranslationCacheKey(params: CacheKeyParams): string {
  return [
    params.providerType,
    stableHash(params.baseUrl ?? ''),
    stableHash(params.domain ?? ''),
    params.model,
    params.mode,
    params.targetLang,
    params.tone ?? '',
    stableHash(params.contextBefore ?? ''),
    stableHash(params.contextAfter ?? ''),
    stableHash(params.text),
    params.text.length,
  ].join('|');
}
