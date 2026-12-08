import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentController } from '../entrypoints/content/controller';
import { TranslationClient } from '../entrypoints/content/translation-client';
import { STORAGE_KEYS } from '@/shared/constants';

const getStorage = vi.hoisted(() => vi.fn());
vi.mock('wxt/browser', () => ({
  browser: {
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
