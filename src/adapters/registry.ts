import { ContentEditableAdapter } from './contenteditable';
import { NativeInputAdapter } from './native-input';
import { isSensitiveOrUnsupportedElement } from './sensitivity';
import type { EditorAdapter } from './types';

export function getDeepActiveElement(
  root: Document | ShadowRoot = document,
): HTMLElement | null {
  let current: Element | null = root.activeElement;
  for (let depth = 0; depth < 10 && current; depth++) {
    if (current instanceof HTMLIFrameElement) {
      try {
        const inner = current.contentDocument?.activeElement;
        if (inner && inner !== current) {
          current = inner;
          continue;
        }
      } catch {
        // cross-origin iframe
      }
      break;
    }

    const shadowActive = current.shadowRoot?.activeElement;
    if (shadowActive && shadowActive !== current) {
      current = shadowActive;
      continue;
    }
    break;
  }
  return current instanceof HTMLElement ? current : null;
}

export function getEventTargetElement(event: Event): HTMLElement | null {
  const pathTarget = typeof event.composedPath === 'function' ? event.composedPath()[0] : undefined;
  const candidate = pathTarget ?? event.target;
  if (candidate instanceof HTMLElement) return candidate;
  if (candidate instanceof Node && candidate.parentElement) return candidate.parentElement;
  return null;
}

function findRootContentEditable(el: HTMLElement): HTMLElement | null {
  if (el.ownerDocument?.designMode === 'on' && el.ownerDocument.body) {
    return el.ownerDocument.body;
  }

  let current: HTMLElement | null = el;
  let root: HTMLElement | null = null;

  while (current) {
    const attr = current.getAttribute('contenteditable')?.toLowerCase() ?? null;
    if (attr === 'false') {
      return root;
    }
    const isCE =
      attr === '' ||
      attr === 'true' ||
      attr === 'plaintext-only' ||
      current.isContentEditable;
    if (isCE) {
      root = current;
    } else if (root) {
      break;
    }
    current = current.parentElement;
  }

  return root;
}

export function resolveEditorAdapter(target: EventTarget | null): EditorAdapter | null {
  let el: HTMLElement | null = null;
  if (target instanceof HTMLElement) {
    el = target;
  } else if (target instanceof Node && target.parentElement) {
    el = target.parentElement;
  }
  if (!el) return null;

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (isSensitiveOrUnsupportedElement(el)) return null;
    return new NativeInputAdapter(el);
  }

  const ceRoot = findRootContentEditable(el);
  if (ceRoot) {
    if (isSensitiveOrUnsupportedElement(ceRoot)) return null;
    return new ContentEditableAdapter(ceRoot);
  }

  return null;
}

export * from './types';
export * from './sensitivity';
export * from './fingerprint';
export { NativeInputAdapter } from './native-input';
export { ContentEditableAdapter } from './contenteditable';
