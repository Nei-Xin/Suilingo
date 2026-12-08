import { browser } from 'wxt/browser';
import {
  TRANSLATE_PORT_NAME,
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

interface PendingEntry {
  handlers: StreamHandlers;
  timer: ReturnType<typeof setTimeout>;
}

const CLIENT_WATCHDOG_MS = 28_000;

export class TranslationClient {
  private port: ReturnType<typeof browser.runtime.connect> | null = null;
  private readonly pending = new Map<string, PendingEntry>();
  private counter = 0;

  private armWatchdog(requestId: string, handlers: StreamHandlers): ReturnType<typeof setTimeout> {
    return setTimeout(() => {
      const entry = this.pending.get(requestId);
      if (!entry) return;
      this.pending.delete(requestId);
      try {
        if (this.port) {
          const cancelReq: PortRequest = { type: 'TRANSLATE_CANCEL', requestId };
          this.port.postMessage(cancelReq);
        }
      } catch {
        // ignore
      }
      handlers.onError('NETWORK_ERROR', '翻译响应超时，请重试');
    }, CLIENT_WATCHDOG_MS);
  }

  private clearPending(requestId: string): PendingEntry | undefined {
    const entry = this.pending.get(requestId);
    if (!entry) return undefined;
    clearTimeout(entry.timer);
    this.pending.delete(requestId);
    return entry;
  }

  private ensurePort() {
    if (this.port) return this.port;
    const port = browser.runtime.connect({ name: TRANSLATE_PORT_NAME });

    port.onMessage.addListener((rawMsg) => {
      const msg = rawMsg as PortResponse;
      const entry = this.pending.get(msg.requestId);
      if (!entry) return;

      if (msg.type === 'TRANSLATE_CHUNK') {
        clearTimeout(entry.timer);
        entry.timer = this.armWatchdog(msg.requestId, entry.handlers);
        entry.handlers.onChunk(msg.delta, msg.fullText);
      } else if (msg.type === 'TRANSLATE_DONE') {
        this.clearPending(msg.requestId);
        entry.handlers.onDone(msg.fullText, msg.cached);
      } else if (msg.type === 'TRANSLATE_ERROR') {
        this.clearPending(msg.requestId);
        entry.handlers.onError(msg.code, msg.message);
      }
    });

    port.onDisconnect.addListener(() => {
      this.port = null;
      for (const [, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.handlers.onError('NETWORK_ERROR', '扩展后台连接已断开，请重试');
      }
      this.pending.clear();
    });

    this.port = port;
    return port;
  }

  translate(
    params: Omit<TranslateRequestPayload, 'requestId'>,
    handlers: StreamHandlers,
  ): ActiveTranslationHandle {
    this.counter += 1;
    const requestId = `req_${Date.now()}_${this.counter}`;
    const timer = this.armWatchdog(requestId, handlers);
    this.pending.set(requestId, { handlers, timer });

    const sendStart = (retry: boolean) => {
      try {
        const port = this.ensurePort();
        const req: PortRequest = {
          type: 'TRANSLATE_START',
          payload: { ...params, requestId },
        };
        port.postMessage(req);
      } catch (err) {
        this.port = null;
        if (retry) {
          sendStart(false);
        } else {
          this.clearPending(requestId);
          handlers.onError(
            'NETWORK_ERROR',
            `无法连接翻译后台: ${(err as Error)?.message ?? '未知错误'}`,
          );
        }
      }
    };

    sendStart(true);

    return {
      requestId,
      cancel: () => {
        const removed = this.clearPending(requestId);
        if (!removed) return;
        try {
          if (this.port) {
            const cancelReq: PortRequest = { type: 'TRANSLATE_CANCEL', requestId };
            this.port.postMessage(cancelReq);
          }
        } catch {
          // port already disconnected
        }
      },
    };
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
    for (const [, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.handlers.onError('ABORTED', 'Client destroyed');
    }
    this.pending.clear();
    try {
      this.port?.disconnect();
    } catch {
      // ignore
    }
    this.port = null;
  }
}
