import { browser } from 'wxt/browser';
import { DEFAULT_SECRETS, DEFAULT_SETTINGS, STORAGE_KEYS } from './constants';
import type { SecretsConfig, SiteOverride, UserSettings } from './types';

function mergeSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    disabledDomains: Array.isArray(raw.disabledDomains)
      ? raw.disabledDomains
      : DEFAULT_SETTINGS.disabledDomains,
    siteOverrides: raw.siteOverrides ?? DEFAULT_SETTINGS.siteOverrides,
    hotkeys: {
      toggleCompose: raw.hotkeys?.toggleCompose ?? DEFAULT_SETTINGS.hotkeys.toggleCompose,
      triggerTranslate:
        raw.hotkeys?.triggerTranslate ?? DEFAULT_SETTINGS.hotkeys.triggerTranslate,
      toggleAutoFill: raw.hotkeys?.toggleAutoFill ?? DEFAULT_SETTINGS.hotkeys.toggleAutoFill,
    },
  };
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
    siteOverrides: partial.siteOverrides ?? current.siteOverrides,
  });
  await browser.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

export function subscribeSettings(callback: (settings: UserSettings) => void): () => void {
  const listener = (
    changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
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

export interface EffectiveSiteConfig {
  domainDisabled: boolean;
  readingTargetLang: UserSettings['readingTargetLang'];
  composeTargetLang: UserSettings['composeTargetLang'];
  composeTone: UserSettings['composeTone'];
  composeAutoFill: boolean;
}

export function getEffectiveSiteConfig(
  settings: UserSettings,
  hostname: string,
): EffectiveSiteConfig {
  const normalizedHost = hostname.toLowerCase();
  const domainDisabled = settings.disabledDomains.some(
    (d) => normalizedHost === d.toLowerCase() || normalizedHost.endsWith(`.${d.toLowerCase()}`),
  );
  const override: SiteOverride = settings.siteOverrides[normalizedHost] ?? {};
  return {
    domainDisabled,
    readingTargetLang: override.readingTargetLang ?? settings.readingTargetLang,
    composeTargetLang: override.composeTargetLang ?? settings.composeTargetLang,
    composeTone: override.composeTone ?? settings.composeTone,
    composeAutoFill: override.composeAutoFill ?? settings.composeAutoFill,
  };
}

export async function updateSiteOverride(
  hostname: string,
  patch: Partial<SiteOverride>,
): Promise<UserSettings> {
  const settings = await getSettings();
  const key = hostname.toLowerCase();
  const nextOverride = {
    ...(settings.siteOverrides[key] ?? {}),
    ...patch,
  };
  return saveSettings({
    siteOverrides: {
      ...settings.siteOverrides,
      [key]: nextOverride,
    },
  });
}

/**
 * SECURITY BOUNDARY: Secrets MUST ONLY be read/written in background.ts and options UI.
 * Never import or call getSecrets/saveSecrets from content scripts.
 */
export async function getSecrets(): Promise<SecretsConfig> {
  const result = await browser.storage.local.get(STORAGE_KEYS.SECRETS);
  const raw = result[STORAGE_KEYS.SECRETS] as Partial<SecretsConfig> | undefined;
  if (!raw) return structuredClone(DEFAULT_SECRETS);
  return {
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
  await browser.storage.local.set({ [STORAGE_KEYS.SECRETS]: secrets });
}
