export interface WriteResult {
  ok: boolean;
}

export interface EditorAdapter {
  element: HTMLElement;
  kind: 'native' | 'contenteditable';
  readText(): string;
  writeText(text: string): WriteResult;
  getAnchorRect(): DOMRect;
  getFingerprint(): string;
}
