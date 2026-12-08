import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { DEFAULT_SECRETS } from '@/shared/constants';
import { getSecrets, saveSecrets } from '@/shared/storage';
import { ModelSettingsForm } from '@/ui/ModelSettingsForm';

const sendMessage = vi.hoisted(() => vi.fn());
vi.mock('wxt/browser', () => ({ browser: { runtime: { sendMessage } } }));
vi.mock('@/shared/storage', () => ({ getSecrets: vi.fn(), saveSecrets: vi.fn() }));

it('keeps keys bound to their endpoint and only persists an explicit save', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.mocked(getSecrets).mockResolvedValue({
    ...DEFAULT_SECRETS,
    provider: { ...DEFAULT_SECRETS.provider, apiKey: 'test-only' },
  });
  sendMessage.mockResolvedValue({
    ok: false, code: 'AUTH_ERROR', message: 'test failure',
  });
  const mount = document.createElement('div');
  document.body.append(mount);
  const root = createRoot(mount);
  const click = async (label: string) => {
    const button = [...mount.querySelectorAll('button')].find((el) => el.textContent === label);
    expect(button).toBeDefined();
    await act(async () => button!.click());
  };
  try {
    await act(async () => root.render(createElement(ModelSettingsForm)));
    await click('DeepSeek');
    await click('测速');
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      profile: expect.objectContaining({ apiKey: '', baseUrl: 'https://api.deepseek.com/v1' }),
    }));
    expect(saveSecrets).not.toHaveBeenCalled();
    await click('OpenAI');
    expect(mount.querySelector<HTMLInputElement>('input[type="password"]')?.value).toBe('test-only');
    await click('保存配置');
    expect(saveSecrets).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    mount.remove();
    Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  }
});
