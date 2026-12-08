import {
  getDeepActiveElement,
  getEventTargetElement,
  resolveEditorAdapter,
  type EditorAdapter,
} from '@/adapters/registry';
import {
  diffParagraphChunks,
  reassembleParagraphs,
  type ParagraphPair,
} from '@/core/chunk-diff';
import { browser } from 'wxt/browser';
import type { DraftRequest } from '@/shared/messages';
import { matchesHotkey } from '@/core/hotkey';
import { shouldTriggerReading } from '@/core/lang-detect';
import {
  ComposeSessionMachine,
  type SessionCommand,
} from '@/core/session-machine';
import { DEFAULT_SETTINGS } from '@/shared/constants';
import {
  getEffectiveComposeTone,
  getSettings,
  getProviderRevision,
  isTranslationEnabled,
  saveSettings,
  subscribeSettings,
} from '@/shared/storage';
import type {
  DraftRecord,
  LanguageCode,
  TranslateErrorCode,
  UserSettings,
} from '@/shared/types';
import {
  TranslationClient,
  type ActiveTranslationHandle,
} from './translation-client';

export interface ReadingUiState {
  visible: boolean;
  mode: 'pill' | 'card';
  pinned: boolean;
  showOriginal: boolean;
  sourceText: string;
  translatedText: string;
  targetLang: LanguageCode;
  status: 'idle' | 'translating' | 'ready' | 'error';
  errorCode: TranslateErrorCode | null;
  errorMessage: string | null;
  rect: DOMRect | null;
}

export interface ComposePillState {
  visible: boolean;
  kind: 'translating' | 'translated' | 'restored' | 'draft' | 'error' | 'toast';
  message: string;
  toggleAction: 'to-source' | 'to-target' | null;
  draft: DraftRecord | null;
  copyText?: string | null;
}

export interface ContentUiSnapshot {
  settings: UserSettings;
  hostname: string;
  reading: ReadingUiState;
  pill: ComposePillState;
}

interface FieldRuntime {
  adapter: EditorAdapter;
  machine: ComposeSessionMachine;
  activeHandle: ActiveTranslationHandle | null;
  isComposing: boolean;
  isProgrammaticWrite: boolean;
  paragraphCache: ParagraphPair[];
  translationConfig: string;
  generation: number;
  deferred: { revisionId: number; text: string; expected: string } | null;
}

const INITIAL_READING: ReadingUiState = {
  visible: false,
  mode: 'pill',
  pinned: false,
  showOriginal: true,
  sourceText: '',
  translatedText: '',
  targetLang: DEFAULT_SETTINGS.readingTargetLang,
  status: 'idle',
  errorCode: null,
  errorMessage: null,
  rect: null,
};

const HIDDEN_PILL: ComposePillState = {
  visible: false,
  kind: 'toast',
  message: '',
  toggleAction: null,
  draft: null,
  copyText: null,
};

export class ContentController {
  private readonly client = new TranslationClient();
  private providerRevision = '';
  private composeGeneration = 0;
  private readonly translating = new Set<FieldRuntime>();

  private draftRequest(message: DraftRequest): Promise<DraftRecord | null> {
    return browser.runtime.sendMessage(message) as Promise<DraftRecord | null>;
  }

  private get enabled(): boolean {
    const hosts = [this.hostname];
    for (const origin of Array.from(location.ancestorOrigins ?? [])) {
      if (origin !== 'null') hosts.push(new URL(origin).hostname);
    }
    return !this.destroyed && isTranslationEnabled(this.settings, hosts);
  }

  private get translationConfig(): string {
    return JSON.stringify([this.settings.composeTargetLang, getEffectiveComposeTone(this.settings), this.providerRevision]);
  }

  private readonly fields = new WeakMap<HTMLElement, FieldRuntime>();
  private readonly listeners = new Set<(snapshot: ContentUiSnapshot) => void>();

