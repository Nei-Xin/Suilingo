import type { LanguageCode, TranslateErrorCode } from '@/shared/types';
import { shouldTriggerCompose } from './lang-detect';

interface TranslationPair {
  sourceText: string;
  translatedText: string;
}

export interface DraftSnapshot extends TranslationPair {
  timestamp: number;
}

export interface SessionState extends TranslationPair {
  viewMode: 'source' | 'target';
  status: 'idle' | 'debouncing' | 'translating' | 'ready' | 'error';
  pendingSwitch: boolean;
  revisionId: number;
  errorMessage: string | null;
  errorCode: TranslateErrorCode | null;
  history: DraftSnapshot[];
}

export type SessionCommand =
  | { type: 'CLEAR_TIMERS' }
  | { type: 'SCHEDULE_DEBOUNCE'; revisionId: number }
  | { type: 'SCHEDULE_AUTOFILL'; revisionId: number }
  | { type: 'START_TRANSLATE'; revisionId: number; text: string; bypassCache?: boolean }
  | { type: 'CANCEL_TRANSLATE' }
  | { type: 'WRITE_EDITOR'; text: string; targetMode: 'source' | 'target' }
  | { type: 'SAVE_DRAFT' }
  | { type: 'CLEAR_DRAFT' };

export interface MachineResult {
  state: SessionState;
  commands: SessionCommand[];
}

const MAX_HISTORY = 10;
const TRAILING_SENTENCE_PUNCTUATION = /[\p{Terminal_Punctuation}…]+$/u;
const LEADING_SENTENCE_PUNCTUATION = /^[\p{Terminal_Punctuation}…]/u;

export function createInitialSessionState(): SessionState {
  return {
    viewMode: 'source',
    status: 'idle',
    sourceText: '',
    translatedText: '',
    pendingSwitch: false,
    revisionId: 0,
    errorMessage: null,
    errorCode: null,
    history: [],
  };
}

export class ComposeSessionMachine {
  private state: SessionState;
  // The editor can still show a translated prefix while sourceText holds the merged original.
  private editorText: string;
  // Keep the pair shown in the editor while the user types against it.
  // A streaming result only becomes this baseline when it is written.
  private displayedTarget: (TranslationPair & { status: 'ready' | 'idle' }) | null = null;

  constructor(initial?: SessionState) {
    this.state = initial ? { ...initial } : createInitialSessionState();
    this.editorText = this.state.viewMode === 'target' ? this.state.translatedText : this.state.sourceText;
    if (initial?.viewMode === 'target') {
      this.displayedTarget = {
        sourceText: initial.sourceText,
        translatedText: initial.translatedText,
        status: initial.status === 'ready' ? 'ready' : 'idle',
      };
    }
  }

  getState(): SessionState {
    return this.state;
  }

  private result(...commands: SessionCommand[]): MachineResult {
    return { state: this.state, commands };
  }

  private pushHistory(state: SessionState): DraftSnapshot[] {
    if (!state.sourceText.trim() && !state.translatedText.trim()) {
      return state.history;
    }
    const entry: DraftSnapshot = {
      sourceText: state.sourceText,
      translatedText: state.translatedText,
      timestamp: Date.now(),
    };
    const next = [entry, ...state.history];
    return next.slice(0, MAX_HISTORY);
  }

  onUserInput(
    text: string,
    opts: { isComposing: boolean; targetLang: LanguageCode; autoTranslate?: boolean },
  ): MachineResult {
    if (opts.isComposing) {
      return this.result({ type: 'CLEAR_TIMERS' });
    }

    if (!text.trim()) {
      this.editorText = text;
      this.displayedTarget = null;
      this.state = {
        ...createInitialSessionState(),
        revisionId: this.state.revisionId + 1,
        history: this.pushHistory(this.state),
      };
      return this.result({ type: 'CLEAR_TIMERS' }, { type: 'CANCEL_TRANSLATE' }, { type: 'CLEAR_DRAFT' });
    }

    if (text === this.editorText) return this.result();
    this.editorText = text;
    if (text === this.displayedTarget?.translatedText) {
      // Undoing an edit can bring the exact displayed translation back.
      this.state = {
        ...createInitialSessionState(),
        ...this.displayedTarget,
        viewMode: 'target',
        revisionId: this.state.revisionId + 1,
        history: this.state.history,
      };
      return this.result({ type: 'CLEAR_TIMERS' }, { type: 'CANCEL_TRANSLATE' }, { type: 'SAVE_DRAFT' });
    }

    const sourceText = this.getContinuedSource(text, opts.targetLang) ?? text;
    const schedule = (opts.autoTranslate ?? true) && shouldTriggerCompose(sourceText, opts.targetLang);
    const revisionId = this.state.revisionId + 1;
    this.state = {
      ...createInitialSessionState(),
      sourceText,
      revisionId,
      status: schedule ? 'debouncing' : 'idle',
      history: this.state.history,
    };
    const commands: SessionCommand[] = [{ type: 'CLEAR_TIMERS' }, { type: 'CANCEL_TRANSLATE' }];
    if (schedule) commands.push({ type: 'SCHEDULE_DEBOUNCE', revisionId });
    commands.push({ type: 'SAVE_DRAFT' });
    return this.result(...commands);
  }

