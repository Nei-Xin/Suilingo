import { describe, expect, it, vi } from 'vitest';

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: vi.fn().mockResolvedValue({}),
        set: vi.fn().mockResolvedValue(undefined),
      },
    },
  },
}));

import { DraftStore, type DraftStorageBackend } from '@/core/draft-store';
import type { DraftRecord } from '@/shared/types';

class MemoryDraftBackend implements DraftStorageBackend {
  data: Record<string, DraftRecord> = {};
  async getAll(): Promise<Record<string, DraftRecord>> {
    return { ...this.data };
  }
  async setAll(records: Record<string, DraftRecord>): Promise<void> {
    this.data = { ...records };
  }
}

describe('DraftStore', () => {
  it('saves, retrieves, expires, and removes drafts cleanly', async () => {
    const backend = new MemoryDraftBackend();
    const store = new DraftStore(backend);
    const now = 1_700_000_000_000;

    await store.saveDraft(
      {
        key: 'field_1',
        sourceText: '这是一段未发送的草稿',
        translatedText: 'This is an unsent draft.',
        manualTargetText: null,
        url: 'https://mail.google.com/',
      },
      24,
      now,
    );

    const loaded = await store.getDraft('field_1', 24, now + 60_000);
    expect(loaded?.sourceText).toBe('这是一段未发送的草稿');

    // Expired after 25 hours
    const expired = await store.getDraft('field_1', 24, now + 25 * 3600 * 1000);
    expect(expired).toBeNull();
  });

  it('serializes requests from different fields including removal and following reads', async () => {
    const store = new DraftStore(new MemoryDraftBackend());
    const save = (key: string) => store.dispatch({
      type: 'DRAFT_SAVE', ttlHours: 24,
      record: { key, sourceText: key, translatedText: '', manualTargetText: null, url: 'https://example.com' },
    });
    const read = (key: string) => store.dispatch({ type: 'DRAFT_GET', key, ttlHours: 24 });
    await Promise.all([save('a'), save('b')]);
    expect((await read('a'))?.sourceText).toBe('a');
    expect((await read('b'))?.sourceText).toBe('b');
    await Promise.all([store.dispatch({ type: 'DRAFT_REMOVE', key: 'a' }), save('c')]);
    expect(await read('a')).toBeNull();
    expect((await read('c'))?.sourceText).toBe('c');
  });

  it('recovers the latest edit from an older draft as the source for the next translation', async () => {
    const backend = new MemoryDraftBackend();
    backend.data.chat = {
      key: 'chat', sourceText: '上一条消息', translatedText: 'Previous message',
      manualTargetText: '这次输入的新内容', updatedAt: Date.now(), url: 'https://example.com/',
    };
    const store = new DraftStore(backend);
    expect(await store.dispatch({ type: 'DRAFT_GET', key: 'chat', ttlHours: 24 })).toMatchObject({
      sourceText: '这次输入的新内容', translatedText: '', manualTargetText: null,
    });
  });

  it('caps total stored drafts at 50 keeping most recent ones', async () => {
    const backend = new MemoryDraftBackend();
    const store = new DraftStore(backend);
    const base = 1_700_000_000_000;

    for (let i = 0; i < 60; i++) {
      await store.saveDraft(
        {
          key: `k_${i}`,
          sourceText: `草稿 ${i}`,
          translatedText: `Draft ${i}`,
          manualTargetText: null,
          url: 'https://example.com',
          updatedAt: base + i * 1000,
        },
        24,
        base + 100_000,
      );
    }

    const all = await backend.getAll();
    expect(Object.keys(all)).toHaveLength(50);
    expect(all['k_0']).toBeUndefined();
    expect(all['k_59']).toBeDefined();
  });
});
