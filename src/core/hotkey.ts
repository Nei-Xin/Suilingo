import type { HotkeyBinding } from '@/shared/types';

export type KeyEventLike = Pick<
  KeyboardEvent,
  'code' | 'altKey' | 'ctrlKey' | 'shiftKey' | 'metaKey'
>;

const MODIFIER_CODES = new Set([
  'AltLeft',
  'AltRight',
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'MetaLeft',
  'MetaRight',
]);

export function matchesHotkey(event: KeyEventLike, binding: HotkeyBinding): boolean {
  const codeMatches =
    binding.code === 'Enter'
      ? event.code === 'Enter' || event.code === 'NumpadEnter'
      : event.code === binding.code;
  return (
    codeMatches &&
    event.altKey === binding.alt &&
    event.ctrlKey === binding.ctrl &&
    event.shiftKey === binding.shift &&
    event.metaKey === binding.meta
  );
}

function formatCodeLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Enter' || code === 'NumpadEnter') return 'Enter';
  if (code === 'Space') return 'Space';
  return code;
}

export function detectIsMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function formatHotkey(binding: HotkeyBinding, isMac = detectIsMac()): string {
  const parts: string[] = [];
  if (isMac) {
    if (binding.ctrl) parts.push('⌃');
    if (binding.alt) parts.push('⌥');
    if (binding.shift) parts.push('⇧');
    if (binding.meta) parts.push('⌘');
    parts.push(formatCodeLabel(binding.code));
    return parts.join(' ');
  }

  if (binding.ctrl) parts.push('Ctrl');
  if (binding.alt) parts.push('Alt');
  if (binding.shift) parts.push('Shift');
  if (binding.meta) parts.push('Win');
  parts.push(formatCodeLabel(binding.code));
  return parts.join(' + ');
}

export function bindingFromKeyboardEvent(event: KeyboardEvent): HotkeyBinding | null {
  if (!event.code || MODIFIER_CODES.has(event.code)) return null;
  if (!event.altKey && !event.ctrlKey && !event.metaKey) return null;
  return {
    code: event.code,
    alt: event.altKey,
    ctrl: event.ctrlKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  };
}
