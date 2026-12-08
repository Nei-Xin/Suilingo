import { browser } from 'wxt/browser';
import { STORAGE_KEYS } from '@/shared/constants';
import type { DraftRecord } from '@/shared/types';

export interface DraftStorageBackend {
  getAll(): Promise<Record<string, DraftRecord>>;
  setAll(records: Record<string, DraftRecord>): Promise<void>;
}

const MAX_STORED_DRAFTS = 50;

export class BrowserDraftStorageBackend implements DraftStorageBackend {
  async getAll(): Promise<Record<string, DraftRecord>> {
    const res = await browser.storage.local.get(STORAGE_KEYS.DRAFTS);
    const raw = res[STORAGE_KEYS.DRAFTS];
    if (!raw || typeof raw !== 'object') return {};
    return raw as Record<string, DraftRecord>;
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