  private settings: UserSettings = structuredClone(DEFAULT_SETTINGS);
  private unsubscribeSettings: (() => void) | null = null;
  private readingHandle: ActiveTranslationHandle | null = null;
  private activeAdapter: EditorAdapter | null = null;
  private availableDraft: DraftRecord | null = null;
  private pillTimer: number | null = null;
  private pill: ComposePillState = { ...HIDDEN_PILL };
  private reading: ReadingUiState = { ...INITIAL_READING };
  private destroyed = false;
  private readonly events = new AbortController();

  private get hostname(): string {
    return typeof location !== 'undefined' ? location.hostname.toLowerCase() : '';
  }

  private isInsideOurUi(target: EventTarget | null): boolean {
    if (target instanceof Element) {
      return Boolean(target.closest('[data-suilingo-ui]'));
    }
    return false;
  }

  async init(): Promise<void> {
    [this.settings, this.providerRevision] = await Promise.all([getSettings(), getProviderRevision()]);
    if (this.destroyed) return;
    this.reading.showOriginal = this.settings.readingShowOriginal;
    this.reading.targetLang = this.settings.readingTargetLang;

    this.unsubscribeSettings = subscribeSettings((next) => {
      const previousConfig = this.translationConfig;
      this.settings = next;
      if (!this.enabled) this.hideReading(true);
      if (!this.enabled || !next.composeEnabled || previousConfig !== this.translationConfig) {
        this.resetPendingCompose();
        this.composeGeneration++;
        this.availableDraft = null;
        this.hidePill();
      }
      this.emit();
    }, (revision) => {
      this.providerRevision = revision;
      this.resetPendingCompose();
      if (this.pill.kind === 'translating') this.hidePill();
    });

    const options = { capture: true, signal: this.events.signal };
    window.addEventListener('mouseup', this.onMouseUp, options);
    window.addEventListener('mousedown', this.onMouseDown, options);
    window.addEventListener('focusin', this.onFocusIn, options);
    window.addEventListener('focusout', this.onFocusOut, options);
    window.addEventListener('input', this.onInput, options);
    window.addEventListener('compositionstart', this.onCompositionStart, options);
    window.addEventListener('compositionend', this.onCompositionEnd, options);
    window.addEventListener('keydown', this.onKeyDown, options);

    this.emit();
  }

  destroy(): void {
    this.resetPendingCompose();
    this.destroyed = true;
    this.unsubscribeSettings?.();
    this.readingHandle?.cancel();
    if (this.pillTimer !== null) window.clearTimeout(this.pillTimer);
    this.events.abort();
    this.client.destroy();
  }

  subscribe(listener: (snapshot: ContentUiSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): ContentUiSnapshot {
    return {
      settings: this.settings,
      hostname: this.hostname,
      reading: this.reading,
      pill: this.pill,
    };
  }

  private emit(): void {
    if (this.destroyed) return;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) listener(snap);
  }

  private showPill(next: Pick<ComposePillState, 'kind' | 'message'> & Partial<Pick<ComposePillState, 'toggleAction' | 'draft' | 'copyText'>>, autoHideMs: number | null): void {
    if (this.pillTimer !== null) {
      window.clearTimeout(this.pillTimer);
      this.pillTimer = null;
    }
    this.pill = { ...HIDDEN_PILL, ...next, visible: true };
    if (autoHideMs !== null && autoHideMs > 0) {
      this.pillTimer = window.setTimeout(() => {
        this.pillTimer = null;
        this.pill = { ...HIDDEN_PILL };
        this.emit();
      }, autoHideMs);
    }
    this.emit();
  }

  hidePill = (): void => {
    if (this.pillTimer !== null) {
      window.clearTimeout(this.pillTimer);
      this.pillTimer = null;
    }
    if (this.pill.kind === 'draft' && this.activeAdapter && this.availableDraft) {
      const fp = this.activeAdapter.getFingerprint();
      this.availableDraft = null;
      if (fp === this.pill.draft?.key && this.enabled) {
        void this.draftRequest({ type: 'DRAFT_REMOVE', key: fp }).catch(() => {});
      }
    }
    this.pill = { ...HIDDEN_PILL };
    this.emit();
  };

  // ==================== Reading Mode ====================

