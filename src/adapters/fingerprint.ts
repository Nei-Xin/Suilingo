function legacyFingerprint(el: HTMLElement): string {
  const pageKey =
    typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'unknown';

  const stableAttrs = [
    el.id ? `id=${el.id}` : '',
    el.getAttribute('name') ? `name=${el.getAttribute('name')}` : '',
    el.getAttribute('data-testid') ? `testid=${el.getAttribute('data-testid')}` : '',
    el.getAttribute('aria-label') ? `aria=${el.getAttribute('aria-label')}` : '',
    el.getAttribute('placeholder') ? `ph=${el.getAttribute('placeholder')?.slice(0, 32)}` : '',
  ].filter(Boolean);

  if (stableAttrs.length > 0) {
    return `${pageKey}::${el.tagName.toLowerCase()}::${stableAttrs.join('|')}`;
  }

  // Fallback short structural DOM path
  const segments: string[] = [];
  let current: HTMLElement | null = el;
  for (let depth = 0; depth < 4 && current && current !== document.body; depth++) {
    const parent: HTMLElement | null = current.parentElement;
    if (!parent) break;
    const currentTag = current.tagName;
    const siblings = Array.from(parent.children).filter(
      (c) => c.tagName === currentTag,
    );
    const idx = siblings.indexOf(current);
    segments.unshift(`${current.tagName.toLowerCase()}[${idx}]`);
    current = parent;
  }

  return `${pageKey}::path=${segments.join('>')}`;
}

const ambiguousKeys = new WeakMap<Document, Set<string>>();

const instanceKeys = new WeakMap<HTMLElement, string>();
function temporaryKey(el: HTMLElement): string {
  let key = instanceKeys.get(el);
  if (!key) {
    const bytes = crypto.getRandomValues(new Uint32Array(4));
    key = `field-instance:${Array.from(bytes).join('-')}`;
    instanceKeys.set(el, key);
  }
  return key;
}

export function computeFieldFingerprint(el: HTMLElement): string {
  const doc = el.ownerDocument;
  const root = el.getRootNode();
  const scope = el.closest('[data-draft-id], [data-thread-id]') ??
    el.closest('form[id], [role="dialog"][id], dialog[id]') ?? el.closest('[role="dialog"], dialog');
  const scopeId = scope?.getAttribute('data-draft-id') || scope?.getAttribute('data-thread-id') || scope?.id;
  // Unnamed dialogs can be recycled for a different message. A DOM position is not a draft identity.
  if (!el.id && scope?.matches('dialog, [role="dialog"]') && !scopeId) return temporaryKey(el);
  if (root instanceof ShadowRoot && !root.host.id) return temporaryKey(el);
  const route = doc.location.search + doc.location.hash;
  const prefix = [route, root instanceof ShadowRoot ? root.host.id : '', scopeId].filter(Boolean);
  const base = legacyFingerprint(el);
  const key = prefix.length ? JSON.stringify([base, ...prefix]) : base;
  let blocked = ambiguousKeys.get(doc);
  if (!blocked) {
    blocked = new Set();
    ambiguousKeys.set(doc, blocked);
  }
  if (blocked.has(key)) return temporaryKey(el);
  const container = scopeId ? scope! : root as Document | ShadowRoot;
  const peers = container.querySelectorAll<HTMLElement>(
    el.matches('input, textarea') ? el.tagName : '[contenteditable]',
  );
  for (const peer of peers) {
    if (peer !== el && legacyFingerprint(peer) === base) {
      blocked.add(key);
      return temporaryKey(el);
    }
  }
  return key;
}
