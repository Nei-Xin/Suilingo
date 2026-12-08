import React, { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ChevronRight,
  Globe,
  Settings,
  Sparkles,
} from 'lucide-react';
import { formatHotkey } from '@/core/hotkey';
import { DEFAULT_SETTINGS, LANGUAGES, TONES } from '@/shared/constants';
import type { GetProviderStatusResponse } from '@/shared/messages';
import {
  getEffectiveSiteConfig,
  getSettings,
  saveSettings,
  updateSiteOverride,
} from '@/shared/storage';
import type { ComposeTone, LanguageCode, UserSettings } from '@/shared/types';
import { InlineSettings, type SettingsTab } from '@/ui/InlineSettings';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [hostname, setHostname] = useState<string>('');
  const [providerStatus, setProviderStatus] = useState<GetProviderStatusResponse | null>(null);
  const [view, setView] = useState<'home' | 'settings'>('home');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('api');

  const refreshProviderStatus = () => {
    void browser.runtime
      .sendMessage({ type: 'GET_PROVIDER_STATUS' })
      .then((res) => {
        setProviderStatus(res as GetProviderStatusResponse);
      })
      .catch(() => {});
  };

  useEffect(() => {
    void getSettings().then(setSettings);
    refreshProviderStatus();

    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then((tabs) => {
        const url = tabs[0]?.url;
        if (url && /^https?:\/\//i.test(url)) {
          setHostname(new URL(url).hostname.toLowerCase());
        }
      })
      .catch(() => {});
  }, []);

  const openInlineSettings = (tab: SettingsTab = 'api') => {
    setSettingsTab(tab);
    setView('settings');
  };

  const effective = hostname
    ? getEffectiveSiteConfig(settings, hostname)
    : {
        domainDisabled: false,
        readingTargetLang: settings.readingTargetLang,
        composeTargetLang: settings.composeTargetLang,
        composeTone: settings.composeTone,
        composeAutoFill: settings.composeAutoFill,
      };

  const toggleGlobalEnabled = async () => {
    const next = await saveSettings({ enabled: !settings.enabled });
    setSettings(next);
  };

  const toggleCurrentSiteEnabled = async () => {
    if (!hostname) return;
    const isDisabled = effective.domainDisabled;
    const nextList = isDisabled
      ? settings.disabledDomains.filter((d) => d.toLowerCase() !== hostname)
      : [...settings.disabledDomains, hostname];
    const next = await saveSettings({ disabledDomains: nextList });
    setSettings(next);
  };

  const handleReadingLang = async (lang: LanguageCode) => {
    const next = hostname
      ? await updateSiteOverride(hostname, { readingTargetLang: lang })
      : await saveSettings({ readingTargetLang: lang });
    setSettings(next);
  };

  const handleComposeLang = async (lang: LanguageCode) => {
    const next = hostname
      ? await updateSiteOverride(hostname, { composeTargetLang: lang })
      : await saveSettings({ composeTargetLang: lang });
    setSettings(next);
  };

  const handleToneChange = async (tone: ComposeTone) => {
    const next = hostname
      ? await updateSiteOverride(hostname, { composeTone: tone })
      : await saveSettings({ composeTone: tone });
    setSettings(next);
  };

  const handleAutoFillToggle = async () => {
    const nextVal = !effective.composeAutoFill;
    const next = hostname
      ? await updateSiteOverride(hostname, { composeAutoFill: nextVal })
      : await saveSettings({ composeAutoFill: nextVal });
    setSettings(next);
  };

  return (
    <div className="w-[348px] bg-slate-50 text-slate-900 p-3.5 space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        {view === 'settings' ? (
          <button
            type="button"
            onClick={() => setView('home')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-indigo-600 transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>返回概览</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
              译
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-bold tracking-tight text-slate-900">SuiLingo</h1>
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    settings.enabled ? 'bg-emerald-500' : 'bg-slate-300'
                  }`}
                />
              </div>
              {providerStatus?.configured ? (
                <p className="text-[10px] text-slate-400 truncate max-w-[150px]">
                  {providerStatus.model}
                </p>
              ) : null}
            </div>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleGlobalEnabled}
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
              settings.enabled
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80 hover:bg-emerald-100'
                : 'bg-slate-200/80 text-slate-600 hover:bg-slate-300/80'
            }`}
          >
            {settings.enabled ? '运行中' : '已暂停'}
          </button>
          <button
            type="button"
            onClick={() =>
              view === 'settings' ? setView('home') : openInlineSettings('api')
            }
            className={`p-1.5 rounded-xl border transition cursor-pointer ${
              view === 'settings'
                ? 'bg-indigo-50 border-indigo-200 text-indigo-600'
                : 'bg-white border-slate-200/90 text-slate-600 hover:text-indigo-600 hover:border-indigo-300'
            }`}
            title="设置"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {view === 'settings' ? (
        <InlineSettings
          initialTab={settingsTab}
          onSettingsChange={setSettings}
          onSecretsSaved={refreshProviderStatus}
        />
      ) : (
        <>
          {/* Unconfigured API reminder (inline into settings/api) */}
          {providerStatus && !providerStatus.configured && (
            <button
              type="button"
              onClick={() => openInlineSettings('api')}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-800 text-xs hover:bg-amber-100/70 transition cursor-pointer"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>请先填写 API Key 开始翻译</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-amber-600" />
            </button>
          )}

          {/* Current site pill */}
          {hostname && (
            <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white border border-slate-200/80">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="text-xs font-medium text-slate-700 truncate">{hostname}</span>
              </div>
              <button
                type="button"
                onClick={toggleCurrentSiteEnabled}
                className={`text-[11px] px-2 py-0.5 rounded-full font-medium transition cursor-pointer ${
                  effective.domainDisabled
                    ? 'bg-rose-50 text-rose-600 border border-rose-200/80'
                    : 'bg-indigo-50 text-indigo-600 border border-indigo-200/80'
                }`}
              >
                {effective.domainDisabled ? '本站已静音' : '本站生效中'}
              </button>
            </div>
          )}

          {/* Paired Reading / Compose Languages + Tone */}
          <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  阅读译为
                </label>
                <select
                  value={effective.readingTargetLang}
                  onChange={(e) => void handleReadingLang(e.target.value as LanguageCode)}
                  className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-800 font-medium outline-none focus:border-indigo-500"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  输出译为
                </label>
                <select
                  value={effective.composeTargetLang}
                  onChange={(e) => void handleComposeLang(e.target.value as LanguageCode)}
                  className="w-full text-xs px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 text-slate-800 font-medium outline-none focus:border-indigo-500"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-slate-400 mb-1.5">表达语气</div>
              <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-slate-100">
                {TONES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => void handleToneChange(t.value)}
                    className={`py-1 rounded-md text-[11px] transition cursor-pointer ${
                      effective.composeTone === t.value
                        ? 'bg-white text-indigo-600 font-semibold shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label.slice(0, 2)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Hotkey & Auto-fill card */}
          <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
                <ArrowLeftRight className="w-3.5 h-3.5 text-indigo-500" />
                <span>输入框翻译 / 还原原文</span>
              </span>
              <button
                type="button"
                onClick={() => openInlineSettings('hotkeys')}
                className="px-2 py-0.5 rounded-md bg-slate-100 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 font-mono text-[11px] text-slate-700 transition cursor-pointer"
                title="点击修改快捷键"
              >
                {formatHotkey(settings.hotkeys.toggleCompose)}
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1 text-xs font-medium text-slate-700">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                  <span>停顿自动填入</span>
                </div>
                <p className="text-[10.5px] text-slate-400 mt-0.5">
                  关闭时仅按快捷键原地翻译，不弹候选框
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoFillToggle}
                className={`w-9 h-5 rounded-full transition relative shrink-0 cursor-pointer ${
                  effective.composeAutoFill ? 'bg-indigo-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition ${
                    effective.composeAutoFill ? 'left-4.5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
