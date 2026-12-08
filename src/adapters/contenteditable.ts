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

function selectContents(el: HTMLElement, collapseToEnd = false): void {
  const selection = el.ownerDocument.defaultView?.getSelection() ?? window.getSelection();
  if (!selection) return;
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  if (collapseToEnd) range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function moveCaretToEnd(el: HTMLElement): void {
  try {
    selectContents(el, true);
  } catch {
    // Some editors manage their own selection.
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
      typeof this.element.innerText === 'string'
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
    const expected = text.replace(/\r\n/g, '\n');
    el.focus();

    // Rich editors differ in which native editing operations they accept.
    const nativeInsert = () => doc.execCommand('insertText', false, expected);
    const attempts = [
      () => {
        if (!el.contains(doc.activeElement) || !doc.execCommand) return false;
        doc.execCommand('selectAll', false);
        nativeInsert();
        return true;
      },
      () => {
        selectContents(el);
        if (!doc.execCommand) return false;
        nativeInsert();
        return true;
      },
      () => {
        if (typeof DataTransfer === 'undefined' || typeof ClipboardEvent === 'undefined') return false;
        selectContents(el);
        const clipboardData = new DataTransfer();
        clipboardData.setData('text/plain', expected);
        el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
        return true;
      },
    ];
    for (const attempt of attempts) {
      try {
        if (attempt() && this.matchesExpected(expected)) {
          moveCaretToEnd(el);
          return { ok: true };
        }
      } catch {
        // Try the next editing operation.
      }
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
