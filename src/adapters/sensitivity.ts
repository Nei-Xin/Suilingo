const BLOCKED_INPUT_TYPES = new Set([
  'password',
  'hidden',
  'file',
  'checkbox',
  'radio',
  'range',
  'color',
  'button',
  'submit',
  'reset',
  'image',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
]);

export function isSensitiveOrUnsupportedElement(el: HTMLElement): boolean {
  if (el.closest('[data-suilingo-ui]')) return true;

  if (el instanceof HTMLInputElement) {
    const type = (el.type || 'text').toLowerCase();
    if (BLOCKED_INPUT_TYPES.has(type)) return true;
    if (el.readOnly || el.disabled) return true;
  }

  if (el instanceof HTMLTextAreaElement) {
    if (el.readOnly || el.disabled) return true;
  }

  const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase();
  if (
    autocomplete.includes('cc-') ||
    autocomplete.includes('one-time-code') ||
    autocomplete.includes('current-password') ||
    autocomplete.includes('new-password')
  ) {
    return true;
  }

  if (el.getAttribute('aria-hidden') === 'true') return true;
  return false;
}
