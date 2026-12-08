import { computeFieldFingerprint } from '@/adapters/fingerprint';
import { describe, expect, it, vi } from 'vitest';
import { normalizeForCompare } from '@/adapters/contenteditable';
import {
  getDeepActiveElement,
  getEventTargetElement,
  resolveEditorAdapter,
} from '@/adapters/registry';

describe('Editor Adapters', () => {
  it('separates identical field labels, including when a sibling is later closed', () => {
    const first = document.createElement('textarea');
    first.setAttribute('aria-label', '正文');
    const second = first.cloneNode() as HTMLTextAreaElement;
    document.body.append(first, second);
    const key = computeFieldFingerprint(second);
    expect(computeFieldFingerprint(first)).not.toBe(key);
    first.remove();
    expect(computeFieldFingerprint(second)).toBe(key);
    second.remove();
  });

  it('recovers a newly mounted editor using its stable thread identity', () => {
    const container = document.createElement('div');
    container.setAttribute('data-thread-id', 'one');
    container.innerHTML = '<textarea aria-label="正文"></textarea>';
    document.body.append(container);
    const key = computeFieldFingerprint(container.firstElementChild as HTMLElement);
    container.innerHTML = '<textarea aria-label="正文"></textarea>';
    expect(computeFieldFingerprint(container.firstElementChild as HTMLElement)).toBe(key);
    container.setAttribute('data-thread-id', 'two');
    expect(computeFieldFingerprint(container.firstElementChild as HTMLElement)).not.toBe(key);
    container.remove();
  });

  it('blocks passwords and payment inputs while allowing text, search, email, and url inputs', () => {
    const pwd = document.createElement('input');
    pwd.type = 'password';
    expect(resolveEditorAdapter(pwd)).toBeNull();

    const cc = document.createElement('input');
    cc.type = 'text';
    cc.setAttribute('autocomplete', 'cc-number');
    expect(resolveEditorAdapter(cc)).toBeNull();

    const email = document.createElement('input');
    email.type = 'email';
    expect(resolveEditorAdapter(email)?.kind).toBe('native');

    const url = document.createElement('input');
    url.type = 'url';
    expect(resolveEditorAdapter(url)?.kind).toBe('native');

    const uiWrap = document.createElement('div');
    uiWrap.setAttribute('data-suilingo-ui', 'true');
    const innerInput = document.createElement('input');
    uiWrap.appendChild(innerInput);
    document.body.appendChild(uiWrap);
    expect(resolveEditorAdapter(innerInput)).toBeNull();
    uiWrap.remove();
  });

  it('writes to textarea via native setter and dispatches input + change events', () => {
    const textarea = document.createElement('textarea');
    document.body.appendChild(textarea);

    const onInput = vi.fn();
    const onChange = vi.fn();
    textarea.addEventListener('input', onInput);
    textarea.addEventListener('change', onChange);

    const adapter = resolveEditorAdapter(textarea);
    expect(adapter?.kind).toBe('native');

    const res = adapter!.writeText('Hello world');
    expect(res.ok).toBe(true);
    expect(adapter!.readText()).toBe('Hello world');
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    textarea.remove();
  });

  it('supports contenteditable="true" and contenteditable="plaintext-only"', () => {
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'plaintext-only');
    const childSpan = document.createElement('span');
    editor.appendChild(childSpan);
    document.body.appendChild(editor);

    const adapter = resolveEditorAdapter(childSpan);
    expect(adapter?.kind).toBe('contenteditable');
    expect(adapter?.element).toBe(editor);

    const writeRes = adapter!.writeText('Synced content');
    expect(writeRes.ok).toBe(true);
    expect(adapter!.readText()).toBe('Synced content');

    editor.remove();
  });

  it('normalizes NBSP and zero-width characters when comparing rich editor content', () => {
    expect(normalizeForCompare('Hello\u00A0world\u200B\n')).toBe('Hello world');
  });

  it('updates ProseMirror-like single <p> contenteditable cleanly', () => {
    const editor = document.createElement('div');
    editor.className = 'ProseMirror';
    editor.setAttribute('contenteditable', 'true');
    const p = document.createElement('p');
    p.textContent = '你好';
    editor.appendChild(p);
    document.body.appendChild(editor);

    const adapter = resolveEditorAdapter(p);
    expect(adapter?.kind).toBe('contenteditable');
    expect(adapter?.element).toBe(editor);

    const res = adapter!.writeText('Hello');
    expect(res.ok).toBe(true);
    expect(adapter!.readText()).toBe('Hello');

    editor.remove();
  });

  it('discovers focused inputs inside open Shadow DOMs via getDeepActiveElement and composedPath', () => {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowTextarea = document.createElement('textarea');
    shadow.appendChild(shadowTextarea);
    document.body.appendChild(host);

    shadowTextarea.focus();
    expect(getDeepActiveElement()).toBe(shadowTextarea);
    expect(resolveEditorAdapter(getDeepActiveElement())?.kind).toBe('native');

    const fakeEvent = {
      target: host,
      composedPath: () => [shadowTextarea, shadow, host, document.body],
    } as unknown as Event;
    expect(getEventTargetElement(fakeEvent)).toBe(shadowTextarea);

    host.remove();
  });
});
