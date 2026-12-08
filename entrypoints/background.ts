import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { buildTranslationCacheKey, LruCache } from '@/core/cache';
import { getProvider, isLocalBaseUrl, ProviderError } from '@/providers';
import {
  TRANSLATE_PORT_NAME,
  type PortRequest,
  type PortResponse,
  type RuntimeMessage,
  type TestProviderResponse,
} from '@/shared/messages';
import { getSecrets } from '@/shared/storage';
import type { ProviderProfile, ProviderStatus } from '@/shared/types';

export default defineBackground(() => {
  const cache = new LruCache<string>(500);
  const controllers = new Map<string, AbortController>();

  function selectProfile(
    mode: 'reading' | 'compose',
    secrets: Awaited<ReturnType<typeof getSecrets>>,
  ): ProviderProfile {
    if (mode === 'reading' && secrets.readingProviderOverride.enabled) {
      return secrets.readingProviderOverride;
    }
    return secrets.provider;
  }

  function hasCredentials(profile: ProviderProfile): boolean {
    return Boolean(profile.apiKey.trim()) || isLocalBaseUrl(profile.baseUrl);
  }

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== TRANSLATE_PORT_NAME) return;

    const portRequestIds = new Set<string>();
    let disconnected = false;

    const safePost = (msg: PortResponse) => {
      if (disconnected) return;
      try {
        port.postMessage(msg);
      } catch {
        // port already closed
      }
    };

    port.onDisconnect.addListener(() => {
      disconnected = true;
      for (const reqId of portRequestIds) {
        const ctrl = controllers.get(reqId);
        if (ctrl) {
          ctrl.abort();
          controllers.delete(reqId);
        }
      }
      portRequestIds.clear();
    });

    port.onMessage.addListener((rawMsg) => {
      const msg = rawMsg as PortRequest;
      if (msg.type === 'TRANSLATE_CANCEL') {
        const ctrl = controllers.get(msg.requestId);
        if (ctrl) {
          ctrl.abort();
          controllers.delete(msg.requestId);
        }
        portRequestIds.delete(msg.requestId);
        return;
      }

      if (msg.type === 'TRANSLATE_START') {
        const { payload } = msg;
        const { requestId } = payload;

        const existing = controllers.get(requestId);
        if (existing) existing.abort();

        const controller = new AbortController();
        controllers.set(requestId, controller);
        portRequestIds.add(requestId);

        void (async () => {
          let timedOut = false;
          let timeoutId: ReturnType<typeof setTimeout> | null = null;
          const resetTimeout = () => {
            if (timeoutId !== null) clearTimeout(timeoutId);
            timeoutId = setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, 25_000);
          };

          try {
            const secrets = await getSecrets();
            const profile = selectProfile(payload.mode, secrets);

            if (!hasCredentials(profile)) {
              safePost({
                type: 'TRANSLATE_ERROR',
                requestId,
                code: 'NO_API_KEY',
                message: '请先在扩展设置中填写 API Key',
              });
              return;
            }

            const cacheKey = buildTranslationCacheKey({
              providerType: profile.type,
              model: profile.model,
              mode: payload.mode,
              targetLang: payload.targetLang,
              tone: payload.tone,
              contextBefore: payload.contextBefore,
              contextAfter: payload.contextAfter,
              text: payload.text,
            });

            const cached = cache.get(cacheKey);
            if (cached !== undefined) {
              safePost({
                type: 'TRANSLATE_DONE',
                requestId,
                fullText: cached,
                cached: true,
              });
              return;
            }

            resetTimeout();
            const provider = getProvider(profile.type);
            const result = await provider.translateStream(
              profile,
              {
                mode: payload.mode,
                text: payload.text,
                targetLang: payload.targetLang,
                tone: payload.tone,
                contextBefore: payload.contextBefore,
                contextAfter: payload.contextAfter,
                domain: payload.domain,
              },
              {
                onDelta: (delta, fullText) => {
                  resetTimeout();
                  safePost({
                    type: 'TRANSLATE_CHUNK',
                    requestId,
                    delta,
                    fullText,
                  });
                },
              },
              controller.signal,
            );

            if (!controller.signal.aborted) {
              if (result.trim()) {
                cache.set(cacheKey, result);
              }
              safePost({
                type: 'TRANSLATE_DONE',
                requestId,
                fullText: result,
                cached: false,
              });
            }
          } catch (err) {
            if (timedOut) {
              safePost({
                type: 'TRANSLATE_ERROR',
                requestId,
                code: 'NETWORK_ERROR',
                message: '翻译请求超时，请检查网络或 API 配置',
              });
              return;
            }
            if (controller.signal.aborted) return;
            if (err instanceof ProviderError) {
              if (err.code === 'ABORTED') return;
              safePost({
                type: 'TRANSLATE_ERROR',
                requestId,
                code: err.code,
                message: err.message,
              });
            } else {
              safePost({
                type: 'TRANSLATE_ERROR',
                requestId,
                code: 'PROVIDER_ERROR',
                message: (err as Error)?.message ?? '翻译请求发生未知错误',
              });
            }
          } finally {
            if (timeoutId !== null) clearTimeout(timeoutId);
            controllers.delete(requestId);
            portRequestIds.delete(requestId);
          }
        })();
      }
    });
  });

  browser.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
    const msg = rawMsg as RuntimeMessage;
    if (msg.type === 'OPEN_OPTIONS') {
      void browser.runtime.openOptionsPage();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'CLEAR_CACHE') {
      cache.clear();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === 'GET_PROVIDER_STATUS') {
      void getSecrets().then((secrets) => {
        const status: ProviderStatus = {
          configured: hasCredentials(secrets.provider),
          providerType: secrets.provider.type,
          model: secrets.provider.model,
        };
        sendResponse(status);
      });
      return true;
    }

    if (msg.type === 'TEST_PROVIDER') {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      void getProvider(msg.profile.type)
        .testConnection(msg.profile, controller.signal)
        .then((res) => {
          const out: TestProviderResponse = {
            ok: true,
            latencyMs: res.latencyMs,
            sample: res.sample,
          };
          sendResponse(out);
        })
        .catch((err) => {
          const code = err instanceof ProviderError ? err.code : 'PROVIDER_ERROR';
          const out: TestProviderResponse = {
            ok: false,
            code,
            message: (err as Error)?.message ?? '连接失败',
          };
          sendResponse(out);
        })
        .finally(() => clearTimeout(timeout));
      return true;
    }

    return false;
  });
});
