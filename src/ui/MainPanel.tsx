import React, { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { ArrowLeftRight, Check, RotateCcw } from 'lucide-react';
import { bindingFromKeyboardEvent, formatHotkey } from '@/core/hotkey';
import { DEFAULT_SETTINGS, LANGUAGES } from '@/shared/constants';
import type { GetProviderStatusResponse } from '@/shared/messages';
import { getSettings, saveSettings } from '@/shared/storage';
import type {
  ComposeToneMode,
  HotkeyBinding,
  LanguageCode,
  ReadingTriggerMode,
  UserSettings,
} from '@/shared/types';
import { ModelSettingsForm } from './ModelSettingsForm';

type PanelTab = 'general' | 'model';
type HotkeySlot = keyof UserSettings['hotkeys'];

interface MainPanelProps {
  standalone?: boolean;
}

const TRIGGER_OPTIONS: Array<{ value: ReadingTriggerMode; label: string }> = [
  { value: 'icon', label: '小图标' },
  { value: 'instant', label: '直接弹' },
  { value: 'hotkey', label: '快捷键' },
];

export const MainPanel: React.FC<MainPanelProps> = ({ standalone = false }) => {
  const [tab, setTab] = useState<PanelTab>('general');
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [customToneDraft, setCustomToneDraft] = useState('');
  const [toneSaved, setToneSaved] = useState(false);
  const [providerStatus, setProviderStatus] = useState<GetProviderStatusResponse | null>(null);
  const [recordingSlot, setRecordingSlot] = useState<HotkeySlot | null>(null);
  const autoRoutedRef = useRef(false);
  const toneTimerRef = useRef<number | null>(null);

  const refreshProviderStatus = (autoFocusUnconfigured = false) => {
    void browser.runtime
      .sendMessage({ type: 'GET_PROVIDER_STATUS' })
      .then((res) => {
        const status = res as GetProviderStatusResponse;
        setProviderStatus(status);
        if (autoFocusUnconfigured && !autoRoutedRef.current && status && !status.configured) {
          autoRoutedRef.current = true;
          setTab('model');
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    void getSettings().then((loaded) => {
      setSettings(loaded);
      setCustomToneDraft(loaded.composeCustomTone);
    });
    refreshProviderStatus(true);
    return () => {
      if (toneTimerRef.current !== null) window.clearTimeout(toneTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!recordingSlot) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRecordingSlot(null);
        return;
      }
      const binding = bindingFromKeyboardEvent(e);
      if (!binding) return;
      const nextHotkeys = { ...settings.hotkeys, [recordingSlot]: binding };
      setRecordingSlot(null);
      void persistSettings({ hotkeys: nextHotkeys });
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [recordingSlot, settings.hotkeys]);

  const persistSettings = async (patch: Partial<UserSettings>) => {
    const next = await saveSettings(patch);
    setSettings(next);
  };

  const handleSwapLanguages = () => {
    void persistSettings({
      readingTargetLang: settings.composeTargetLang,
      composeTargetLang: settings.readingTargetLang,
    });
  };

  const handleToneModeChange = (mode: ComposeToneMode) => {
    void persistSettings({ composeToneMode: mode });
  };

  const flashToneSaved = () => {
    setToneSaved(true);
    window.setTimeout(() => setToneSaved(false), 1200);
  };

  const saveCustomToneValue = (value: string) => {
    if (toneTimerRef.current !== null) {
      window.clearTimeout(toneTimerRef.current);
      toneTimerRef.current = null;
    }
    const trimmed = value.trim();
    if (trimmed === settings.composeCustomTone && settings.composeToneMode === 'custom') return;
    void persistSettings({
      composeToneMode: 'custom',
      composeCustomTone: trimmed,
    }).then(flashToneSaved);
  };

  const handleCustomToneInput = (value: string) => {
    setCustomToneDraft(value);
    if (toneTimerRef.current !== null) window.clearTimeout(toneTimerRef.current);
    toneTimerRef.current = window.setTimeout(() => {
      toneTimerRef.current = null;
      saveCustomToneValue(value);
    }, 500);
  };

  const hotkeysDifferFromDefault =
    JSON.stringify(settings.hotkeys) !== JSON.stringify(DEFAULT_SETTINGS.hotkeys);

  const renderHotkeyRow = (slot: HotkeySlot, label: string, binding: HotkeyBinding) => {
    const isRecording = recordingSlot === slot;
    return (
      <div className="flex items-center justify-between px-3 py-2.5">
        <span className="text-xs font-medium text-slate-700">{label}</span>
        <button
          type="button"
          onClick={() => setRecordingSlot(isRecording ? null : slot)}
          className={`px-2 py-0.5 rounded-md border font-mono text-[11px] transition cursor-pointer ${
            isRecording
              ? 'border-indigo-500 bg-indigo-50 text-indigo-600 animate-pulse'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50'
          }`}
          title="点击后按下新快捷键组合（Esc 取消）"
        >
          {isRecording ? '请按键 (Esc取消)' : formatHotkey(binding)}
        </button>
      </div>
    );
  };

  return (
    <div
      className={`${
        standalone ? 'w-full max-w-[380px] mx-auto rounded-2xl shadow-sm border border-slate-200/80' : 'w-[344px]'
      } bg-[#f6f7f9] text-slate-900 p-3.5 space-y-2.5`}
    >
      {/* Top bar: Brand + 常用 | 模型 switcher */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-[26px] h-[26px] rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shadow-xs">
            译
          </div>
          <span className="text-[13px] font-bold tracking-tight text-slate-900">SuiLingo</span>
        </div>

        <div className="grid grid-cols-2 p-0.5 rounded-xl bg-slate-200/75 w-[132px]">
          <button
            type="button"
            onClick={() => setTab('general')}
            className={`py-1 rounded-[9px] text-[11.5px] transition cursor-pointer ${
              tab === 'general'
                ? 'bg-white text-slate-900 font-semibold shadow-xs'
                : 'text-slate-500 hover:text-slate-800 font-medium'
            }`}
          >
            常用
          </button>
          <button
            type="button"
            onClick={() => setTab('model')}
            className={`relative py-1 rounded-[9px] text-[11.5px] transition cursor-pointer ${
              tab === 'model'
                ? 'bg-white text-slate-900 font-semibold shadow-xs'
                : 'text-slate-500 hover:text-slate-800 font-medium'
            }`}
          >
            <span>模型</span>
            {providerStatus && !providerStatus.configured && (
              <span className="absolute top-1.5 right-2.5 w-1.5 h-1.5 rounded-full bg-amber-500" />
            )}
          </button>
        </div>
      </div>

      {tab === 'model' ? (
        <ModelSettingsForm
          onSaved={() => {
            refreshProviderStatus(false);
            window.setTimeout(() => setTab('general'), 350);
          }}
        />
      ) : (
        <div className="space-y-2.5">
          <div className="rounded-2xl bg-white border border-slate-200/80 p-3 space-y-2 text-xs">
            <label className="flex items-center justify-between">
              启用翻译
              <input type="checkbox" checked={settings.enabled}
                onChange={(e) => void persistSettings({ enabled: e.target.checked })} />
            </label>
            {settings.disabledDomains.map((domain) => (
              <div key={domain} className="flex items-center justify-between">
                <span>{domain} 已停用</span>
                <button type="button" onClick={() => void persistSettings({
                  disabledDomains: settings.disabledDomains.filter((item) => item !== domain),
                })}>恢复</button>
              </div>
            ))}
          </div>
          {/* Card 1: Reading & Compose Languages + Tone */}
          <div className="rounded-2xl bg-white border border-slate-200/80 divide-y divide-slate-100">
            <div className="p-3 flex items-end gap-2">
              <div className="flex-1 min-w-0">
                <label className="block text-[10.5px] font-medium text-slate-400 mb-1">
                  阅读译为
                </label>
                <select
                  value={settings.readingTargetLang}
                  onChange={(e) =>
                    void persistSettings({ readingTargetLang: e.target.value as LanguageCode })
                  }
                  className="w-full text-xs font-medium px-2 py-1.5 rounded-lg border border-slate-200/90 bg-slate-50/70 text-slate-800 outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleSwapLanguages}
                title="互换读写目标语言"
                className="w-7 h-7 mb-0.5 rounded-full border border-slate-200/90 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-300 text-slate-500 hover:text-indigo-600 flex items-center justify-center shrink-0 transition cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>

              <div className="flex-1 min-w-0">
                <label className="block text-[10.5px] font-medium text-slate-400 mb-1">
                  输出译为
                </label>
                <select
                  value={settings.composeTargetLang}
                  onChange={(e) =>
                    void persistSettings({ composeTargetLang: e.target.value as LanguageCode })
                  }
                  className="w-full text-xs font-medium px-2 py-1.5 rounded-lg border border-slate-200/90 bg-slate-50/70 text-slate-800 outline-none focus:border-indigo-500 cursor-pointer"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700">表达语气</span>
                <div className="grid grid-cols-2 p-0.5 rounded-lg bg-slate-100 w-[124px]">
                  <button
                    type="button"
                    onClick={() => handleToneModeChange('default')}
                    className={`py-1 rounded-md text-[11px] transition cursor-pointer ${
                      settings.composeToneMode === 'default'
                        ? 'bg-white text-indigo-600 font-semibold shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    默认
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToneModeChange('custom')}
                    className={`py-1 rounded-md text-[11px] transition cursor-pointer ${
                      settings.composeToneMode === 'custom'
                        ? 'bg-white text-indigo-600 font-semibold shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    自定义
                  </button>
                </div>
              </div>

              {settings.composeToneMode === 'custom' && (
                <div className="relative flex items-center">
                  <input
                    type="text"
                    value={customToneDraft}
                    onChange={(e) => handleCustomToneInput(e.target.value)}
                    onBlur={() => saveCustomToneValue(customToneDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        saveCustomToneValue(customToneDraft);
                      }
                    }}
                    placeholder="输入语气，如：正式商务、简洁直接…"
                    className="w-full px-2.5 py-1.5 pr-6 rounded-lg border border-slate-200 bg-slate-50/70 text-xs text-slate-800 outline-none focus:border-indigo-500"
                  />
                  {toneSaved && (
                    <Check className="w-3.5 h-3.5 text-emerald-600 absolute right-2 pointer-events-none" />
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Reading Interactions */}
          <div className="rounded-2xl bg-white border border-slate-200/80 divide-y divide-slate-100">
            <div className="px-3 py-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">划词触发</span>
              <div className="grid grid-cols-3 p-0.5 rounded-lg bg-slate-100 w-[186px]">
                {TRIGGER_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => void persistSettings({ readingTrigger: opt.value })}
                    className={`py-1 rounded-md text-[11px] transition cursor-pointer ${
                      settings.readingTrigger === opt.value
                        ? 'bg-white text-indigo-600 font-semibold shadow-xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-3 py-2.5 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">划词显示原文对照</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings.readingShowOriginal}
                onClick={() =>
                  void persistSettings({ readingShowOriginal: !settings.readingShowOriginal })
                }
                className={`w-9 h-5 rounded-full transition relative cursor-pointer ${
                  settings.readingShowOriginal ? 'bg-indigo-600' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-xs transition ${
                    settings.readingShowOriginal ? 'left-4.5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Card 3: Inline Click-to-Record Hotkeys */}
          <div className="rounded-2xl bg-white border border-slate-200/80 divide-y divide-slate-100">
            {renderHotkeyRow(
              'toggleCompose',
              '输入框翻译 / 还原原文',
              settings.hotkeys.toggleCompose,
            )}
            <div className="flex items-center justify-between px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-slate-700">划词 / 立即翻译</span>
                {hotkeysDifferFromDefault && (
                  <button
                    type="button"
                    onClick={() => void persistSettings({ hotkeys: DEFAULT_SETTINGS.hotkeys })}
                    className="p-0.5 rounded text-slate-400 hover:text-indigo-600 cursor-pointer"
                    title="恢复默认快捷键"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  setRecordingSlot(recordingSlot === 'triggerTranslate' ? null : 'triggerTranslate')
                }
                className={`px-2 py-0.5 rounded-md border font-mono text-[11px] transition cursor-pointer ${
                  recordingSlot === 'triggerTranslate'
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-600 animate-pulse'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50'
                }`}
                title="点击后按下新快捷键组合（Esc 取消）"
              >
                {recordingSlot === 'triggerTranslate'
                  ? '请按键 (Esc取消)'
                  : formatHotkey(settings.hotkeys.triggerTranslate)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
