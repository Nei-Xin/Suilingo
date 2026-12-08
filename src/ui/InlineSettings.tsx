import React, { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Keyboard,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Shield,
  Sliders,
  Trash2,
  Zap,
} from 'lucide-react';
import { DraftStore } from '@/core/draft-store';
import { bindingFromKeyboardEvent, formatHotkey } from '@/core/hotkey';
import {
  DEFAULT_SECRETS,
  DEFAULT_SETTINGS,
  LANGUAGES,
  PROVIDER_PRESETS,
  TONES,
} from '@/shared/constants';
import type { TestProviderResponse } from '@/shared/messages';
import {
  getSecrets,
  getSettings,
  saveSecrets,
  saveSettings,
} from '@/shared/storage';
import type {
  ComposeTone,
  HotkeyBinding,
  LanguageCode,
  ProviderType,
  ReadingTriggerMode,
  SecretsConfig,
  UserSettings,
} from '@/shared/types';

export type SettingsTab = 'api' | 'prefs' | 'hotkeys' | 'privacy';
type HotkeySlot = keyof UserSettings['hotkeys'];

interface InlineSettingsProps {
  initialTab?: SettingsTab;
  standalone?: boolean;
  onSettingsChange?: (next: UserSettings) => void;
  onSecretsSaved?: () => void;
}

