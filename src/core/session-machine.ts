import type { LanguageCode, TranslateErrorCode } from '@/shared/types';
import { shouldTriggerCompose } from './lang-detect';

export interface DraftSnapshot {
  sourceText: string;
  translatedText: string;
  manualTargetText: string | null;
  timestamp: number;
}

export interface SessionState {
  viewMode: 'source' | 'target';
  status: 'idle' | 'debouncing' | 'translating' | 'ready' | 'error';
  sourceText: string;
  translatedText: string;
  manualTargetText: string | null;
  targetEdited: boolean;
  sourceModifiedSinceManualEdit: boolean;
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
  | { type: 'START_TRANSLATE'; revisionId: number; text: string }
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
    manualTargetText: null,
    targetEdited: false,
    sourceModifiedSinceManualEdit: false,
    pendingSwitch: false,
    revisionId: 0,
    errorMessage: null,
    errorCode: null,
    history: [],
  };
}

export class ComposeSessionMachine {
  private state: SessionState;

  constructor(initial?: SessionState) {
    this.state = initial ? { ...initial } : createInitialSessionState();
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
      manualTargetText: state.manualTargetText,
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

    const autoTranslate = opts.autoTranslate ?? true;

    if (!text.trim()) {
      this.state = {
        ...createInitialSessionState(),
        revisionId: this.state.revisionId + 1,
        history: this.pushHistory(this.state),
      };
      return this.result({ type: 'CLEAR_TIMERS' }, { type: 'CANCEL_TRANSLATE' }, { type: 'CLEAR_DRAFT' });
    }

    if (this.state.viewMode === 'source') {
      if (text === this.state.sourceText && (this.state.status === 'ready' || !autoTranslate)) {
        return this.result();
      }
      const schedule = autoTranslate && shouldTriggerCompose(text, opts.targetLang);
      const saveDraft = !autoTranslate || schedule;
      const revisionId = saveDraft ? this.state.revisionId + 1 : this.state.revisionId;
      this.state = {
        ...createInitialSessionState(),
        sourceText: text,
        sourceModifiedSinceManualEdit: true,
        status: schedule ? 'debouncing' : 'idle',
        revisionId,
        history: this.state.history,
      };
      const commands: SessionCommand[] = [{ type: 'CLEAR_TIMERS' }, { type: 'CANCEL_TRANSLATE' }];
      if (schedule) commands.push({ type: 'SCHEDULE_DEBOUNCE', revisionId });
      if (saveDraft) commands.push({ type: 'SAVE_DRAFT' });
      return this.result(...commands);
    }

    if (autoTranslate) {
      const continuedSource = this.getContinuedSource(text, opts.targetLang);
      if (continuedSource !== null) {
        return this.translateContinuation(continuedSource, false);
      }
    }

    if (text === this.state.translatedText || text === this.state.manualTargetText) {
      return this.result();
    }

    this.state = {
      ...this.state,
      targetEdited: true,
      manualTargetText: text,
      sourceModifiedSinceManualEdit: false,
    };

    return this.result({ type: 'SAVE_DRAFT' });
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
    if (revisionId !== this.state.revisionId) {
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
    if (revisionId !== this.state.revisionId) {
      return this.result();
    }

    const wasPending = this.state.pendingSwitch;
    this.state = {
      ...this.state,
      translatedText: fullText,
      status: 'ready',
      pendingSwitch: false,
      sourceModifiedSinceManualEdit: false,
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

  private writeTranslatedText(): MachineResult {
    this.state = {
      ...this.state,
      viewMode: 'target',
      manualTargetText: null,
      targetEdited: false,
      sourceModifiedSinceManualEdit: false,
    };
    return this.result(
      { type: 'WRITE_EDITOR', text: this.state.translatedText, targetMode: 'target' },
      { type: 'SAVE_DRAFT' },
    );
  }

  invalidateTranslation(): void {
    this.state = {
      ...this.state,
      revisionId: this.state.revisionId + 1,
      status: 'idle',
      pendingSwitch: false,
      // Keep the displayed target for continuation detection and restoring the original.
      translatedText: this.state.viewMode === 'target' ? this.state.translatedText : '',
      manualTargetText: null,
      targetEdited: false,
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
    if (this.state.viewMode === 'source') {
      const liveText = currentEditorText;
      if (!liveText.trim()) {
        return this.result();
      }

      const sourceChanged = liveText !== this.state.sourceText;
      if (sourceChanged) {
        this.state = {
          ...this.state,
          sourceText: liveText,
          translatedText: '',
          manualTargetText: null,
          targetEdited: false,
          sourceModifiedSinceManualEdit: true,
          status: 'idle',
        };
      }

      if (
        !sourceChanged &&
        this.state.status === 'ready' &&
        this.state.translatedText &&
        !this.state.sourceModifiedSinceManualEdit
      ) {
        const nextText = this.state.manualTargetText ?? this.state.translatedText;
        this.state = {
          ...this.state,
          viewMode: 'target',
          pendingSwitch: false,
        };
        return this.result(
          { type: 'CLEAR_TIMERS' },
          { type: 'WRITE_EDITOR', text: nextText, targetMode: 'target' },
          { type: 'SAVE_DRAFT' },
        );
      }

      if (!sourceChanged && this.state.status === 'translating') {
        this.state = {
          ...this.state,
          pendingSwitch: true,
        };
        return this.result();
      }

      const nextRev =
        !sourceChanged && this.state.status === 'debouncing'
          ? this.state.revisionId
          : this.state.revisionId + 1;

      return this.startTranslation(liveText, nextRev);
    }

    const continuedSource = this.getContinuedSource(currentEditorText, targetLang);
    if (continuedSource !== null) {
      return this.translateContinuation(continuedSource, true);
    }

    // Restore the original and keep manual edits in the target language.
    const edited = currentEditorText.trim() && currentEditorText !== this.state.translatedText;

    this.state = {
      ...this.state,
      viewMode: 'source',
      ...(edited && {
        manualTargetText: currentEditorText, targetEdited: true, sourceModifiedSinceManualEdit: false,
      }),
      pendingSwitch: false,
    };
    return this.result(
      { type: 'CLEAR_TIMERS' },
      { type: 'WRITE_EDITOR', text: this.state.sourceText, targetMode: 'source' },
      { type: 'SAVE_DRAFT' },
    );
  }

  onForceTranslate(text: string, targetLang: LanguageCode): MachineResult {
    const trimmed = text.trim();
    if (!trimmed) return this.result();

    const nextRev = this.state.revisionId + 1;
    const continuedSource = this.getContinuedSource(text, targetLang);
    if (continuedSource !== null) {
      return this.translateContinuation(continuedSource, true);
    }
    const sourceText = this.state.viewMode === 'source' ? text : this.state.sourceText;
    return this.startTranslation(sourceText, nextRev);
  }

  private startTranslation(sourceText: string, nextRev: number): MachineResult {
    this.state = {
      ...this.state,
      sourceText,
      revisionId: nextRev,
      pendingSwitch: true,
      status: 'translating',
      errorCode: null,
      errorMessage: null,
    };
    return this.result(
      { type: 'CLEAR_TIMERS' },
      { type: 'CANCEL_TRANSLATE' },
      { type: 'START_TRANSLATE', revisionId: nextRev, text: sourceText },
    );
  }

  private getContinuedSource(editorText: string, targetLang: LanguageCode): string | null {
    const { viewMode, sourceText, translatedText } = this.state;
    if (viewMode !== 'target' || !translatedText) return null;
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

  private translateContinuation(sourceText: string, immediate: boolean): MachineResult {
    const nextRev = this.state.revisionId + 1;
    this.state = {
      ...this.state,
      viewMode: 'source',
      sourceText,
      translatedText: '',
      manualTargetText: null,
      targetEdited: false,
      sourceModifiedSinceManualEdit: true,
      pendingSwitch: immediate,
      revisionId: nextRev,
      status: immediate ? 'translating' : 'debouncing',
      errorCode: null,
      errorMessage: null,
    };
    return this.result(
      { type: 'CLEAR_TIMERS' },
      { type: 'CANCEL_TRANSLATE' },
      { type: 'WRITE_EDITOR', text: sourceText, targetMode: 'source' },
      immediate
        ? { type: 'START_TRANSLATE', revisionId: nextRev, text: sourceText }
        : { type: 'SCHEDULE_DEBOUNCE', revisionId: nextRev },
      { type: 'SAVE_DRAFT' },
    );
  }

  onRestoreDraft(draft: {
    sourceText: string;
    translatedText: string;
    manualTargetText?: string | null;
  }): MachineResult {
    const nextRev = this.state.revisionId + 1;
    this.state = {
      ...this.state,
      viewMode: 'source',
      sourceText: draft.sourceText,
      translatedText: draft.translatedText,
      manualTargetText: draft.manualTargetText ?? null,
      targetEdited: Boolean(draft.manualTargetText),
      sourceModifiedSinceManualEdit: false,
      pendingSwitch: false,
      revisionId: nextRev,
      status: draft.translatedText ? 'ready' : 'idle',
      errorCode: null,
      errorMessage: null,
    };
    return this.result(
      { type: 'CLEAR_TIMERS' },
      { type: 'WRITE_EDITOR', text: draft.sourceText, targetMode: 'source' },
    );
  }
}
