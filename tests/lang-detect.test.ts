import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  isAlreadyTargetLanguage,
  shouldTriggerCompose,
  shouldTriggerReading,
  stripNonProse,
} from '@/core/lang-detect';

describe('lang-detect', () => {
  it('strips code blocks, inline code, urls, and mentions', () => {
    const cleaned = stripNonProse(
      '请看 `const x = 1` 和 https://example.com/a @alice ```js\nconsole.log(1)\n``` 谢谢',
    );
    expect(cleaned).toBe('请看 和 谢谢');
  });

  it('detects major scripts accurately', () => {
    expect(detectLanguage('明天下午三点开会同步进度')).toBe('zh-CN');
    expect(detectLanguage('Let us schedule a sync tomorrow afternoon')).toBe('en');
    expect(detectLanguage('明日の会議について確認したいです')).toBe('ja');
    expect(detectLanguage('내일 오후 회의 일정을 공유드립니다')).toBe('ko');
    expect(detectLanguage('Das ist eine sehr gute Idee für das Projekt')).toBe('de');
    expect(detectLanguage('Voici un résumé très détaillé de la réunion')).toBe('fr');
  });

  it('treats zh-CN and zh-TW as same family', () => {
    expect(isAlreadyTargetLanguage('这是一段中文测试', 'zh-TW')).toBe(true);
    expect(isAlreadyTargetLanguage('This is English text', 'zh-CN')).toBe(false);
  });

  it('decides compose triggering properly', () => {
    expect(shouldTriggerCompose('帮我查一下这个报错的原因', 'en')).toBe(true);
    expect(shouldTriggerCompose('Please help check this bug', 'en')).toBe(false);
    expect(shouldTriggerCompose('https://github.com/org/repo `npm test`', 'en')).toBe(false);
    expect(shouldTriggerCompose('12345', 'en')).toBe(false);
  });

  it('decides reading triggering properly', () => {
    expect(shouldTriggerReading('Deploying edge functions globally', 'zh-CN')).toBe(true);
    expect(shouldTriggerReading('全球边缘函数部署', 'zh-CN')).toBe(false);
    expect(shouldTriggerReading('   ', 'zh-CN')).toBe(false);
    expect(shouldTriggerReading('a'.repeat(5001), 'zh-CN')).toBe(false);
  });
});
