import { describe, expect, it } from 'vitest';
import { formatHotkey, matchesHotkey } from '@/core/hotkey';

describe('hotkey', () => {
  it('matches physical event.code regardless of macOS Option dead-key output', () => {
    const binding = { code: 'KeyT', alt: true, ctrl: false, shift: false, meta: false };
    const macEvent = {
      code: 'KeyT',
      key: '†',
      altKey: true,
      ctrlKey: false,
      shiftKey: false,
      metaKey: false,
    };
    expect(matchesHotkey(macEvent, binding)).toBe(true);
  });

  it('requires exact modifier flags', () => {
    const binding = { code: 'Enter', alt: true, ctrl: false, shift: false, meta: false };
    expect(
      matchesHotkey(
        { code: 'Enter', altKey: true, ctrlKey: false, shiftKey: true, metaKey: false },
        binding,
      ),
    ).toBe(false);
    expect(
      matchesHotkey(
        { code: 'Enter', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
        binding,
      ),
    ).toBe(true);
    expect(
      matchesHotkey(
        { code: 'NumpadEnter', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false },
        binding,
      ),
    ).toBe(true);
  });

  it('formats hotkey for macOS and Windows/Linux', () => {
    const binding = { code: 'Enter', alt: true, ctrl: false, shift: false, meta: false };
    expect(formatHotkey(binding, true)).toBe('⌥ Enter');
    expect(formatHotkey(binding, false)).toBe('Alt + Enter');
  });
});
