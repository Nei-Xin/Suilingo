import { browser } from 'wxt/browser';
import type { DraftRequest } from '@/shared/messages';
import { STORAGE_KEYS } from '@/shared/constants';
import type { DraftRecord } from '@/shared/types';

export interface DraftStorageBackend {
  getAll(): Promise<Record<string, DraftRecord>>;
  setAll(records: Record<string, DraftRecord>): Promise<void>;
}

const MAX_STORED_DRAFTS = 50;

export class BrowserDraftStorageBackend implements DraftStorageBackend {
  async getAll(): Promise<Record<string, DraftRecord>> {
    const values = await browser.storage.local.get(STORAGE_KEYS.DRAFTS);
    return (values[STORAGE_KEYS.DRAFTS] ?? {}) as Record<string, DraftRecord>;
  }

  async setAll(records: Record<string, DraftRecord>): Promise<void> {
    await browser.storage.local.set({ [STORAGE_KEYS.DRAFTS]: records });
  }
}

export class DraftStore {
  private readonly backend: DraftStorageBackend;

  constructor(backend: DraftStorageBackend = new BrowserDraftStorageBackend()) {
    this.backend = backend;
  }

  private pending: Promise<unknown> = Promise.resolve();

  // The background owns one store for all tabs; reads can also prune expired records.
  dispatch(request: DraftRequest): Promise<DraftRecord | null> {
    const result = this.pending.then(async () => {
      switch (request.type) {
        case 'DRAFT_GET':
          return this.getDraft(request.key, request.ttlHours);
        case 'DRAFT_SAVE':
          await this.saveDraft(request.record, request.ttlHours);
          return null;
        case 'DRAFT_REMOVE':
          await this.removeDraft(request.key);
          return null;
      }
    });
    this.pending = result.catch(() => {});
    return result;
  }

  private isExpired(record: DraftRecord, ttlHours: number, now: number): boolean {
    if (ttlHours <= 0) return false;
    return now - record.updatedAt > ttlHours * 60 * 60 * 1000;
  }

  private cleanRecords(
    records: Record<string, DraftRecord>,
    ttlHours: number,
    now: number,
  ): Record<string, DraftRecord> {
    const valid = Object.values(records)
      .filter((r) => !this.isExpired(r, ttlHours, now) && (r.sourceText.trim() || r.translatedText.trim()))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_STORED_DRAFTS);

    const out: Record<string, DraftRecord> = {};
    for (const item of valid) {
      out[item.key] = item;
    }
    return out;
  }

  async saveDraft(
    record: Omit<DraftRecord, 'updatedAt'> & { updatedAt?: number },
    ttlHours = 24,
    now = Date.now(),
  ): Promise<void> {
    const current = await this.backend.getAll();
    const updated: DraftRecord = {
      ...record,
      updatedAt: record.updatedAt ?? now,
    };
    const next = this.cleanRecords({ ...current, [record.key]: updated }, ttlHours, now);
    await this.backend.setAll(next);
  }

  async getDraft(key: string, ttlHours = 24, now = Date.now()): Promise<DraftRecord | null> {
    const current = await this.backend.getAll();
    const record = current[key];
    if (!record) return null;
    if (this.isExpired(record, ttlHours, now)) {
      const cleaned = this.cleanRecords(current, ttlHours, now);
      await this.backend.setAll(cleaned);
      return null;
    }
    // Older drafts stored edits beside the previous source/translation pair.
    if (record.manualTargetText && record.manualTargetText !== record.translatedText) {
      return { ...record, sourceText: record.manualTargetText, translatedText: '', manualTargetText: null };
    }
    return record;
  }

  async removeDraft(key: string): Promise<void> {
    const current = await this.backend.getAll();
    if (!(key in current)) return;
    delete current[key];
    await this.backend.setAll(current);
  }

  async pruneExpired(ttlHours = 24, now = Date.now()): Promise<void> {
    const current = await this.backend.getAll();
    const cleaned = this.cleanRecords(current, ttlHours, now);
    await this.backend.setAll(cleaned);
  }

  async clearAll(): Promise<void> {
    await this.backend.setAll({});
  }
}
