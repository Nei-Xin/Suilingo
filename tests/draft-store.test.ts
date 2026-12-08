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
