import { browser } from 'wxt/browser';
import {
  TRANSLATE_PORT_NAME,
  TRANSLATION_HEARTBEAT_MS,
  type GetProviderStatusResponse,
  type PortRequest,
  type PortResponse,
  type TranslateRequestPayload,
} from '@/shared/messages';
import type { TranslateErrorCode } from '@/shared/types';

export interface StreamHandlers {
  onChunk: (delta: string, fullText: string) => void;
  onDone: (fullText: string, cached: boolean) => void;
  onError: (code: TranslateErrorCode, message: string) => void;
}

export interface ActiveTranslationHandle {
  requestId: string;
  cancel: () => void;
}

const RELOAD_MESSAGE = '扩展已重新加载，请刷新当前网页后再翻译';
const BACKGROUND_SILENCE_MS = 3 * TRANSLATION_HEARTBEAT_MS;

export class TranslationClient {
  private readonly active = new Set<() => void>();
  private counter = 0;

  translate(
    params: Omit<TranslateRequestPayload, 'requestId'>,
    handlers: StreamHandlers,
  ): ActiveTranslationHandle {
    const requestId = `req_${++this.counter}`;
    let port: ReturnType<typeof browser.runtime.connect> | undefined;
    let timer: ReturnType<typeof setTimeout>;
    // Each request owns its port. Closing it also cancels the provider request.
    const cancel = () => {
      if (!this.active.delete(cancel)) return;
      clearTimeout(timer);
      try {
        port?.disconnect();
      } catch {
        // The extension may have been reloaded.
      }
    };
    const watchBackground = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        cancel();
        handlers.onError('NETWORK_ERROR', browser.runtime?.id
          ? '翻译后台无响应，请重试'
          : RELOAD_MESSAGE);
      }, BACKGROUND_SILENCE_MS);
    };

    this.active.add(cancel);
    try {
      port = browser.runtime.connect({ name: TRANSLATE_PORT_NAME });
      port.onDisconnect.addListener(() => {
        // Read lastError while the disconnect event is active.
        const detail = browser.runtime.lastError?.message;
        if (!this.active.has(cancel)) return;
        cancel();
        handlers.onError('NETWORK_ERROR', browser.runtime?.id
          ? (detail ? `翻译后台连接已断开，请重试（${detail}）` : '翻译后台连接已断开，请重试')
          : RELOAD_MESSAGE);
      });
      port.onMessage.addListener((raw) => {
        const msg = raw as PortResponse;
        if (msg.requestId !== requestId || !this.active.has(cancel)) return;
        switch (msg.type) {
          case 'TRANSLATE_PENDING':
            watchBackground();
            break;
          case 'TRANSLATE_CHUNK':
            watchBackground();
            handlers.onChunk(msg.delta, msg.fullText);
            break;
          case 'TRANSLATE_DONE':
            cancel();
            handlers.onDone(msg.fullText, msg.cached);
            break;
          case 'TRANSLATE_ERROR':
            cancel();
            handlers.onError(msg.code, msg.message);
            break;
        }
      });
      watchBackground();
      const req: PortRequest = { type: 'TRANSLATE_START', payload: { ...params, requestId } };
      port.postMessage(req);
    } catch (err) {
      cancel();
      const message = (err as Error).message;
      handlers.onError('NETWORK_ERROR', !browser.runtime?.id || /context invalidated/i.test(message)
        ? RELOAD_MESSAGE
        : `无法连接翻译后台，请重试（${message}）`);
    }
    return { requestId, cancel };
  }

  async getProviderStatus(): Promise<GetProviderStatusResponse | null> {
    try {
      return (await browser.runtime.sendMessage({
        type: 'GET_PROVIDER_STATUS',
      })) as GetProviderStatusResponse;
    } catch {
      return null;
    }
  }

  destroy(): void {
    for (const cancel of this.active) cancel();
  }
}
