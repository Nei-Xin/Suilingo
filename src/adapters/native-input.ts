import { computeFieldFingerprint } from './fingerprint';
import type { EditorAdapter, WriteResult } from './types';

function getNativeValueSetter(el: HTMLInputElement | HTMLTextAreaElement) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  return Object.getOwnPropertyDescriptor(proto, 'value')?.set;
}

export class NativeInputAdapter implements EditorAdapter {
  readonly kind = 'native' as const;
  readonly element: HTMLInputElement | HTMLTextAreaElement;

  constructor(element: HTMLInputElement | HTMLTextAreaElement) {
    this.element = element;
  }

  readText(): string {
    return this.element.value.replace(/\r\n/g, '\n');
  }

  writeText(text: string): WriteResult {
    const el = this.element;
    el.focus();

    const setter = getNativeValueSetter(el);
    if (setter) {
      setter.call(el, text);
    } else {
      el.value = text;
    }

    try {
      el.setSelectionRange(text.length, text.length);
    } catch {
      // some input types don't support setSelectionRange
    }

    const inputEvent =
      typeof InputEvent !== 'undefined'
        ? new InputEvent('input', {
            bubbles: true,
            cancelable: false,
            inputType: 'insertReplacementText',
            data: text,
          })
        : new Event('input', { bubbles: true });
    el.dispatchEvent(inputEvent);
    el.dispatchEvent(new Event('change', { bubbles: true }));

    return { ok: this.readText() === text.replace(/\r\n/g, '\n') };
  }

  getAnchorRect(): DOMRect {
    return this.element.getBoundingClientRect();
  }

  getFingerprint(): string {
    return computeFieldFingerprint(this.element);
  }
}
