import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import { ContentController } from '../entrypoints/content/controller';
import { TranslationClient } from '../entrypoints/content/translation-client';
import { STORAGE_KEYS } from '@/shared/constants';

const getStorage = vi.hoisted(() => vi.fn());
vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { id: 'test', sendMessage: vi.fn() },
    storage: {
      local: { get: getStorage },
      onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
    },
  },
}));

describe('compose translation in a contenteditable editor', () => {
  let controller: ContentController;
  let editor: HTMLDivElement;
  const translate = vi.spyOn(TranslationClient.prototype, 'translate');

  function type(text: string) {
    editor.textContent = text;
    editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
  }

  function press(code: string) {
    editor.dispatchEvent(new KeyboardEvent('keydown', { code, altKey: code !== 'Escape', bubbles: true }));
  }

  function finish(text: string) {
    const last = translate.mock.lastCall;
    expect(last).toBeDefined();
    last![1].onDone(text, false);
  }

  beforeEach(async () => {
    vi.useFakeTimers();
    translate.mockReset().mockImplementation(() => ({ requestId: 'test', cancel: vi.fn() }));
    getStorage.mockResolvedValue({ [STORAGE_KEYS.SETTINGS]: { draftPersistenceEnabled: false } });
    controller = new ContentController();
    await controller.init();
    editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    document.body.append(editor);
    editor.focus();
  });

  afterEach(() => {
    controller.destroy();
    editor.remove();
    vi.useRealTimers();
  });

  it.each(['Enter', 'KeyT'])('translates and restores the full continuation using Alt+%s', (key) => {
    type('你好');
    press('Enter');
    expect(translate.mock.lastCall?.[0].text).toBe('你好');
    finish('Hello');
    expect(editor.textContent).toBe('Hello');

    type('Hello，好像解决了');
    press(key);
    expect(translate).toHaveBeenCalledTimes(2);
    expect(translate.mock.lastCall?.[0].text).toBe('你好，好像解决了');
    finish('Hello, it seems to be fixed.');
    expect(editor.textContent).toBe('Hello, it seems to be fixed.');
    press('Enter');
    expect(editor.textContent).toBe('你好，好像解决了');
    expect(translate).toHaveBeenCalledTimes(2);
  });

  it.each(['Enter', 'KeyT'])('uses the current wording for Alt+%s after a rewrite', (key) => {
    type('我用不了这里的预付余额了。');
    press('Enter');
    finish('The pre-charged balance here is no longer usable by me.');

    const rewrite = 'I can no longer use the prepaid balance here.';
    type(rewrite);
    press(key);
    expect(translate.mock.lastCall?.[0].text).toBe(rewrite);
    expect(editor.textContent).toBe(rewrite);
    finish('I can no longer spend my prepaid balance here.');
    press('Enter');
    expect(editor.textContent).toBe(rewrite);
  });

  it('force-translates the visible text even when the same wording was just translated', () => {
    type('余额不能用。');
    press('Enter');
    finish('My balance is unavailable.');
    press('Enter');
    press('KeyT');
    expect(translate).toHaveBeenCalledTimes(2);
    expect(translate.mock.lastCall?.[0]).toMatchObject({ text: '余额不能用。', bypassCache: true });
    finish('I cannot use my balance.');
    press('KeyT');
    expect(translate.mock.lastCall?.[0].text).toBe('I cannot use my balance.');
    finish('I am unable to use my balance.');
    press('Enter');
    expect(editor.textContent).toBe('I cannot use my balance.');
  });

  it('recognizes the translation as the rich editor actually displays it', () => {
    type('十欧元');
    press('Enter');
    finish('10\u00a0€');
    press('Enter');
    expect(editor.textContent).toBe('十欧元');
    expect(translate).toHaveBeenCalledOnce();
  });

  it('reads a replacement from a reused editor even if the site skipped the input event', () => {
    type('上一条消息');
    press('Enter');
    finish('Previous message');
    editor.textContent = '这是下一条消息';
    press('Enter');
    expect(translate.mock.lastCall?.[0].text).toBe('这是下一条消息');
    finish('This is the next message');
    controller.toggleComposeView();
    expect(editor.textContent).toBe('这是下一条消息');

    press('Enter');
    editor.textContent = '';
    press('Enter');
    expect(editor.textContent).toBe('');
  });

  it('saves a silent edit as the current draft when an older translation arrives', () => {
    vi.mocked(browser.runtime.sendMessage).mockResolvedValue(undefined);
    const update = vi.mocked(browser.storage.onChanged.addListener).mock.lastCall![0];
    update({ [STORAGE_KEYS.SETTINGS]: { newValue: { draftPersistenceEnabled: true } } }, 'local');
    type('上一条消息');
    press('Enter');
    editor.textContent = '最新的消息';
    finish('Previous message');
    expect(editor.textContent).toBe('最新的消息');
    expect(browser.runtime.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'DRAFT_SAVE', record: expect.objectContaining({ sourceText: '最新的消息', translatedText: '' }),
    }));
  });

  it('keeps a continuation visible through cancellation and retries from the latest edit', () => {
    type('你好');
    press('Enter');
    finish('Hello!');
    type('Hello，');
    type('Hello，余额用不了');
    press('Enter');
    expect(translate.mock.lastCall?.[0].text).toBe('你好，余额用不了');
    expect(editor.textContent).toBe('Hello，余额用不了');
    const stale = translate.mock.lastCall![1];
    type('Hello，余额用不了吗？');
    press('Enter');
    expect(translate.mock.lastCall?.[0].text).toBe('你好，余额用不了吗？');
    stale.onDone('Old result', false);
    stale.onError('NETWORK_ERROR', 'stale error');
    expect(controller.getSnapshot().pill.kind).toBe('translating');
    expect(editor.textContent).toBe('Hello，余额用不了吗？');
    finish('Hello, is my balance unusable?');
    press('Enter');
    expect(editor.textContent).toBe('你好，余额用不了吗？');
  });

  it.each(['language', 'tone', 'model'])('refreshes both compose caches after a %s change', (change) => {
    type('你好');
    press('Enter');
    finish('Hello');
    press('Enter');
    const update = vi.mocked(browser.storage.onChanged.addListener).mock.lastCall![0];
    if (change === 'model') {
      update({ [STORAGE_KEYS.PROVIDER_REVISION]: { newValue: 'new-model' } }, 'local');
    } else {
      const patch = change === 'language' ? { composeTargetLang: 'ja' }
        : { composeToneMode: 'custom', composeCustomTone: 'short' };
      update({ [STORAGE_KEYS.SETTINGS]: { newValue: { ...patch, draftPersistenceEnabled: false } } }, 'local');
    }
    press('Enter');
    expect(translate).toHaveBeenCalledTimes(2);
    if (change === 'language') expect(translate.mock.lastCall?.[0].targetLang).toBe('ja');
    if (change === 'tone') expect(translate.mock.lastCall?.[0].tone).toBe('short');
    finish('new result');
    expect(editor.textContent).toBe('new result');
  });

  it.each([false, true])('defers writing until the original field regains focus (edited: %s)', (edited) => {
    const next = document.createElement('textarea');
    document.body.append(next);
    type('你好');
    press('Enter');
    next.focus();
    finish('Hello');
    expect(document.activeElement).toBe(next);
    expect(editor.textContent).toBe('你好');
    if (edited) editor.textContent = 'newer text';
    editor.focus();
    expect(editor.textContent).toBe(edited ? 'newer text' : 'Hello');
    next.remove();
  });

  it.each([{ enabled: false }, { disabledDomains: [location.hostname] }])(
    'honors a previously stored restriction %j', async (restriction) => {
      controller.destroy();
      getStorage.mockResolvedValue({ [STORAGE_KEYS.SETTINGS]: restriction });
      controller = new ContentController();
      await controller.init();
      vi.mocked(browser.runtime.sendMessage).mockClear();
      type('你好');
      press('Enter');
      controller.openReadingAndTranslate('hello', null);
      expect(translate).not.toHaveBeenCalled();
      expect(browser.runtime.sendMessage).not.toHaveBeenCalled();
    },
  );

  it('retries the same text after Escape cancels an in-flight translation', () => {
    type('你好');
    press('Enter');
    expect(controller.getSnapshot().pill.kind).toBe('translating');
    const handle = translate.mock.results[0]!.value;
    press('Escape');
    expect(handle.cancel).toHaveBeenCalledOnce();
    expect(controller.getSnapshot().pill.visible).toBe(false);
    press('Enter');
    expect(translate).toHaveBeenCalledTimes(2);
    finish('Hello');
    expect(editor.textContent).toBe('Hello');
  });

  it('keeps punctuation at both joins through successive translations and restore', () => {
    type('你好，');
    press('Enter');
    finish('Hello!');
    type('Hello看起来不错');
    press('Enter');
    expect(translate.mock.lastCall?.[0].text).toBe('你好，看起来不错');

    finish('Hello, looks good!');
    type('Hello, looks good!哈哈哈');
    press('Enter');
    expect(translate.mock.lastCall?.[0].text).toBe('你好，看起来不错!哈哈哈');
    finish('Hello, looks good! Hahaha.');
    press('Enter');
    expect(editor.textContent).toBe('你好，看起来不错!哈哈哈');
  });
});