  onCompositionEnd(
    text: string,
    opts: { targetLang: LanguageCode; autoTranslate?: boolean },
  ): MachineResult {
    return this.onUserInput(text, {
      isComposing: false,
      targetLang: opts.targetLang,
      autoTranslate: opts.autoTranslate,
    });
  }

  onDebounceElapsed(revisionId: number): MachineResult {
    if (
      revisionId !== this.state.revisionId ||
      this.state.viewMode !== 'source' ||
      this.state.status !== 'debouncing'
    ) {
      return this.result();
    }

    this.state = {
      ...this.state,
      status: 'translating',
      errorCode: null,
      errorMessage: null,
    };
    return this.result({ type: 'START_TRANSLATE', revisionId, text: this.state.sourceText });
  }

  onTranslateChunk(revisionId: number, fullText: string): MachineResult {
    if (revisionId !== this.state.revisionId || this.state.status !== 'translating') {
      return this.result();
    }
    this.state = {
      ...this.state,
      translatedText: fullText,
    };
    return this.result();
  }

  onTranslateDone(
    revisionId: number,
    fullText: string,
    opts: { autoFill: boolean },
  ): MachineResult {
    if (revisionId !== this.state.revisionId || this.state.status !== 'translating') {
      return this.result();
    }

    const wasPending = this.state.pendingSwitch;
    this.state = {
      ...this.state,
      translatedText: fullText,
      status: 'ready',
      pendingSwitch: false,
      errorCode: null,
      errorMessage: null,
    };

    if (wasPending) return this.writeTranslatedText();

    if (opts.autoFill && this.state.viewMode === 'source' && fullText.trim()) {
      return this.result(
        { type: 'SAVE_DRAFT' },
        { type: 'SCHEDULE_AUTOFILL', revisionId },
      );
    }

    return this.result({ type: 'SAVE_DRAFT' });
  }

  onAutoFillElapsed(revisionId: number): MachineResult {
    if (
      revisionId !== this.state.revisionId ||
      this.state.viewMode !== 'source' ||
      this.state.status !== 'ready' ||
      !this.state.translatedText.trim()
    ) {
      return this.result();
    }

    return this.writeTranslatedText();
  }

  recordDisplayedTarget(translatedText: string): void {
    this.editorText = translatedText;
    this.displayedTarget = { sourceText: this.state.sourceText, translatedText, status: 'ready' };
    this.state = { ...this.state, viewMode: 'target', translatedText, pendingSwitch: false };
  }

  private writeTranslatedText(): MachineResult {
    this.recordDisplayedTarget(this.state.translatedText);
    return this.result(
      { type: 'CLEAR_TIMERS' },
      { type: 'WRITE_EDITOR', text: this.state.translatedText, targetMode: 'target' },
      { type: 'SAVE_DRAFT' },
    );
  }

  invalidateTranslation(): void {
    if (this.displayedTarget) this.displayedTarget.status = 'idle';
    this.state = {
      ...this.state,
      revisionId: this.state.revisionId + 1,
      status: 'idle',
      pendingSwitch: false,
      // Keep the displayed target for continuation detection and restoring the original.
      translatedText: this.state.viewMode === 'target' ? this.state.translatedText : '',
    };
  }

  onCancelTranslation(): MachineResult {
    if (this.state.status === 'translating' || this.state.status === 'debouncing') {
      this.state = {
        ...this.state,
        revisionId: this.state.revisionId + 1,
        status: 'idle',
        pendingSwitch: false,
        translatedText: '',
      };
    }
    return this.result({ type: 'CLEAR_TIMERS' }, { type: 'CANCEL_TRANSLATE' });
  }

  onTranslateError(
    revisionId: number,
    code: TranslateErrorCode,
    message: string,
  ): MachineResult {
    if (revisionId !== this.state.revisionId || code === 'ABORTED') {
      return this.result();
    }

    this.state = {
      ...this.state,
      status: 'error',
      pendingSwitch: false,
      errorCode: code,
      errorMessage: message,
    };
    return this.result();
  }

