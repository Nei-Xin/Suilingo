import { computeFieldFingerprint } from './fingerprint';
import type { EditorAdapter, WriteResult } from './types';

export function normalizeEditableText(raw: string): string {
  const normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B\uFEFF]/g, '');
  if (normalized === '\n') return '';
  return normalized.replace(/\n$/, '');
}

export function normalizeForCompare(raw: string): string {
  return normalizeEditableText(raw).trim();
}

function moveCaretToEnd(el: HTMLElement): void {
  try {
    const selection = el.ownerDocument.defaultView?.getSelection() ?? window.getSelection();
    if (!selection) return;
    const range = el.ownerDocument.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch {
    // ignore
  }
}

export class ContentEditableAdapter implements EditorAdapter {
  readonly kind = 'contenteditable' as const;
  readonly element: HTMLElement;

  constructor(element: HTMLElement) {
    this.element = element;
  }

  readText(): string {
    const raw =
      typeof this.element.innerText === 'string' && this.element.innerText !== undefined
        ? this.element.innerText
        : (this.element.textContent ?? '');
    return normalizeEditableText(raw);
  }

  private matchesExpected(expected: string): boolean {
    return normalizeForCompare(this.readText()) === normalizeForCompare(expected);
  }

  writeText(text: string): WriteResult {
    const el = this.element;
    const doc = el.ownerDocument;
    const win = doc.defaultView ?? window;
    const expected = text.replace(/\r\n/g, '\n');
    el.focus();

    // Strategy 1: Native selectAll inside editor + execCommand('insertText') — ideal for ProseMirror/ChatGPT
    try {
      if (typeof doc.execCommand === 'function') {
        const active = doc.activeElement;
        if (active === el || (active && el.contains(active))) {
          doc.execCommand('selectAll', false);
          doc.execCommand('insertText', false, expected);
          if (this.matchesExpected(expected)) {
            moveCaretToEnd(el);
            return { ok: true };
          }
        }
      }
    } catch {
      // fall through
    }

    // Strategy 2: Range selectNodeContents + execCommand('insertText')
    try {
      const selection = win.getSelection();
      if (selection) {
        const range = doc.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      if (typeof doc.execCommand === 'function') {
        doc.execCommand('insertText', false, expected);
        if (this.matchesExpected(expected)) {
          moveCaretToEnd(el);
          return { ok: true };
        }
      }
    } catch {
      // fall through
    }

    // Strategy 3: Synthetic ClipboardEvent('paste')
    try {
      if (typeof DataTransfer !== 'undefined' && typeof ClipboardEvent !== 'undefined') {
        const selection = win.getSelection();
        if (selection) {
          const range = doc.createRange();
          range.selectNodeContents(el);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        const dt = new DataTransfer();
        dt.setData('text/plain', expected);
        const pasteEvt = new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        el.dispatchEvent(pasteEvt);
        if (this.matchesExpected(expected)) {
          moveCaretToEnd(el);
          return { ok: true };
        }
      }
    } catch {
      // fall through
    }

    // Strategy 4: Direct DOM update (preserving single ProseMirror <p> wrapper when possible) + InputEvent
    try {
      if (
        el.childElementCount === 1 &&
        el.firstElementChild?.tagName === 'P' &&
        !expected.includes('\n')
      ) {
        el.firstElementChild.textContent = expected;
      } else if ('innerText' in el && el.innerText !== undefined) {
        el.innerText = expected;
      } else {
        el.textContent = expected;
      }
      moveCaretToEnd(el);
      const evt =
        typeof InputEvent !== 'undefined'
          ? new InputEvent('input', {
              bubbles: true,
              inputType: 'insertReplacementText',
              data: expected,
            })
          : new Event('input', { bubbles: true });
      el.dispatchEvent(evt);
    } catch {
      return { ok: false };
    }

    return { ok: this.matchesExpected(expected) };
  }

  getAnchorRect(): DOMRect {
    return this.element.getBoundingClientRect();
  }

  getFingerprint(): string {
    return computeFieldFingerprint(this.element);
  }
}
