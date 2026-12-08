import { describe, expect, it } from 'vitest';
import {
  diffParagraphChunks,
  reassembleParagraphs,
  splitParagraphs,
} from '@/core/chunk-diff';

describe('chunk-diff', () => {
  it('splits and reassembles paragraphs preserving exact separators', () => {
    const raw = '第一段\n\n第二段\n第三段';
    const tokens = splitParagraphs(raw);
    expect(tokens).toEqual([
      { text: '第一段', separatorAfter: '\n\n' },
      { text: '第二段', separatorAfter: '\n' },
      { text: '第三段', separatorAfter: '' },
    ]);
    expect(reassembleParagraphs(tokens)).toBe(raw);
  });

  it('reuses unchanged paragraph translations and marks only edited ones dirty', () => {
    const prevPairs = [
      { source: '你好，张经理：', translated: 'Hi Manager Zhang,' },
      { source: '附件是本周进度汇报。', translated: 'Attached is this week progress report.' },
      { source: '谢谢！', translated: 'Thanks!' },
    ];
    const nextSource = '你好，张经理：\n\n附件是更新后的进度汇报。\n谢谢！';
    const segments = diffParagraphChunks(prevPairs, nextSource);

    expect(segments).toHaveLength(3);
    expect(segments[0]?.dirty).toBe(false);
    expect(segments[0]?.cachedTranslation).toBe('Hi Manager Zhang,');
    expect(segments[1]?.dirty).toBe(true);
    expect(segments[1]?.cachedTranslation).toBeNull();
    expect(segments[2]?.dirty).toBe(false);
    expect(segments[2]?.cachedTranslation).toBe('Thanks!');
  });
});