export const InlineSettings: React.FC<InlineSettingsProps> = ({
  initialTab = 'api',
  standalone = false,
  onSettingsChange,
  onSecretsSaved,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [secrets, setSecrets] = useState<SecretsConfig>(DEFAULT_SECRETS);
  const [showKey, setShowKey] = useState(false);
  const [showOverrideKey, setShowOverrideKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestProviderResponse | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recordingSlot, setRecordingSlot] = useState<HotkeySlot | null>(null);
  const [newDomain, setNewDomain] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    void getSettings().then(setSettings);
    void getSecrets().then(setSecrets);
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

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2200);
  };

  const persistSettings = async (patch: Partial<UserSettings>) => {
    const next = await saveSettings(patch);
    setSettings(next);
    onSettingsChange?.(next);
    showNotice('已保存');
  };

  const handleSaveSecrets = async () => {
    await saveSecrets(secrets);
    await browser.runtime.sendMessage({ type: 'CLEAR_CACHE' }).catch(() => {});
    onSecretsSaved?.();
    showNotice('API 配置已保存');
  };

  const handleTestProvider = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      await saveSecrets(secrets);
      onSecretsSaved?.();
      const res = (await browser.runtime.sendMessage({
        type: 'TEST_PROVIDER',
        profile: secrets.provider,
      })) as TestProviderResponse;
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        code: 'PROVIDER_ERROR',
        message: (err as Error)?.message ?? '测试失败',
      });
    } finally {
      setTesting(false);
    }
  };

  const applyPreset = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSecrets((prev) => ({
      ...prev,
      provider: {
        ...prev.provider,
        type: preset.profile.type,
        baseUrl: preset.profile.baseUrl,
        model: preset.profile.model,
      },
    }));
    setTestResult(null);
  };

  const handleAddDomain = () => {
    const clean = newDomain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    if (!clean || settings.disabledDomains.includes(clean)) return;
    setNewDomain('');
    void persistSettings({ disabledDomains: [...settings.disabledDomains, clean] });
  };

  const handleClearDrafts = async () => {
    await new DraftStore().clearAll();
    showNotice('草稿已清空');
  };

  const handleClearCache = async () => {
    await browser.runtime.sendMessage({ type: 'CLEAR_CACHE' }).catch(() => {});
    showNotice('缓存已清空');
  };

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'api', label: 'API', icon: <KeyRound className="w-3 h-3" /> },
    { id: 'prefs', label: '偏好', icon: <Sliders className="w-3 h-3" /> },
    { id: 'hotkeys', label: '快捷键', icon: <Keyboard className="w-3 h-3" /> },
    { id: 'privacy', label: '隐私', icon: <Shield className="w-3 h-3" /> },
  ];

  const renderHotkeyRow = (
    slot: HotkeySlot,
    title: string,
    desc: string,
    binding: HotkeyBinding,
  ) => {
    const isRecording = recordingSlot === slot;
    return (
      <div className="flex items-center justify-between gap-2 py-2.5 border-b border-slate-100 last:border-b-0">
        <div className="min-w-0">
          <div className="text-xs font-medium text-slate-800">{title}</div>
          <div className="text-[11px] text-slate-400 truncate">{desc}</div>
        </div>
        <button
          type="button"
          onClick={() => setRecordingSlot(isRecording ? null : slot)}
          className={`shrink-0 px-2.5 py-1 rounded-lg border text-[11px] font-mono transition cursor-pointer ${
            isRecording
              ? 'border-indigo-500 bg-indigo-50 text-indigo-700 animate-pulse'
              : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-indigo-300'
          }`}
        >
          {isRecording ? '请按键 (Esc取消)' : formatHotkey(binding)}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Segmented tab bar */}
      <div className="flex items-center justify-between gap-2">
        <div className="grid grid-cols-4 flex-1 p-0.5 rounded-xl bg-slate-200/70">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`flex items-center justify-center gap-1 py-1.5 rounded-[10px] text-[11px] font-medium transition cursor-pointer ${
                tab === item.id
                  ? 'bg-white text-indigo-600 shadow-xs font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
        {notice && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 shrink-0">
            <CheckCircle2 className="w-3 h-3" />
            {notice}
          </span>
        )}
      </div>

      {/* Tab content */}
      <div className={standalone ? 'space-y-3' : 'max-h-[430px] overflow-y-auto pr-0.5 space-y-3'}>
        {tab === 'api' && (
          <div className="space-y-2.5">
            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {PROVIDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset.id)}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                      secrets.provider.baseUrl === preset.profile.baseUrl &&
                      secrets.provider.type === preset.profile.type
                        ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">接口协议</label>
                  <select
                    value={secrets.provider.type}
                    onChange={(e) =>
                      setSecrets((prev) => ({
                        ...prev,
                        provider: { ...prev.provider, type: e.target.value as ProviderType },
                      }))
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-xs outline-none focus:border-indigo-500"
                  >
                    <option value="openai-compatible">OpenAI 兼容</option>
                    <option value="gemini">Google Gemini</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">模型名</label>
                  <input
                    type="text"
                    value={secrets.provider.model}
                    onChange={(e) =>
                      setSecrets((prev) => ({
                        ...prev,
                        provider: { ...prev.provider, model: e.target.value },
                      }))
                    }
                    placeholder="gpt-4o-mini"
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Base URL</label>
                <input
                  type="url"
                  value={secrets.provider.baseUrl}
                  onChange={(e) =>
                    setSecrets((prev) => ({
                      ...prev,
                      provider: { ...prev.provider, baseUrl: e.target.value },
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-slate-500">API Key</label>
                  <span className="text-[10px] text-slate-400">仅存本地存储</span>
                </div>
                <div className="relative flex items-center">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={secrets.provider.apiKey}
                    onChange={(e) =>
                      setSecrets((prev) => ({
                        ...prev,
                        provider: { ...prev.provider, apiKey: e.target.value },
                      }))
                    }
                    placeholder="sk-...（Ollama 可留空）"
                    className="w-full px-2.5 py-1.5 pr-8 rounded-lg border border-slate-200 text-xs font-mono outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleSaveSecrets}
                  className="flex-1 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer"
                >
                  保存配置
                </button>
                <button
                  type="button"
                  onClick={handleTestProvider}
                  disabled={testing}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-indigo-300 text-slate-700 text-xs font-medium transition cursor-pointer disabled:opacity-50"
                >
                  {testing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Zap className="w-3.5 h-3.5 text-amber-500" />
                  )}
                  <span>测速</span>
                </button>
              </div>

              {testResult && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] ${
                    testResult.ok
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-600'
                  }`}
                >
                  {testResult.ok
                    ? `连接成功 (${testResult.latencyMs}ms) · "${testResult.sample}"`
                    : `连接失败: ${testResult.message}`}
                </div>
              )}
            </div>

            {/* Collapsible reading model override */}
            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={secrets.readingProviderOverride.enabled}
                  onChange={(e) =>
                    setSecrets((prev) => ({
                      ...prev,
                      readingProviderOverride: {
                        ...prev.readingProviderOverride,
                        enabled: e.target.checked,
                      },
                    }))
                  }
                  className="rounded border-slate-300 text-indigo-600"
                />
                <span>为划词阅读单独指定更快的模型</span>
              </label>

              {secrets.readingProviderOverride.enabled && (
                <div className="space-y-2 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={secrets.readingProviderOverride.type}
                      onChange={(e) =>
                        setSecrets((prev) => ({
                          ...prev,
                          readingProviderOverride: {
                            ...prev.readingProviderOverride,
                            type: e.target.value as ProviderType,
                          },
                        }))
                      }
                      className="px-2 py-1 rounded-lg border border-slate-200 text-xs"
                    >
                      <option value="openai-compatible">OpenAI 兼容</option>
                      <option value="gemini">Gemini</option>
                    </select>
                    <input
                      type="text"
                      value={secrets.readingProviderOverride.model}
                      onChange={(e) =>
                        setSecrets((prev) => ({
                          ...prev,
                          readingProviderOverride: {
                            ...prev.readingProviderOverride,
                            model: e.target.value,
                          },
                        }))
                      }
                      placeholder="模型"
                      className="px-2 py-1 rounded-lg border border-slate-200 text-xs"
                    />
                  </div>
                  <input
                    type="url"
                    value={secrets.readingProviderOverride.baseUrl}
                    onChange={(e) =>
                      setSecrets((prev) => ({
                        ...prev,
                        readingProviderOverride: {
                          ...prev.readingProviderOverride,
                          baseUrl: e.target.value,
                        },
                      }))
                    }
                    placeholder="Base URL"
                    className="w-full px-2 py-1 rounded-lg border border-slate-200 text-xs font-mono"
                  />
                  <div className="relative flex items-center">
                    <input
                      type={showOverrideKey ? 'text' : 'password'}
                      value={secrets.readingProviderOverride.apiKey}
                      onChange={(e) =>
                        setSecrets((prev) => ({
                          ...prev,
                          readingProviderOverride: {
                            ...prev.readingProviderOverride,
                            apiKey: e.target.value,
                          },
                        }))
                      }
                      placeholder="API Key"
                      className="w-full px-2 py-1 pr-7 rounded-lg border border-slate-200 text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOverrideKey((v) => !v)}
                      className="absolute right-2 text-slate-400 cursor-pointer"
                    >
                      {showOverrideKey ? (
                        <EyeOff className="w-3 h-3" />
                      ) : (
                        <Eye className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'prefs' && (
          <div className="space-y-2.5">
            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                划词阅读
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">默认目标语言</label>
                  <select
                    value={settings.readingTargetLang}
                    onChange={(e) =>
                      void persistSettings({ readingTargetLang: e.target.value as LanguageCode })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">触发方式</label>
                  <select
                    value={settings.readingTrigger}
                    onChange={(e) =>
                      void persistSettings({
                        readingTrigger: e.target.value as ReadingTriggerMode,
                      })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                  >
                    <option value="icon">小图标点击</option>
                    <option value="instant">划词直接弹出</option>
                    <option value="hotkey">仅快捷键</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.readingShowOriginal}
                  onChange={(e) =>
                    void persistSettings({ readingShowOriginal: e.target.checked })
                  }
                />
                <span>划词卡片显示原文对照</span>
              </label>
            </div>

            <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2.5">
              <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                输入框表达
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">默认目标语言</label>
                  <select
                    value={settings.composeTargetLang}
                    onChange={(e) =>
                      void persistSettings({ composeTargetLang: e.target.value as LanguageCode })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">默认语气</label>
                  <select
                    value={settings.composeTone}
                    onChange={(e) =>
                      void persistSettings({ composeTone: e.target.value as ComposeTone })
                    }
                    className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                  >
                    {TONES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.composeAutoFill}
                  onChange={(e) =>
                    void persistSettings({ composeAutoFill: e.target.checked })
                  }
                />
                <span>停顿后自动填入译文（关闭时仅按快捷键翻译）</span>
              </label>

              {settings.composeAutoFill && (
                <div className="space-y-2 pt-1">
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>停顿触发延迟</span>
                      <span className="font-mono">{settings.composeDebounceMs}ms</span>
                    </div>
                    <input
                      type="range"
                      min={250}
                      max={1200}
                      step={50}
                      value={settings.composeDebounceMs}
                      onChange={(e) =>
                        void persistSettings({ composeDebounceMs: Number(e.target.value) })
                      }
                      className="w-full accent-indigo-600"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span>自动替换缓冲</span>
                      <span className="font-mono">{settings.composeAutoFillDelayMs}ms</span>
                    </div>
                    <input
                      type="range"
                      min={400}
                      max={2500}
                      step={100}
                      value={settings.composeAutoFillDelayMs}
                      onChange={(e) =>
                        void persistSettings({ composeAutoFillDelayMs: Number(e.target.value) })
                      }
                      className="w-full accent-indigo-600"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'hotkeys' && (
          <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-2">
            <div className="flex items-center justify-between pb-1">
              <span className="text-[11px] font-medium text-slate-500">点击右侧按钮即可录制新组合</span>
              <button
                type="button"
                onClick={() => void persistSettings({ hotkeys: DEFAULT_SETTINGS.hotkeys })}
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-indigo-600 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>恢复默认</span>
              </button>
            </div>
            {renderHotkeyRow(
              'toggleCompose',
              '原地翻译 / 还原原文',
              '在任意输入框内翻译内容，再按一下还原为原文',
              settings.hotkeys.toggleCompose,
            )}
            {renderHotkeyRow(
              'triggerTranslate',
              '手动立即翻译',
              '翻译当前选中文字或重译当前输入框',
              settings.hotkeys.triggerTranslate,
            )}
            {renderHotkeyRow(
              'toggleAutoFill',
              '开关当前站点自动填入',
              '切换停顿后自动替换译文',
              settings.hotkeys.toggleAutoFill,
            )}
          </div>
        )}

        {tab === 'privacy' && (
          <div className="p-3 rounded-xl bg-white border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.draftPersistenceEnabled}
                  onChange={(e) =>
                    void persistSettings({ draftPersistenceEnabled: e.target.checked })
                  }
                />
                <span>本地草稿防丢失</span>
              </label>
              <select
                value={settings.draftTtlHours}
                onChange={(e) =>
                  void persistSettings({ draftTtlHours: Number(e.target.value) })
                }
                className="px-2 py-1 rounded-lg border border-slate-200 text-xs"
              >
                <option value={1}>保留 1 小时</option>
                <option value={6}>保留 6 小时</option>
                <option value={24}>保留 24 小时</option>
                <option value={72}>保留 72 小时</option>
              </select>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleClearDrafts}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] text-slate-700 hover:border-rose-300 hover:text-rose-600 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>清空草稿</span>
              </button>
              <button
                type="button"
                onClick={handleClearCache}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] text-slate-700 hover:border-indigo-300 cursor-pointer"
              >
                清空翻译缓存
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-[11px] font-medium text-slate-600">禁用域名黑名单</div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddDomain();
                  }}
                  placeholder="例如: bank.example.com"
                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs"
                />
                <button
                  type="button"
                  onClick={handleAddDomain}
                  className="inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>添加</span>
                </button>
              </div>
              {settings.disabledDomains.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {settings.disabledDomains.map((domain) => (
                    <span
                      key={domain}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-[11px] text-slate-700"
                    >
                      <span>{domain}</span>
                      <button
                        type="button"
                        onClick={() =>
                          void persistSettings({
                            disabledDomains: settings.disabledDomains.filter((d) => d !== domain),
                          })
                        }
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
