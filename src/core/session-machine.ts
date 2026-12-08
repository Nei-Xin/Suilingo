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
  mixedInputDetected: boolean;
  mixedInputExtra: string;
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
    mixedInputDetected: false,
    mixedInputExtra: '',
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
      return {
        state: this.state,
        commands: [{ type: 'CLEAR_TIMERS' }],
      };
    }

    const autoTranslate = opts.autoTranslate ?? true;

    if (this.state.viewMode === 'source') {
      if (!text.trim()) {
        const history = this.pushHistory(this.state);
        this.state = {
          ...createInitialSessionState(),
          revisionId: this.state.revisionId + 1,
          history,
        };
        return {
          state: this.state,
          commands: [
            { type: 'CLEAR_TIMERS' },
            { type: 'CANCEL_TRANSLATE' },
            { type: 'CLEAR_DRAFT' },
          ],
        };
      }

      if (text === this.state.sourceText && (this.state.status === 'ready' || !autoTranslate)) {
        return { state: this.state, commands: [] };
      }

      if (!autoTranslate) {
        const nextRev = this.state.revisionId + 1;
        this.state = {
          ...this.state,
          sourceText: text,
          sourceModifiedSinceManualEdit: true,
          pendingSwitch: false,
          mixedInputDetected: false,
          mixedInputExtra: '',
          status: 'idle',
          revisionId: nextRev,
          errorCode: null,
          errorMessage: null,
        };
        return {
          state: this.state,
          commands: [
            { type: 'CLEAR_TIMERS' },
            { type: 'CANCEL_TRANSLATE' },
            { type: 'SAVE_DRAFT' },
          ],
        };
      }

      if (!shouldTriggerCompose(text, opts.targetLang)) {
        this.state = {
          ...this.state,
          sourceText: text,
          translatedText: '',
          manualTargetText: null,
          targetEdited: false,
          sourceModifiedSinceManualEdit: true,
          pendingSwitch: false,
          mixedInputDetected: false,
          mixedInputExtra: '',
          status: 'idle',
          errorCode: null,
          errorMessage: null,
        };
        return {
          state: this.state,
          commands: [{ type: 'CLEAR_TIMERS' }, { type: 'CANCEL_TRANSLATE' }],
        };
      }

      const nextRev = this.state.revisionId + 1;
      this.state = {
        ...this.state,
        sourceText: text,
        sourceModifiedSinceManualEdit: true,
        pendingSwitch: false,
        mixedInputDetected: false,
        mixedInputExtra: '',
        status: 'debouncing',
        revisionId: nextRev,
        errorCode: null,
        errorMessage: null,
      };
      return {
        state: this.state,
        commands: [
          { type: 'CLEAR_TIMERS' },
          { type: 'CANCEL_TRANSLATE' },
          { type: 'SCHEDULE_DEBOUNCE', revisionId: nextRev },
          { type: 'SAVE_DRAFT' },
        ],
      };
    }

    // viewMode === 'target'
    if (!text.trim()) {
      const history = this.pushHistory(this.state);
      this.state = {
        ...createInitialSessionState(),
        revisionId: this.state.revisionId + 1,
        history,
      };
      return {
        state: this.state,
        commands: [
          { type: 'CLEAR_TIMERS' },
          { type: 'CANCEL_TRANSLATE' },
          { type: 'CLEAR_DRAFT' },
        ],
      };
    }

    if (text === this.state.translatedText || text === this.state.manualTargetText) {
      return { state: this.state, commands: [] };
    }

    let mixedInputDetected = false;
    let mixedInputExtra = '';
    if (this.state.translatedText && text.startsWith(this.state.translatedText)) {
      const suffix = text.slice(this.state.translatedText.length);
      if (suffix.trim() && shouldTriggerCompose(suffix, opts.targetLang)) {
        mixedInputDetected = true;
        mixedInputExtra = suffix;
      }
    }

    this.state = {
      ...this.state,
      targetEdited: true,
      manualTargetText: text,
      sourceModifiedSinceManualEdit: false,
      mixedInputDetected,
      mixedInputExtra,
    };

    return {
      state: this.state,
      commands: [{ type: 'SAVE_DRAFT' }],
    };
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
      return { state: this.state, commands: [] };
    }

    this.state = {
      ...this.state,
      status: 'translating',
      errorCode: null,
      errorMessage: null,
    };
    return {
      state: this.state,
      commands: [
        { type: 'START_TRANSLATE', revisionId, text: this.state.sourceText },
      ],
    };
  }

  onTranslateChunk(revisionId: number, fullText: string): MachineResult {
    if (revisionId !== this.state.revisionId) {
      return { state: this.state, commands: [] };
    }
    this.state = {
      ...this.state,
      translatedText: fullText,
    };
    return { state: this.state, commands: [] };
  }

  onTranslateDone(
    revisionId: number,
    fullText: string,
    opts: { autoFill: boolean },
  ): MachineResult {
    if (revisionId !== this.state.revisionId) {
      return { state: this.state, commands: [] };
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

    if (wasPending) {
      this.state = {
        ...this.state,
        viewMode: 'target',
        manualTargetText: null,
        targetEdited: false,
      };
      return {
        state: this.state,
        commands: [
          { type: 'WRITE_EDITOR', text: fullText, targetMode: 'target' },
          { type: 'SAVE_DRAFT' },
        ],
      };
    }

    if (opts.autoFill && this.state.viewMode === 'source' && fullText.trim()) {
      return {
        state: this.state,
        commands: [
          { type: 'SAVE_DRAFT' },
          { type: 'SCHEDULE_AUTOFILL', revisionId },
        ],
      };
    }

    return {
      state: this.state,
      commands: [{ type: 'SAVE_DRAFT' }],
    };
  }

  onAutoFillElapsed(revisionId: number): MachineResult {
    if (
      revisionId !== this.state.revisionId ||
      this.state.viewMode !== 'source' ||
      this.state.status !== 'ready' ||
      !this.state.translatedText.trim()
    ) {
      return { state: this.state, commands: [] };
    }

    this.state = {
      ...this.state,
      viewMode: 'target',
      manualTargetText: null,
      targetEdited: false,
      sourceModifiedSinceManualEdit: false,
    };
    return {
      state: this.state,
      commands: [
        { type: 'WRITE_EDITOR', text: this.state.translatedText, targetMode: 'target' },
        { type: 'SAVE_DRAFT' },
      ],
    };
  }

  onTranslateError(
    revisionId: number,
    code: TranslateErrorCode,
    message: string,
  ): MachineResult {
    if (revisionId !== this.state.revisionId || code === 'ABORTED') {
      return { state: this.state, commands: [] };
    }

    this.state = {
      ...this.state,
      status: 'error',
      pendingSwitch: false,
      errorCode: code,
      errorMessage: message,
    };
    return { state: this.state, commands: [] };
  }

  onToggleHotkey(currentEditorText?: string): MachineResult {
    if (this.state.viewMode === 'source') {
      const liveText = currentEditorText ?? this.state.sourceText;
      if (!liveText.trim()) {
        return { state: this.state, commands: [] };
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
          mixedInputDetected: false,
          mixedInputExtra: '',
        };
        return {
          state: this.state,
          commands: [
            { type: 'CLEAR_TIMERS' },
            { type: 'WRITE_EDITOR', text: nextText, targetMode: 'target' },
            { type: 'SAVE_DRAFT' },
          ],
        };
      }

      if (!sourceChanged && this.state.status === 'translating') {
        this.state = {
          ...this.state,
          pendingSwitch: true,
        };
        return { state: this.state, commands: [] };
      }

      const nextRev =
        !sourceChanged && this.state.status === 'debouncing'
          ? this.state.revisionId
          : this.state.revisionId + 1;

      this.state = {
        ...this.state,
        sourceText: liveText,
        revisionId: nextRev,
        pendingSwitch: true,
        status: 'translating',
        errorCode: null,
        errorMessage: null,
      };
      return {
        state: this.state,
        commands: [
          { type: 'CLEAR_TIMERS' },
          { type: 'CANCEL_TRANSLATE' },
          { type: 'START_TRANSLATE', revisionId: nextRev, text: liveText },
        ],
      };
    }

    // viewMode === 'target' -> restore original source immediately
    let manualTargetText = this.state.manualTargetText;
    let targetEdited = this.state.targetEdited;
    let sourceModifiedSinceManualEdit = this.state.sourceModifiedSinceManualEdit;

    if (
      currentEditorText !== undefined &&
      currentEditorText.trim() &&
      currentEditorText !== this.state.translatedText
    ) {
      manualTargetText = currentEditorText;
      targetEdited = true;
      sourceModifiedSinceManualEdit = false;
    }

    this.state = {
      ...this.state,
      viewMode: 'source',
      manualTargetText,
      targetEdited,
      sourceModifiedSinceManualEdit,
      pendingSwitch: false,
      mixedInputDetected: false,
      mixedInputExtra: '',
    };
    return {
      state: this.state,
      commands: [
        { type: 'CLEAR_TIMERS' },
        { type: 'WRITE_EDITOR', text: this.state.sourceText, targetMode: 'source' },
        { type: 'SAVE_DRAFT' },
      ],
    };
  }

  onForceTranslate(text: string): MachineResult {
    const trimmed = text.trim();
    if (!trimmed) return { state: this.state, commands: [] };

    const nextRev = this.state.revisionId + 1;
    const sourceText = this.state.viewMode === 'source' ? text : this.state.sourceText;
    this.state = {
      ...this.state,
      sourceText,
      revisionId: nextRev,
      pendingSwitch: true,
      status: 'translating',
      errorCode: null,
      errorMessage: null,
    };
    return {
      state: this.state,
      commands: [
        { type: 'CLEAR_TIMERS' },
        { type: 'CANCEL_TRANSLATE' },
        { type: 'START_TRANSLATE', revisionId: nextRev, text: sourceText },
      ],
    };
  }

  onMergeMixedInput(): MachineResult {
    if (!this.state.mixedInputDetected || !this.state.mixedInputExtra.trim()) {
      return { state: this.state, commands: [] };
    }
    const extra = this.state.mixedInputExtra.trimStart();
    const needsSpace =
      Boolean(this.state.sourceText) &&
      !/\s$/.test(this.state.sourceText) &&
      (/^\s/.test(this.state.mixedInputExtra) || /[A-Za-z0-9]$/.test(this.state.sourceText));
    const merged = `${this.state.sourceText}${needsSpace ? ' ' : ''}${extra}`;
    const nextRev = this.state.revisionId + 1;
    this.state = {
      ...this.state,
      viewMode: 'source',
      sourceText: merged,
      manualTargetText: null,
      targetEdited: false,
      sourceModifiedSinceManualEdit: true,
      mixedInputDetected: false,
      mixedInputExtra: '',
      pendingSwitch: false,
      revisionId: nextRev,
      status: 'debouncing',
      errorCode: null,
      errorMessage: null,
    };
    return {
      state: this.state,
      commands: [
        { type: 'CLEAR_TIMERS' },
        { type: 'CANCEL_TRANSLATE' },
        { type: 'WRITE_EDITOR', text: merged, targetMode: 'source' },
        { type: 'SCHEDULE_DEBOUNCE', revisionId: nextRev },
        { type: 'SAVE_DRAFT' },
      ],
    };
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
      mixedInputDetected: false,
      mixedInputExtra: '',
      revisionId: nextRev,
      status: draft.translatedText ? 'ready' : 'idle',
      errorCode: null,
      errorMessage: null,
    };
    return {
      state: this.state,
      commands: [
        { type: 'CLEAR_TIMERS' },
        { type: 'WRITE_EDITOR', text: draft.sourceText, targetMode: 'source' },
      ],
    };
  }
}