  private getSelectionInfo(): { text: string; rect: DOMRect } | null {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;

    const anchorNode = selection.anchorNode;
    if (anchorNode instanceof Element && anchorNode.closest('[data-suilingo-ui]')) return null;
    if (anchorNode?.parentElement?.closest('[data-suilingo-ui]')) return null;

    // Do not open reading tooltip when selecting inside an editable field
    const active = getDeepActiveElement();
    if (active && resolveEditorAdapter(active)) return null;
    if (anchorNode && resolveEditorAdapter(anchorNode)) return null;

    const text = selection.toString().trim();
    if (!text) return null;

    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;

    return { text, rect };
  }

  private onMouseDown = (e: MouseEvent): void => {
    if (this.isInsideOurUi(e.target)) return;
    if (this.reading.visible && !this.reading.pinned) {
      this.hideReading(false);
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (this.isInsideOurUi(e.target)) return;
    if (!this.enabled) return;
    if (this.settings.readingTrigger === 'hotkey') return;

    window.setTimeout(() => {
      if (!this.enabled) return;
      const info = this.getSelectionInfo();
      if (!info) return;

      const targetLang = this.settings.readingTargetLang;
      if (!shouldTriggerReading(info.text, targetLang)) return;

      if (this.settings.readingTrigger === 'instant') {
        this.openReadingAndTranslate(info.text, info.rect, targetLang);
      } else {
        this.showSelection(info.text, info.rect, targetLang, 'pill');
      }
    }, 10);
  };

  expandReadingPill = (): void => {
    if (!this.reading.sourceText) return;
    this.openReadingAndTranslate(
      this.reading.sourceText,
      this.reading.rect,
      this.reading.targetLang,
    );
  };

  private showSelection(text: string, rect: DOMRect | null, targetLang: LanguageCode, mode: ReadingUiState['mode']): void {
    this.readingHandle?.cancel();
    this.reading = {
      ...INITIAL_READING, visible: true, mode, sourceText: text, rect, targetLang,
      pinned: this.reading.pinned,
      showOriginal: this.settings.readingShowOriginal,
      status: mode === 'card' ? 'translating' : 'idle',
    };
    this.emit();
  }

  openReadingAndTranslate(
    text: string,
    rect: DOMRect | null,
    targetLang: LanguageCode = this.settings.readingTargetLang,
  ): void {
    if (!this.enabled) return;
    this.showSelection(text, rect, targetLang, 'card');
    this.readingHandle = this.client.translate(
      {
        mode: 'reading',
        text,
        targetLang,
        domain: this.hostname,
      },
      {
        onChunk: (_delta, fullText) => {
          if (this.reading.sourceText !== text) return;
          this.reading = { ...this.reading, translatedText: fullText, status: 'translating' };
          this.emit();
        },
        onDone: (fullText) => {
          if (this.reading.sourceText !== text) return;
          this.reading = {
            ...this.reading,
            translatedText: fullText,
            status: 'ready',
            errorCode: null,
            errorMessage: null,
          };
          this.emit();
        },
        onError: (code, message) => {
          if (code === 'ABORTED') return;
          this.reading = {
            ...this.reading,
            status: 'error',
            errorCode: code,
            errorMessage: message,
          };
          this.emit();
        },
      },
    );
  }

  setReadingTargetLang = (lang: LanguageCode): void => {
    void saveSettings({ readingTargetLang: lang }).catch(() => {});
    if (this.reading.sourceText) {
      this.openReadingAndTranslate(this.reading.sourceText, this.reading.rect, lang);
    }
  };

  toggleReadingPinned = (): void => {
    this.reading = { ...this.reading, pinned: !this.reading.pinned };
    this.emit();
  };

  toggleReadingShowOriginal = (): void => {
    this.reading = { ...this.reading, showOriginal: !this.reading.showOriginal };
    this.emit();
  };

  hideReading = (force = true): void => {
    if (!force && this.reading.pinned) return;
    this.readingHandle?.cancel();
    this.reading = {
      ...INITIAL_READING,
      showOriginal: this.settings.readingShowOriginal,
      targetLang: this.settings.readingTargetLang,
    };
    this.emit();
  };

  // ==================== Compose Mode (Zero Candidate Box, Single Hotkey) ====================

  private getOrCreateRuntime(adapter: EditorAdapter): FieldRuntime {
    let runtime = this.fields.get(adapter.element);
    if (!runtime) {
      runtime = {
        adapter,
        machine: new ComposeSessionMachine(),
        activeHandle: null,
        isComposing: false,
        isProgrammaticWrite: false,
        paragraphCache: [],
        translationConfig: this.translationConfig,
        generation: this.composeGeneration,
        deferred: null,
      };
      this.fields.set(adapter.element, runtime);
    } else {
      runtime.adapter = adapter;
      if (runtime.generation !== this.composeGeneration || runtime.translationConfig !== this.translationConfig) {
        runtime.machine.invalidateTranslation();
        runtime.generation = this.composeGeneration;
        runtime.translationConfig = this.translationConfig;
        runtime.paragraphCache = [];
        runtime.deferred = null;
      }
    }
    return runtime;
  }

  private resetPendingCompose(): void {
    for (const runtime of this.translating) {
      runtime.activeHandle?.cancel();
      runtime.activeHandle = null;
      runtime.deferred = null;
      runtime.machine.invalidateTranslation();
    }
    this.translating.clear();
  }

  private clearAllActiveComposeTimers(): void {
    if (!this.activeAdapter) return;
    const rt = this.fields.get(this.activeAdapter.element);
    if (rt) {
      this.executeCommands(rt, rt.machine.onCancelTranslation().commands);
    }
  }

  private resolveLiveAdapter(event?: Event): EditorAdapter | null {
    const deep = getDeepActiveElement();
    if (deep) {
      const fromDeep = resolveEditorAdapter(deep);
      if (fromDeep) return fromDeep;
    }
    if (event) {
      return resolveEditorAdapter(getEventTargetElement(event));
    }
    return this.activeAdapter?.element.isConnected ? this.activeAdapter : null;
  }

  private onFocusIn = (e: FocusEvent): void => {
    if (!this.enabled || !this.settings.composeEnabled) return;
    const targetEl = getEventTargetElement(e);
    if (this.isInsideOurUi(targetEl)) return;
    const adapter = resolveEditorAdapter(targetEl) ?? resolveEditorAdapter(getDeepActiveElement());
    if (!adapter) return;

    if (this.activeAdapter?.element !== adapter.element && (this.pill.kind === 'draft' || this.pill.toggleAction)) {
      this.availableDraft = null;
      this.hidePill();
    }
    this.activeAdapter = adapter;
    const runtime = this.getOrCreateRuntime(adapter);
    const currentText = adapter.readText();
    if (runtime.deferred) {
      const { revisionId, text, expected } = runtime.deferred;
      runtime.deferred = null;
      this.finishCompose(runtime, revisionId, text, expected);
    }
    const state = runtime.machine.getState();

    if (
      !currentText.trim() &&
      !state.sourceText.trim() &&
      this.settings.composeEnabled &&
      this.settings.draftPersistenceEnabled
    ) {
      const fp = adapter.getFingerprint();
      void this.draftRequest({ type: 'DRAFT_GET', key: fp, ttlHours: this.settings.draftTtlHours })
        .then((draft) => {
          if (!draft || !this.enabled || !this.settings.composeEnabled ||
              !this.settings.draftPersistenceEnabled || this.activeAdapter?.element !== adapter.element ||
              fp !== adapter.getFingerprint()) return;
          if (adapter.readText().trim()) return;
          this.availableDraft = draft;
          this.showPill(
            {
              kind: 'draft',
              message: `未发送草稿：${draft.sourceText.slice(0, 24)}${draft.sourceText.length > 24 ? '…' : ''}`,
              toggleAction: null,
              draft,
            },
            8000,
          );
        })
        .catch(() => {});
    } else if (this.pill.kind === 'draft') {
      this.availableDraft = null;
      this.hidePill();
    }
  };

  private onFocusOut = (e: FocusEvent): void => {
    const nextTarget = e.relatedTarget;
    if (this.isInsideOurUi(nextTarget)) return;

    window.setTimeout(() => {
      const active = getDeepActiveElement();
      if (this.isInsideOurUi(active)) return;
      if (active && this.activeAdapter && active === this.activeAdapter.element) return;
      if (!active || !resolveEditorAdapter(active)) {
        this.activeAdapter = null;
        if (this.pill.kind === 'draft' || this.pill.toggleAction) {
          this.availableDraft = null;
          this.hidePill();
        }
      }
    }, 120);
  };

  private runtimeForInput(event: Event): FieldRuntime | null {
    if (!this.enabled || !this.settings.composeEnabled) return null;
    const element = getEventTargetElement(event);
    if (this.isInsideOurUi(element)) return null;
    const adapter = resolveEditorAdapter(element);
    return adapter ? this.getOrCreateRuntime(adapter) : null;
  }

  private onCompositionStart = (event: CompositionEvent): void => {
    const runtime = this.runtimeForInput(event);
    if (!runtime) return;
    runtime.isComposing = true;
    this.executeCommands(runtime, runtime.machine.onCancelTranslation().commands);
  };

  private onCompositionEnd = (event: CompositionEvent): void => {
    const runtime = this.runtimeForInput(event);
    if (!runtime) return;
    runtime.isComposing = false;
    this.processInput(runtime, runtime.adapter.readText());
  };

  private onInput = (event: Event): void => {
    const runtime = this.runtimeForInput(event);
    if (!runtime) return;
    if (runtime.isProgrammaticWrite) return;

    if (this.pill.kind === 'draft') {
      this.availableDraft = null;
      this.hidePill();
    }

    this.processInput(runtime, runtime.adapter.readText());
  };

  private processInput(runtime: FieldRuntime, text: string): void {
    const res = runtime.machine.onUserInput(text, {
      isComposing: runtime.isComposing,
      targetLang: this.settings.composeTargetLang,
      autoTranslate: false,
    });
    if (this.activeAdapter?.element === runtime.adapter.element && this.pill.toggleAction && res.commands.length) {
      this.hidePill();
    }
    this.executeCommands(runtime, res.commands);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled || e.isComposing) return;
    const { hotkeys } = this.settings;

    if (e.code === 'Escape') {
      if (this.reading.visible && !this.reading.pinned) {
        this.hideReading(false);
        return;
      }
      if (this.pill.visible) {
        if (this.pill.kind === 'translating') {
          this.clearAllActiveComposeTimers();
        }
        this.hidePill();
      }
      return;
    }

    if (matchesHotkey(e, hotkeys.triggerTranslate)) {
      const sel = this.getSelectionInfo();
      if (sel) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.openReadingAndTranslate(sel.text, sel.rect, this.settings.readingTargetLang);
        return;
      }
      const adapter = this.resolveLiveAdapter(e);
      if (adapter && this.settings.composeEnabled) {
        this.activeAdapter = adapter;
        const currentText = adapter.readText();
        if (currentText.trim()) {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.triggerImmediateComposeTranslate(adapter);
          return;
        }
      }
    }

