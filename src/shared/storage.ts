import { browser } from 'wxt/browser';
import { DEFAULT_SECRETS, DEFAULT_SETTINGS, STORAGE_KEYS } from './constants';
import type { SecretsConfig, UserSettings } from './types';

function mergeSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  return {
    enabled: raw.enabled ?? true,
    disabledDomains: Array.isArray(raw.disabledDomains)
      ? raw.disabledDomains.filter((domain) => typeof domain === 'string') : [],
    readingTargetLang: raw.readingTargetLang ?? DEFAULT_SETTINGS.readingTargetLang,
    composeTargetLang: raw.composeTargetLang ?? DEFAULT_SETTINGS.composeTargetLang,
    readingTrigger: raw.readingTrigger ?? DEFAULT_SETTINGS.readingTrigger,
    readingShowOriginal: raw.readingShowOriginal ?? DEFAULT_SETTINGS.readingShowOriginal,
    composeEnabled: raw.composeEnabled ?? DEFAULT_SETTINGS.composeEnabled,
    composeToneMode: raw.composeToneMode === 'custom' ? 'custom' : 'default',
    composeCustomTone:
      typeof raw.composeCustomTone === 'string'
        ? raw.composeCustomTone
        : DEFAULT_SETTINGS.composeCustomTone,
    draftPersistenceEnabled:
      raw.draftPersistenceEnabled ?? DEFAULT_SETTINGS.draftPersistenceEnabled,
    draftTtlHours: raw.draftTtlHours ?? DEFAULT_SETTINGS.draftTtlHours,
    hotkeys: {
      toggleCompose: raw.hotkeys?.toggleCompose ?? DEFAULT_SETTINGS.hotkeys.toggleCompose,
      triggerTranslate:
        raw.hotkeys?.triggerTranslate ?? DEFAULT_SETTINGS.hotkeys.triggerTranslate,
    },
  };
}

export function isTranslationEnabled(settings: UserSettings, hostnames: string[]): boolean {
  return settings.enabled && !settings.disabledDomains.some((domain) => {
    const blocked = domain.toLowerCase().trim();
    return blocked && hostnames.some((host) => host === blocked || host.endsWith(`.${blocked}`));
  });
}

export function getEffectiveComposeTone(settings: UserSettings): string {
  return settings.composeToneMode === 'custom' ? settings.composeCustomTone.trim() : '';
}

function isContextInvalidated(): boolean {
  return Boolean(browser.runtime && !browser.runtime.id);
}

export async function getSettings(): Promise<UserSettings> {
  const result = await browser.storage.local.get(STORAGE_KEYS.SETTINGS);
  return mergeSettings(result[STORAGE_KEYS.SETTINGS] as Partial<UserSettings> | undefined);
}

export async function saveSettings(partial: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getSettings();
  const next = mergeSettings({
    ...current,
    ...partial,
    hotkeys: partial.hotkeys ? { ...current.hotkeys, ...partial.hotkeys } : current.hotkeys,
  });
  if (!isContextInvalidated()) {
    try {
      await browser.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
    } catch {
      // ignore if extension context invalidated
    }
  }
  return next;
}

export function subscribeSettings(
  callback: (settings: UserSettings) => void,
  providerChanged?: (revision: string) => void,
): () => void {
  const listener = (
    changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    if (STORAGE_KEYS.PROVIDER_REVISION in changes) {
      providerChanged?.(String(changes[STORAGE_KEYS.PROVIDER_REVISION]?.newValue ?? ''));
    }
    if (STORAGE_KEYS.SETTINGS in changes) {
      const change = changes[STORAGE_KEYS.SETTINGS];
      if (change) {
        callback(mergeSettings(change.newValue as Partial<UserSettings>));
      }
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => {
    if (browser.runtime?.id) browser.storage.onChanged.removeListener(listener);
  };
}

/**
 * SECURITY BOUNDARY: Secrets MUST ONLY be read/written in background.ts and options/popup UI.
 * Never import or call getSecrets/saveSecrets from content scripts.
 */
export async function getSecrets(): Promise<SecretsConfig> {
  const result = await browser.storage.local.get(STORAGE_KEYS.SECRETS);
  const raw = result[STORAGE_KEYS.SECRETS] as Partial<SecretsConfig> | undefined;
  if (!raw) return structuredClone(DEFAULT_SECRETS);
  return {
    endpointKeys: raw.endpointKeys,
    provider: {
      ...DEFAULT_SECRETS.provider,
      ...(raw.provider ?? {}),
    },
    readingProviderOverride: {
      ...DEFAULT_SECRETS.readingProviderOverride,
      ...(raw.readingProviderOverride ?? {}),
    },
  };
}

export async function saveSecrets(secrets: SecretsConfig): Promise<void> {
  await browser.storage.local.set({
    [STORAGE_KEYS.SECRETS]: secrets,
    [STORAGE_KEYS.PROVIDER_REVISION]: crypto.randomUUID(),
  });
}


export async function getProviderRevision(): Promise<string> {
  const result = await browser.storage.local.get(STORAGE_KEYS.PROVIDER_REVISION);
  return String(result[STORAGE_KEYS.PROVIDER_REVISION] ?? '');
}