  onToggleHotkey(currentEditorText: string, targetLang: LanguageCode): MachineResult {
    // Editors can replace or clear their value without dispatching an input event.
    const input = this.onUserInput(currentEditorText, { isComposing: false, targetLang, autoTranslate: false });
    if (!currentEditorText.trim()) return input;

    if (this.state.viewMode === 'target') {
      this.editorText = this.state.sourceText;
      this.displayedTarget = null;
      this.state = { ...this.state, viewMode: 'source' };
      return this.result(
        ...input.commands,
        { type: 'CLEAR_TIMERS' },
        { type: 'WRITE_EDITOR', text: this.state.sourceText, targetMode: 'source' },
        { type: 'SAVE_DRAFT' },
      );
    }

    if (this.state.status === 'ready') return this.writeTranslatedText();
    if (this.state.status === 'translating') {
      this.state = { ...this.state, pendingSwitch: true };
      return this.result();
    }
    return this.startTranslation(currentEditorText, this.state.sourceText);
  }

  onForceTranslate(text: string, targetLang: LanguageCode): MachineResult {
    if (!text.trim()) return this.onUserInput(text, { isComposing: false, targetLang, autoTranslate: false });
    const sourceText = this.getContinuedSource(text, targetLang) ?? text;
    return this.startTranslation(text, sourceText, true);
  }

  private startTranslation(editorText: string, sourceText: string, bypassCache?: boolean): MachineResult {
    this.editorText = editorText;
    if (editorText === sourceText) this.displayedTarget = null;
    const revisionId = this.state.status === 'debouncing' && sourceText === this.state.sourceText
      ? this.state.revisionId : this.state.revisionId + 1;
    this.state = {
      ...createInitialSessionState(),
      sourceText,
      revisionId,
      pendingSwitch: true,
      status: 'translating',
      history: this.state.history,
    };
    return this.result(
      { type: 'CLEAR_TIMERS' },
      { type: 'CANCEL_TRANSLATE' },
      { type: 'SAVE_DRAFT' },
      { type: 'START_TRANSLATE', revisionId, text: sourceText, bypassCache },
    );
  }

  private getContinuedSource(editorText: string, targetLang: LanguageCode): string | null {
    if (!this.displayedTarget?.translatedText) return null;
    const { sourceText, translatedText } = this.displayedTarget;
    const sourceBody = sourceText.trimEnd();
    const translatedBody = translatedText.trimEnd();
    if (editorText.startsWith(translatedText)) {
      const suffix = editorText.slice(translatedText.length);
      if (!shouldTriggerCompose(suffix, targetLang)) return null;
      if (
        TRAILING_SENTENCE_PUNCTUATION.test(sourceBody) ||
        LEADING_SENTENCE_PUNCTUATION.test(suffix.trimStart())
      ) {
        return sourceText + suffix;
      }
      // A mark supplied by the translator is now a visible separator between clauses.
      const separator = translatedBody.match(TRAILING_SENTENCE_PUNCTUATION)?.[0] ?? '';
      return sourceBody + separator + sourceText.slice(sourceBody.length) + suffix;
    }

    // A continuation can replace the translation's final punctuation, e.g. "Hello!" → "Hello，…".
    const stem = translatedBody.replace(TRAILING_SENTENCE_PUNCTUATION, '');
    if (!stem || stem === translatedText || !editorText.startsWith(stem)) return null;
    const suffix = editorText.slice(stem.length);
    if (!shouldTriggerCompose(suffix, targetLang)) return null;
    if (!LEADING_SENTENCE_PUNCTUATION.test(suffix.trimStart())) return sourceText + suffix;
    const sourceStem = sourceBody.replace(TRAILING_SENTENCE_PUNCTUATION, '');
    return sourceStem + sourceText.slice(sourceBody.length) + suffix;
  }

  onRestoreDraft(draft: TranslationPair): MachineResult {
    this.editorText = draft.sourceText;
    this.displayedTarget = null;
    this.state = {
      ...createInitialSessionState(),
      sourceText: draft.sourceText,
      translatedText: draft.translatedText,
      revisionId: this.state.revisionId + 1,
      status: draft.translatedText ? 'ready' : 'idle',
      history: this.state.history,
    };
    return this.result(
      { type: 'CLEAR_TIMERS' },
      { type: 'CANCEL_TRANSLATE' },
      { type: 'WRITE_EDITOR', text: draft.sourceText, targetMode: 'source' },
    );
  }
}
