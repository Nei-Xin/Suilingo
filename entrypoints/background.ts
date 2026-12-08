import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { DraftStore } from '@/core/draft-store';
import { buildTranslationCacheKey, LruCache } from '@/core/cache';
import { getProvider, isLocalBaseUrl, ProviderError } from '@/providers';
import {
  TRANSLATE_PORT_NAME,
  TRANSLATION_FIRST_RESPONSE_MS,
  TRANSLATION_STREAM_IDLE_MS,
  TRANSLATION_HEARTBEAT_MS,
  type PortRequest,
  type PortResponse,
  type RuntimeMessage,
  type TestProviderResponse,
} from '@/shared/messages';
import { getSecrets, getSettings, isTranslationEnabled } from '@/shared/storage';
import type { ProviderProfile, ProviderStatus } from '@/shared/types';

export default defineBackground(() => {
  const draftStore = new DraftStore();
  const cache = new LruCache<string>(500);
  browser.runtime.onInstalled.addListener(async ({ reason }) => {
    if (reason !== 'install' && reason !== 'update') return;
    try {
      const tabs = await browser.tabs.query({ url: ['http://*/*', 'https://*/*'], discarded: false });
      await Promise.allSettled(
        tabs.flatMap(({ id }) =>
          id === undefined
            ? []
            : [
                browser.scripting.executeScript({
                  target: { tabId: id, allFrames: true },
                  files: ['/content-scripts/content.js'],
                }),
              ],
        ),
      );
    } catch {
      // ignore restricted tabs or startup errors
    }
  });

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

    const controllers = new Map<string, AbortController>();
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
      void browser.runtime?.lastError;
      disconnected = true;
      for (const controller of controllers.values()) controller.abort();
      controllers.clear();
    });

    port.onMessage.addListener((rawMsg) => {
      const msg = rawMsg as PortRequest;
      if (msg.type === 'TRANSLATE_CANCEL') {
        const ctrl = controllers.get(msg.requestId);
        if (ctrl) {
          ctrl.abort();
          controllers.delete(msg.requestId);
        }
        return;
      }

      if (msg.type === 'TRANSLATE_START') {
        const { payload } = msg;
        const { requestId } = payload;

        const existing = controllers.get(requestId);
        if (existing) existing.abort();

        const controller = new AbortController();
        controllers.set(requestId, controller);

        void (async () => {
          const heartbeat = () => safePost({ type: 'TRANSLATE_PENDING', requestId });
          heartbeat();
          const heartbeatId = setInterval(heartbeat, TRANSLATION_HEARTBEAT_MS);
          const expire = (message: string) => {
            if (controller.signal.aborted) return;
            safePost({ type: 'TRANSLATE_ERROR', requestId, code: 'NETWORK_ERROR', message });
            controller.abort();
          };
          let timeoutId = setTimeout(
            () => expire('等待翻译服务返回首段译文超时，请重试或在扩展设置中测试连接'),
            TRANSLATION_FIRST_RESPONSE_MS,
          );
          controller.signal.addEventListener('abort', () => {
            clearTimeout(timeoutId);
            clearInterval(heartbeatId);
          }, { once: true });

          try {
            const [secrets, settings] = await Promise.all([getSecrets(), getSettings()]);
            const hosts = [payload.domain ?? ''];
            if (port.sender?.tab?.url) hosts.push(new URL(port.sender.tab.url).hostname);
            if (!isTranslationEnabled(settings, hosts) || (payload.mode === 'compose' && !settings.composeEnabled)) {
              safePost({ type: 'TRANSLATE_ERROR', requestId, code: 'PROVIDER_ERROR', message: '当前页面已暂停翻译' });
              return;
            }
            if (controller.signal.aborted) return;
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
              baseUrl: profile.baseUrl,
              domain: payload.domain,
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
                  if (controller.signal.aborted) return;
                  clearTimeout(timeoutId);
                  timeoutId = setTimeout(() => expire('译文传输中断超时，请重试'), TRANSLATION_STREAM_IDLE_MS);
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
            clearTimeout(timeoutId);
            clearInterval(heartbeatId);
            if (controllers.get(requestId) === controller) controllers.delete(requestId);
          }
        })();
      }
    });
  });

  browser.runtime.onMessage.addListener((rawMsg, _sender, sendResponse) => {
    const msg = rawMsg as RuntimeMessage;
    if (msg.type === 'DRAFT_GET' || msg.type === 'DRAFT_SAVE' || msg.type === 'DRAFT_REMOVE') {
      void draftStore.dispatch(msg).then(sendResponse, () => sendResponse(null));
      return true;
    }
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
      const timeout = setTimeout(() => controller.abort(), TRANSLATION_FIRST_RESPONSE_MS);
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
            code: controller.signal.aborted ? 'NETWORK_ERROR' : code,
            message: controller.signal.aborted ? '测试连接超时，请检查网络和模型配置' : (err as Error)?.message ?? '连接失败',
          };
          sendResponse(out);
        })
        .finally(() => clearTimeout(timeout));
      return true;
    }

    return false;
  });
});
