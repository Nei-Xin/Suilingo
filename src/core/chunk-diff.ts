export interface ParagraphToken {
  text: string;
  separatorAfter: string;
}

export interface ParagraphPair {
  source: string;
  translated: string;
}

export interface DiffSegment {
  index: number;
  source: string;
  separatorAfter: string;
  cachedTranslation: string | null;
  dirty: boolean;
}

export function splitParagraphs(text: string): ParagraphToken[] {
  if (text.length === 0) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const tokens: ParagraphToken[] = [];
  const regex = /\n+/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(normalized)) !== null) {
    tokens.push({
      text: normalized.slice(lastIndex, match.index),
      separatorAfter: match[0],
    });
    lastIndex = match.index + match[0].length;
  }

  tokens.push({
    text: normalized.slice(lastIndex),
    separatorAfter: '',
  });

  return tokens;
}

export function diffParagraphChunks(
  prevPairs: ParagraphPair[],
  nextSource: string,
): DiffSegment[] {
  const tokens = splitParagraphs(nextSource);
  const lookup = new Map<string, string[]>();

  for (const pair of prevPairs) {
    if (!pair.source.trim() || !pair.translated.trim()) continue;
    const queue = lookup.get(pair.source);
    if (queue) {
      queue.push(pair.translated);
    } else {
      lookup.set(pair.source, [pair.translated]);
    }
  }

  return tokens.map((token, index) => {
    if (!token.text.trim()) {
      return {
        index,
        source: token.text,
        separatorAfter: token.separatorAfter,
        cachedTranslation: token.text,
        dirty: false,
      };
    }

    const queue = lookup.get(token.text);
    const hit = queue && queue.length > 0 ? queue.shift()! : null;
    return {
      index,
      source: token.text,
      separatorAfter: token.separatorAfter,
      cachedTranslation: hit,
      dirty: hit === null,
    };
  });
}

export function reassembleParagraphs(segments: ParagraphToken[]): string {
  return segments.map((seg) => `${seg.text}${seg.separatorAfter}`).join('');
}
