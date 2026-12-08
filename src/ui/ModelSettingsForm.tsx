import React, { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { CheckCircle2, Eye, EyeOff, Loader2, Zap } from 'lucide-react';
import { DEFAULT_SECRETS, PROVIDER_PRESETS } from '@/shared/constants';
import type { TestProviderResponse } from '@/shared/messages';
import { getSecrets, saveSecrets } from '@/shared/storage';
import type { ProviderProfile, ProviderType, SecretsConfig } from '@/shared/types';

type ProfileSlot = 'provider' | 'readingProviderOverride';

function changeEndpoint(secrets: SecretsConfig, slot: ProfileSlot, patch: Partial<ProviderProfile>): SecretsConfig {
  const current = secrets[slot];
  const next = { ...current, ...patch };
  const endpoint = (profile: ProviderProfile) => JSON.stringify([profile.type, profile.baseUrl.replace(/\/+$/, '')]);
  const oldKey = endpoint(current);
  const newKey = endpoint(next);
  if (oldKey === newKey) return { ...secrets, [slot]: next };

  const keys = { ...secrets.endpointKeys?.[slot] };
  if (current.apiKey) keys[oldKey] = current.apiKey;
  else delete keys[oldKey];
  const apiKey = keys[newKey] ?? '';
  delete keys[newKey];
  return {
    ...secrets,
    endpointKeys: { ...secrets.endpointKeys, [slot]: keys },
    [slot]: { ...next, apiKey },
  };
}

interface ModelSettingsFormProps {
  onSaved?: () => void;
}

export const ModelSettingsForm: React.FC<ModelSettingsFormProps> = ({ onSaved }) => {
  const [secrets, setSecrets] = useState<SecretsConfig>(DEFAULT_SECRETS);
  const [showKey, setShowKey] = useState(false);
  const [showOverrideKey, setShowOverrideKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestProviderResponse | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    void getSecrets().then(setSecrets);
  }, []);

  const applyPreset = (presetId: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSecrets((prev) => changeEndpoint(prev, 'provider', preset.profile));
    setTestResult(null);
  };

  const handleSave = async () => {
    await saveSecrets(secrets);
    await browser.runtime.sendMessage({ type: 'CLEAR_CACHE' }).catch(() => {});
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
    onSaved?.();
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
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

  return (
    <div className="space-y-2.5">
      {/* Presets */}
      <div className="flex flex-wrap gap-1.5">
        {PROVIDER_PRESETS.map((preset) => {
          const active =
            secrets.provider.baseUrl === preset.profile.baseUrl &&
            secrets.provider.type === preset.profile.type;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className={`px-2 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                active
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-600'
                  : 'border-slate-200/90 bg-white text-slate-600 hover:border-slate-300'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Grouped API configuration card */}
      <div className="rounded-2xl bg-white border border-slate-200/80 divide-y divide-slate-100">
        <div className="grid grid-cols-2 divide-x divide-slate-100">
          <div className="p-2.5">
            <label className="block text-[10.5px] font-medium text-slate-400 mb-1">
              接口协议
            </label>
            <select
              value={secrets.provider.type}
              onChange={(e) =>
                setSecrets((prev) => changeEndpoint(prev, 'provider', { type: e.target.value as ProviderType }))
              }
              className="w-full text-xs font-medium text-slate-800 bg-transparent outline-none cursor-pointer"
            >
              <option value="openai-compatible">OpenAI 兼容</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>
          <div className="p-2.5">
            <label className="block text-[10.5px] font-medium text-slate-400 mb-1">
              模型名称
            </label>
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
              className="w-full text-xs font-medium text-slate-800 bg-transparent outline-none"
            />
          </div>
        </div>

        <div className="p-2.5">
          <label className="block text-[10.5px] font-medium text-slate-400 mb-1">Base URL</label>
          <input
            type="url"
            value={secrets.provider.baseUrl}
            onChange={(e) =>
              setSecrets((prev) => changeEndpoint(prev, 'provider', { baseUrl: e.target.value }))
            }
            placeholder="https://api.openai.com/v1"
            className="w-full text-xs font-mono text-slate-700 bg-transparent outline-none"
          />
        </div>

        <div className="p-2.5">
          <div className="flex items-center justify-between mb-1">
            <label className="text-[10.5px] font-medium text-slate-400">API Key</label>
            <span className="text-[10px] text-slate-400">仅存本地</span>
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
              placeholder="sk-...（本地 Ollama 可留空）"
              className="w-full pr-7 text-xs font-mono text-slate-800 bg-transparent outline-none"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              className="absolute right-0 text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Actions & connection test output */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void handleSave()}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer shadow-xs"
        >
          {savedNotice ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>已保存</span>
            </>
          ) : (
            <span>保存配置</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => void handleTest()}
          disabled={testing}
          className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl border border-slate-200/90 bg-white hover:border-indigo-300 text-slate-700 text-xs font-medium transition cursor-pointer disabled:opacity-50"
        >
          {testing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
          ) : (
            <Zap className="w-3.5 h-3.5 text-amber-500" />
          )}
          <span>测速</span>
        </button>
      </div>

      {testResult && (
        <div
          className={`px-3 py-2 rounded-xl text-[11px] leading-relaxed ${
            testResult.ok
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
              : 'bg-rose-50 text-rose-600 border border-rose-200/70'
          }`}
        >
          {testResult.ok
            ? `连接成功 (${testResult.latencyMs}ms) · "${testResult.sample}"`
            : `连接失败：${testResult.message}`}
        </div>
      )}

      {/* Collapsible reading model override */}
      <div className="rounded-2xl bg-white border border-slate-200/80 p-2.5 space-y-2">
        <label className="flex items-center justify-between text-xs font-medium text-slate-700 cursor-pointer">
          <span>为划词阅读单独指定模型</span>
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
        </label>

        {secrets.readingProviderOverride.enabled && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="grid grid-cols-2 gap-2">
              <select
                value={secrets.readingProviderOverride.type}
                onChange={(e) =>
                  setSecrets((prev) => changeEndpoint(prev, 'readingProviderOverride', { type: e.target.value as ProviderType }))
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
                placeholder="模型名称"
                className="px-2 py-1 rounded-lg border border-slate-200 text-xs"
              />
            </div>
            <input
              type="url"
              value={secrets.readingProviderOverride.baseUrl}
              onChange={(e) =>
                setSecrets((prev) => changeEndpoint(prev, 'readingProviderOverride', { baseUrl: e.target.value }))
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
                {showOverrideKey ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