    if (matchesHotkey(e, hotkeys.toggleCompose) && this.settings.composeEnabled) {
      const adapter = this.resolveLiveAdapter(e);
      if (!adapter) return;
      this.activeAdapter = adapter;

      const runtime = this.getOrCreateRuntime(adapter);
      const currentText = adapter.readText();
      const preState = runtime.machine.getState();

      if (!currentText.trim() && !preState.sourceText.trim()) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const res = runtime.machine.onToggleHotkey(currentText, this.settings.composeTargetLang);
      this.executeCommands(runtime, res.commands);
    }
  };

  private executeCommands(runtime: FieldRuntime, commands: SessionCommand[]): void {
    if (this.destroyed) return;
    for (const cmd of commands) {
      switch (cmd.type) {
        case 'CANCEL_TRANSLATE':
          runtime.activeHandle?.cancel();
          runtime.activeHandle = null;
          runtime.deferred = null;
          this.translating.delete(runtime);
          if (this.pill.kind === 'translating') {
            this.hidePill();
          }
          break;
        case 'CLEAR_TIMERS':
        case 'SCHEDULE_DEBOUNCE':
        case 'SCHEDULE_AUTOFILL':
          break;
        case 'START_TRANSLATE':
          this.runComposeTranslation(runtime, cmd.revisionId, cmd.text, cmd.bypassCache);
          break;
        case 'WRITE_EDITOR':
          this.writeToEditorSafely(runtime, cmd.text, cmd.targetMode);
          break;
        case 'SAVE_DRAFT':
          this.persistRuntimeDraft(runtime);
          break;
        case 'CLEAR_DRAFT':
          if (this.settings.draftPersistenceEnabled) {
            const key = runtime.adapter.getFingerprint();
            void this.draftRequest({ type: 'DRAFT_REMOVE', key }).catch(() => {});
          }
          break;
      }
    }
  }

  private writeToEditorSafely(
    runtime: FieldRuntime,
    text: string,
    targetMode: 'source' | 'target',
  ): void {
    runtime.isProgrammaticWrite = true;
    let result;
    try {
      result = runtime.adapter.writeText(text);
    } finally {
      runtime.isProgrammaticWrite = false;
    }

    const translated = targetMode === 'target';
    if (result.ok) {
      const displayed = runtime.adapter.readText();
      if (translated && displayed !== text) runtime.machine.recordDisplayedTarget(displayed);
      if (translated) this.showPill({ kind: 'translated', message: '已翻译', toggleAction: 'to-source' }, 3000);
      else this.showPill({ kind: 'restored', message: '已还原', toggleAction: 'to-target' }, 2600);
      return;
    }

    const label = translated ? '译文' : '原文';
    const offerCopy = () => this.showPill({ kind: 'toast', message: `写入受限，点击复制${label}`, copyText: text }, 8000);
    if (!navigator.clipboard?.writeText) return offerCopy();
    void navigator.clipboard.writeText(text)
      .then(() => this.showPill({ kind: 'toast', message: `已复制${label}，请直接粘贴` }, 3600))
      .catch(offerCopy);
  }

  private persistRuntimeDraft(runtime: FieldRuntime): void {
    if (!this.settings.draftPersistenceEnabled) return;
    const st = runtime.machine.getState();
    if (!st.sourceText.trim() && !st.translatedText.trim()) return;
    const key = runtime.adapter.getFingerprint();
    void this.draftRequest({
      type: 'DRAFT_SAVE',
      record: {
        key,
        sourceText: st.sourceText,
        translatedText: st.status === 'ready' ? st.translatedText : '',
        manualTargetText: null,
        translationConfig: runtime.translationConfig,
        url: location.href,
      },
      ttlHours: this.settings.draftTtlHours,
    }).catch(() => {});
  }

  private finishCompose(runtime: FieldRuntime, revisionId: number, text: string, expected: string): void {
    if (revisionId !== runtime.machine.getState().revisionId) return;
    this.translating.delete(runtime);
    const currentText = runtime.adapter.readText();
    if (currentText !== expected) {
      this.processInput(runtime, currentText);
      return;
    }
    if (resolveEditorAdapter(getDeepActiveElement())?.element !== runtime.adapter.element) {
      runtime.deferred = { revisionId, text, expected };
      return;
    }
    const result = runtime.machine.onTranslateDone(revisionId, text, { autoFill: false });
    this.executeCommands(runtime, result.commands);
  }

  private runComposeTranslation(
    runtime: FieldRuntime,
    revisionId: number,
    fullSourceText: string,
    bypassCache = false,
  ): void {
    runtime.activeHandle?.cancel();
    const expected = runtime.adapter.readText();
    this.translating.add(runtime);
    const targetLang = this.settings.composeTargetLang;
    const composeTone = getEffectiveComposeTone(this.settings);
    const segments = diffParagraphChunks(bypassCache ? [] : runtime.paragraphCache, fullSourceText);
    const dirtySegments = segments.filter((s) => s.dirty);

    const workingTexts = segments.map((s) => s.dirty ? '' : (s.cachedTranslation ?? s.source));
    const assemble = (partial = false) => reassembleParagraphs(segments.map((segment, index) => ({
      text: partial && !workingTexts[index] ? (segment.dirty ? '...' : segment.source) : (workingTexts[index] ?? segment.source),
      separatorAfter: segment.separatorAfter,
    })));
    if (!dirtySegments.length) {
      this.finishCompose(runtime, revisionId, assemble(), expected);
      return;
    }

    const onError = (code: TranslateErrorCode, message: string) => {
      if (runtime.machine.getState().revisionId !== revisionId) return;
      runtime.activeHandle = null;
      this.translating.delete(runtime);
      runtime.machine.onTranslateError(revisionId, code, message);
      if (code === 'ABORTED') {
        if (this.pill.kind === 'translating') this.hidePill();
        return;
      }
      if (code === 'NO_API_KEY' || code === 'AUTH_ERROR') message = '请点击右上角 SuiLingo 图标配置 API Key';
      this.showPill({ kind: 'error', message }, 4500);
    };
    let dirtyCursor = 0;
    const translateNextDirty = () => {
      if (runtime.machine.getState().revisionId !== revisionId) return;

      if (dirtyCursor >= dirtySegments.length) {
        const finalText = assemble();
        if (!finalText.trim()) return onError('PROVIDER_ERROR', '模型返回内容为空，请重试');
        runtime.paragraphCache = segments.map((s, idx) => ({
          source: s.source,
          translated: workingTexts[idx] ?? s.source,
        }));
        runtime.activeHandle = null;
        if (this.pill.kind === 'translating') this.hidePill();
        this.finishCompose(runtime, revisionId, finalText, expected);
        return;
      }

      const seg = dirtySegments[dirtyCursor];
      if (!seg) return;
      runtime.activeHandle = this.client.translate(
        {
          mode: 'compose',
          text: seg.source,
          targetLang,
          tone: composeTone,
          bypassCache,
          contextBefore: segments[seg.index - 1]?.source,
          contextAfter: segments[seg.index + 1]?.source,
          domain: this.hostname,
        },
        {
          onChunk: (_delta, partial) => {
            workingTexts[seg.index] = partial;
            runtime.machine.onTranslateChunk(revisionId, assemble(true));
          },
          onDone: (doneText) => {
            if (!doneText.trim()) return onError('PROVIDER_ERROR', '模型返回内容为空，请检查模型配置');
            workingTexts[seg.index] = doneText;
            dirtyCursor += 1;
            translateNextDirty();
          },
          onError,
        },
      );
    };

    this.showPill({ kind: 'translating', message: '翻译中…' }, null);
    translateNextDirty();
  }

  // ==================== UI Action Handlers ====================

  toggleComposeView = (): void => {
    if (!this.enabled || !this.settings.composeEnabled) return;
    const adapter = this.resolveLiveAdapter();
    if (!adapter) return;
    const runtime = this.getOrCreateRuntime(adapter);
    const res = runtime.machine.onToggleHotkey(adapter.readText(), this.settings.composeTargetLang);
    this.executeCommands(runtime, res.commands);
  };

  triggerImmediateComposeTranslate = (adapterOverride?: EditorAdapter): void => {
    if (!this.enabled || !this.settings.composeEnabled) return;
    const adapter = adapterOverride ?? this.resolveLiveAdapter();
    if (!adapter) return;
    const runtime = this.getOrCreateRuntime(adapter);
    const res = runtime.machine.onForceTranslate(adapter.readText(), this.settings.composeTargetLang);
    this.executeCommands(runtime, res.commands);
  };

  restoreAvailableDraft = (): void => {
    if (!this.enabled || !this.settings.composeEnabled) return;
    const adapter = this.resolveLiveAdapter();
    if (!adapter || !this.availableDraft) return;
    const runtime = this.getOrCreateRuntime(adapter);
    const draft = this.availableDraft;
    this.availableDraft = null;
    if (draft.key !== adapter.getFingerprint() || adapter.readText().trim()) return;
    const verified = draft.translationConfig === this.translationConfig;
    const res = runtime.machine.onRestoreDraft({
      sourceText: draft.sourceText,
      translatedText: verified ? draft.translatedText : '',
    });
    this.executeCommands(runtime, res.commands);
    this.hidePill();
  };
}
