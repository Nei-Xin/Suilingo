import { describe, expect, it } from 'vitest';
import { buildTranslationCacheKey, LruCache } from '@/core/cache';

describe('LruCache', () => {
  it('evicts the least recently used entry when exceeding capacity', () => {
    const cache = new LruCache<string>(2);
    cache.set('a', '1');
    cache.set('b', '2');
    // Touch 'a' so 'b' becomes oldest
    expect(cache.get('a')).toBe('1');
    cache.set('c', '3');

    expect(cache.get('a')).toBe('1');
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBe('3');
    expect(cache.size).toBe(2);
  });

  it('builds distinct cache keys for differing tones, targets, or contexts', () => {
    const k1 = buildTranslationCacheKey({
      providerType: 'openai-compatible',
      model: 'gpt-4o-mini',
      mode: 'compose',
      targetLang: 'en',
      tone: 'natural',
      text: '你好',
    });
    const k2 = buildTranslationCacheKey({
      providerType: 'openai-compatible',
      model: 'gpt-4o-mini',
      mode: 'compose',
      targetLang: 'en',
      tone: 'professional',
      text: '你好',
    });
    expect(k1).not.toBe(k2);
  });
});
