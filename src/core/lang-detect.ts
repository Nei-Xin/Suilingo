import type { LanguageCode } from '@/shared/types';

export function stripNonProse(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, ' ')
    .replace(/@[\w.-]+/g, ' ')
    .replace(/[\d\p{P}\p{S}\s]+/gu, ' ')
    .trim();
}

export function detectLanguage(text: string): LanguageCode | 'unknown' {
  const prose = stripNonProse(text);
  if (!prose) return 'unknown';

  const hanCount = (prose.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/g) ?? []).length;
  const kanaCount = (prose.match(/[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/g) ?? []).length;
  const hangulCount = (prose.match(/[\uAC00-\uD7AF\u1100-\u11FF]/g) ?? []).length;
  const cyrillicCount = (prose.match(/[\u0400-\u04FF]/g) ?? []).length;
  const arabicCount = (prose.match(/[\u0600-\u06FF]/g) ?? []).length;
  const latinCount = (prose.match(/[A-Za-z\u00C0-\u024F]/g) ?? []).length;

  const total = hanCount + kanaCount + hangulCount + cyrillicCount + arabicCount + latinCount;
  if (total === 0) return 'unknown';

  if (kanaCount > 0 && kanaCount + hanCount >= total * 0.35) {
    return 'ja';
  }
  if (hangulCount >= Math.max(1, total * 0.25)) {
    return 'ko';
  }
  if (hanCount >= Math.max(1, total * 0.25)) {
    return 'zh-CN';
  }
  if (cyrillicCount >= Math.max(2, total * 0.4)) {
    return 'ru';
  }
  if (arabicCount >= Math.max(2, total * 0.4)) {
    return 'ar';
  }
  if (latinCount >= Math.max(2, total * 0.5)) {
    if (/[äöüßÄÖÜ]/.test(prose)) return 'de';
    if (/[ñ¿¡]/.test(prose)) return 'es';
    if (/[ãõÃÕ]/.test(prose)) return 'pt';
    if (/[àâçéèêëîïôùûüÿœæ]/i.test(prose)) return 'fr';
    return 'en';
  }

  return 'unknown';
}

export function isSameLanguageFamily(
  detected: LanguageCode | 'unknown',
  target: LanguageCode,
): boolean {
  if (detected === 'unknown') return false;
  if (
    (detected === 'zh-CN' || detected === 'zh-TW') &&
    (target === 'zh-CN' || target === 'zh-TW')
  ) {
    return true;
  }
  return detected === target;
}

export function isAlreadyTargetLanguage(text: string, targetLang: LanguageCode): boolean {
  const detected = detectLanguage(text);
  return isSameLanguageFamily(detected, targetLang);
}

export function shouldTriggerCompose(text: string, targetLang: LanguageCode): boolean {
  const prose = stripNonProse(text);
  if (!prose) return false;

  const hasCjkOrScript =
    /[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF\u0400-\u04FF\u0600-\u06FF]/.test(prose);
  if (!hasCjkOrScript && prose.replace(/\s+/g, '').length < 2) {
    return false;
  }

  return !isAlreadyTargetLanguage(text, targetLang);
}

export function shouldTriggerReading(text: string, targetLang: LanguageCode): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 5000) return false;
  const prose = stripNonProse(trimmed);
  if (!prose) return false;
  return !isAlreadyTargetLanguage(trimmed, targetLang);
}
