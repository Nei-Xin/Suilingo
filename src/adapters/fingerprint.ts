export function computeFieldFingerprint(el: HTMLElement): string {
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
