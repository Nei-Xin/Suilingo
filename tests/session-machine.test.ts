import { describe, expect, it } from 'vitest';
import { ComposeSessionMachine } from '@/core/session-machine';

describe('ComposeSessionMachine', () => {
  it('drops stale target text when saving and restoring a changed source', () => {
    const machine = new ComposeSessionMachine();
    const first = machine.onToggleHotkey('你好', 'en');
    machine.onTranslateDone(first.state.revisionId, 'Hello', { autoFill: false });
    machine.onToggleHotkey('Hello', 'en');
    const { state: draft } = machine.onUserInput('明天见', {
      targetLang: 'en', isComposing: false, autoTranslate: false,
    });
    expect(draft.translatedText).toBe('');
    const restored = new ComposeSessionMachine();
    restored.onRestoreDraft(draft);
    expect(restored.onToggleHotkey('明天见', 'en').commands).toContainEqual({
      type: 'START_TRANSLATE', text: '明天见', revisionId: 2,
    });
  });

  it('stays completely silent while typing when autoTranslate is false and translates on single hotkey', () => {
    const machine = new ComposeSessionMachine();
    const typing = machine.onUserInput('明天下午三点开会', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: false,
    });

    expect(typing.state.status).toBe('idle');
    expect(typing.commands.some((c) => c.type === 'SCHEDULE_DEBOUNCE')).toBe(false);
    expect(typing.commands.some((c) => c.type === 'START_TRANSLATE')).toBe(false);

    // First hotkey press: translate immediately and mark pendingSwitch
    const firstPress = machine.onToggleHotkey('明天下午三点开会', 'en');
    expect(firstPress.state.status).toBe('translating');
    expect(firstPress.state.pendingSwitch).toBe(true);
    const rev = firstPress.state.revisionId;
    expect(firstPress.commands).toContainEqual({
      type: 'START_TRANSLATE',
      revisionId: rev,
      text: '明天下午三点开会',
    });

    const done = machine.onTranslateDone(rev, 'Meeting tomorrow at 3 PM.', {
      autoFill: false,
    });
    expect(done.state.viewMode).toBe('target');
    expect(done.commands).toContainEqual({
      type: 'WRITE_EDITOR',
      text: 'Meeting tomorrow at 3 PM.',
      targetMode: 'target',
    });

    // Second hotkey press: restore original immediately (0 API calls)
    const secondPress = machine.onToggleHotkey('Meeting tomorrow at 3 PM.', 'en');
    expect(secondPress.state.viewMode).toBe('source');
    expect(secondPress.commands).toEqual([
      { type: 'CLEAR_TIMERS' },
      { type: 'WRITE_EDITOR', text: '明天下午三点开会', targetMode: 'source' },
      { type: 'SAVE_DRAFT' },
    ]);

    // Third hotkey press without editing source: restore cached translation immediately (0 API calls)
    const thirdPress = machine.onToggleHotkey('明天下午三点开会', 'en');
    expect(thirdPress.state.viewMode).toBe('target');
    expect(thirdPress.commands).toEqual([
      { type: 'CLEAR_TIMERS' },
      { type: 'WRITE_EDITOR', text: 'Meeting tomorrow at 3 PM.', targetMode: 'target' },
      { type: 'SAVE_DRAFT' },
    ]);
  });

  it('freezes timers during IME composition and starts debounce on compositionend when autoTranslate is true', () => {
    const machine = new ComposeSessionMachine();
    const res1 = machine.onUserInput('nihao', {
      isComposing: true,
      targetLang: 'en',
      autoTranslate: true,
    });
    expect(res1.commands).toEqual([{ type: 'CLEAR_TIMERS' }]);
    expect(res1.state.status).toBe('idle');

    const res2 = machine.onCompositionEnd('你好，帮我看一下这个 PR', {
      targetLang: 'en',
      autoTranslate: true,
    });
    expect(res2.state.status).toBe('debouncing');
    expect(res2.commands.some((c) => c.type === 'SCHEDULE_DEBOUNCE')).toBe(true);
  });

  it('automatically translates a continuation after IME commit and keeps line breaks', () => {
    const machine = new ComposeSessionMachine();
    const first = machine.onToggleHotkey('你好', 'en');
    machine.onTranslateDone(first.state.revisionId, 'Hello!', { autoFill: true });
    const options = { targetLang: 'en', autoTranslate: true } as const;
    machine.onUserInput('Hello，hao', { ...options, isComposing: true });
    expect(machine.getState().viewMode).toBe('target');
    const edit = machine.onCompositionEnd('Hello，\n好像解决了', options);
    expect(edit.state.sourceText).toBe('你好，\n好像解决了');
    const rev = edit.state.revisionId;
    expect(edit.commands).toContainEqual({ type: 'SCHEDULE_DEBOUNCE', revisionId: rev });
    expect(machine.onDebounceElapsed(rev).commands).toContainEqual({
      type: 'START_TRANSLATE', revisionId: rev, text: '你好，\n好像解决了',
    });
    machine.onTranslateDone(rev, 'Hello,\nit seems fixed.', { autoFill: true });
    expect(machine.onAutoFillElapsed(rev).commands).toContainEqual({
      type: 'WRITE_EDITOR', text: 'Hello,\nit seems fixed.', targetMode: 'target',
    });
  });

  it.each([
    ['你好！', 'Hello!', 'Hello!看起来不错', '你好！看起来不错'],
    ['你好！', 'Hello!', 'Hello，\n看起来不错', '你好，\n看起来不错'],
    ['你好', 'Hello', 'Hello看起来不错', '你好看起来不错'],
    ['你好', 'Hello!', 'Hello!，看起来不错', '你好，看起来不错'],
  ])('merges the punctuation in %s and %s when editing to %s', (source, translation, edit, expected) => {
    const machine = new ComposeSessionMachine();
    const first = machine.onToggleHotkey(source, 'en');
    machine.onTranslateDone(first.state.revisionId, translation, { autoFill: false });
    expect(machine.onToggleHotkey(edit, 'en').state.sourceText).toBe(expected);
  });

  it('toggles smoothly between source and translation when debounce already finished', () => {
    const machine = new ComposeSessionMachine();
    const input = machine.onUserInput('请帮我确认会议时间', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: true,
    });
    const rev = input.state.revisionId;

    const debounced = machine.onDebounceElapsed(rev);
    expect(debounced.state.status).toBe('translating');

    const done = machine.onTranslateDone(rev, 'Please help confirm the meeting time.', {
      autoFill: false,
    });
    expect(done.state.status).toBe('ready');
    expect(done.state.viewMode).toBe('source');

    // First hotkey press: source -> target
    const toTarget = machine.onToggleHotkey('请帮我确认会议时间', 'en');
    expect(toTarget.state.viewMode).toBe('target');
    expect(toTarget.commands).toContainEqual({
      type: 'WRITE_EDITOR',
      text: 'Please help confirm the meeting time.',
      targetMode: 'target',
    });

    // Second hotkey press: target -> source
    const backToSource = machine.onToggleHotkey('Please help confirm the meeting time.', 'en');
    expect(backToSource.state.viewMode).toBe('source');
    expect(backToSource.commands).toContainEqual({
      type: 'WRITE_EDITOR',
      text: '请帮我确认会议时间',
      targetMode: 'source',
    });
  });

  it('queues pendingSwitch when hotkey is pressed while debouncing', () => {
    const machine = new ComposeSessionMachine();
    const input = machine.onUserInput('明天下午三点见', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: true,
    });
    const rev = input.state.revisionId;

    const earlyToggle = machine.onToggleHotkey('明天下午三点见', 'en');
    expect(earlyToggle.state.pendingSwitch).toBe(true);
    expect(earlyToggle.state.status).toBe('translating');
    expect(earlyToggle.commands).toContainEqual({
      type: 'START_TRANSLATE',
      revisionId: rev,
      text: '明天下午三点见',
    });

    const done = machine.onTranslateDone(rev, 'See you tomorrow at 3 PM.', {
      autoFill: false,
    });
    expect(done.state.viewMode).toBe('target');
    expect(done.state.pendingSwitch).toBe(false);
    expect(done.commands).toContainEqual({
      type: 'WRITE_EDITOR',
      text: 'See you tomorrow at 3 PM.',
      targetMode: 'target',
    });
  });

  it('preserves manual target edits across toggle unless source text is modified', () => {
    const machine = new ComposeSessionMachine();
    const input = machine.onUserInput('感谢你的反馈', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: true,
    });
    machine.onDebounceElapsed(input.state.revisionId);
    machine.onTranslateDone(input.state.revisionId, 'Thanks for your feedback.', {
      autoFill: false,
    });

    // Switch to target and tweak wording manually
    machine.onToggleHotkey('感谢你的反馈', 'en');
    const backToSource = machine.onToggleHotkey('Thank you so much for your feedback!', 'en');
    expect(backToSource.state.manualTargetText).toBe('Thank you so much for your feedback!');

    const backToTarget = machine.onToggleHotkey('感谢你的反馈', 'en');
    expect(backToTarget.commands).toContainEqual({
      type: 'WRITE_EDITOR',
      text: 'Thank you so much for your feedback!',
      targetMode: 'target',
    });

    // Now edit Chinese -> should re-translate on hotkey instead of reusing stale manualTargetText
    machine.onToggleHotkey('Thank you so much for your feedback!', 'en');
    const applyNew = machine.onToggleHotkey('非常感谢你的宝贵建议', 'en');
    expect(applyNew.state.status).toBe('translating');
    expect(applyNew.commands.some((c) => c.type === 'START_TRANSLATE')).toBe(true);
  });

  it('handles auto-fill scheduling and rejects stale revision responses', () => {
    const machine = new ComposeSessionMachine();
    const first = machine.onUserInput('第一版中文', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: true,
    });
    const rev1 = first.state.revisionId;
    machine.onDebounceElapsed(rev1);

    const second = machine.onUserInput('第二版中文更新', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: true,
    });
    const rev2 = second.state.revisionId;

    const stale = machine.onTranslateDone(rev1, 'First version', { autoFill: true });
    expect(stale.commands).toEqual([]);
    expect(machine.getState().translatedText).toBe('');

    machine.onDebounceElapsed(rev2);
    const done2 = machine.onTranslateDone(rev2, 'Second version update', { autoFill: true });
    expect(done2.commands).toContainEqual({ type: 'SCHEDULE_AUTOFILL', revisionId: rev2 });

    const autoFilled = machine.onAutoFillElapsed(rev2);
    expect(autoFilled.state.viewMode).toBe('target');
    expect(autoFilled.commands).toContainEqual({
      type: 'WRITE_EDITOR',
      text: 'Second version update',
      targetMode: 'target',
    });
  });

  it('archives history and resets to source mode when editor is cleared after sending', () => {
    const machine = new ComposeSessionMachine();
    const r = machine.onUserInput('已收到，马上处理', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: false,
    });
    const toggled = machine.onToggleHotkey('已收到，马上处理', 'en');
    machine.onTranslateDone(toggled.state.revisionId, 'Received, handling it right away.', {
      autoFill: false,
    });

    const cleared = machine.onUserInput('', {
      isComposing: false,
      targetLang: 'en',
      autoTranslate: false,
    });
    expect(r.state.sourceText).toBe('已收到，马上处理');
    expect(cleared.state.viewMode).toBe('source');
    expect(cleared.state.status).toBe('idle');
    expect(cleared.state.history).toHaveLength(1);
    expect(cleared.state.history[0]?.sourceText).toBe('已收到，马上处理');
    expect(cleared.commands).toContainEqual({ type: 'CLEAR_DRAFT' });
  });
});
