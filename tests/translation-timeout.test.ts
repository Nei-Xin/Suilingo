import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import background from '../entrypoints/background';
import { getProvider } from '@/providers';
import { DEFAULT_SECRETS, DEFAULT_SETTINGS } from '@/shared/constants';
import { TRANSLATE_PORT_NAME, type PortRequest, type PortResponse } from '@/shared/messages';

vi.mock('wxt/browser', () => ({
  browser: { runtime: {
    onInstalled: { addListener: vi.fn() },
    onConnect: { addListener: vi.fn() },
    onMessage: { addListener: vi.fn() },
  } },
}));
vi.mock('@/shared/storage', async (original) => ({
  ...await original<typeof import('@/shared/storage')>(),
  getSettings: async () => DEFAULT_SETTINGS,
  getSecrets: async () => ({ ...DEFAULT_SECRETS, provider: { ...DEFAULT_SECRETS.provider, apiKey: 'test' } }),
}));
vi.mock('@/providers', async (original) => ({
  ...await original<typeof import('@/providers')>(), getProvider: vi.fn(),
}));

describe('translation service deadlines', () => {
  let signal: AbortSignal;
  let sendDelta: () => void;
  let messages: PortResponse[];

  beforeEach(async () => {
    vi.useFakeTimers();
    messages = [];
    vi.mocked(getProvider).mockReturnValue({
      testConnection: vi.fn(),
      translateStream: (_profile, _params, callbacks, requestSignal) => {
        signal = requestSignal;
        sendDelta = () => callbacks.onDelta('Hi', 'Hi');
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      },
    });
    background.main();
    const listen = vi.fn<(cb: (msg: PortRequest) => void) => void>();
    const port = {
      name: TRANSLATE_PORT_NAME, postMessage: (msg: PortResponse) => messages.push(msg),
      onDisconnect: { addListener: vi.fn() }, onMessage: { addListener: listen },
    };
    const onConnect = vi.mocked(browser.runtime.onConnect.addListener).mock.lastCall![0];
    onConnect(port as unknown as Parameters<typeof onConnect>[0]);
    listen.mock.lastCall![0]({
      type: 'TRANSLATE_START', payload: { requestId: 'test', mode: 'reading', text: 'Hello', targetLang: 'zh-CN' },
    });
    await vi.advanceTimersByTimeAsync(0);
  });

  afterEach(() => { vi.useRealTimers(); });

  it('keeps the page connected while waiting, then reports a silent provider once', async () => {
    await vi.advanceTimersByTimeAsync(32_000);
    expect(signal.aborted).toBe(false);
    expect(messages.filter(msg => msg.type === 'TRANSLATE_PENDING').length).toBeGreaterThan(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(signal.aborted).toBe(true);
    expect(messages.filter(msg => msg.type === 'TRANSLATE_ERROR')).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts the idle deadline at the last chunk, independently of the first response deadline', async () => {
    await vi.advanceTimersByTimeAsync(45_000);
    sendDelta();
    await vi.advanceTimersByTimeAsync(25_000);
    sendDelta();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal.aborted).toBe(true);
    expect(messages.at(-1)).toMatchObject({ type: 'TRANSLATE_ERROR', message: expect.stringContaining('传输') });
  });
});
