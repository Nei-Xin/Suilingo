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
import { DraftStore } from '@/core/draft-store';
import { formatHotkey, matchesHotkey } from '@/core/hotkey';
import { shouldTriggerReading } from '@/core/lang-detect';
import {
  ComposeSessionMachine,
  type SessionCommand,
} from '@/core/session-machine';
import { DEFAULT_SETTINGS } from '@/shared/constants';
import {
  getEffectiveSiteConfig,
  getSettings,
  subscribeSettings,
  updateSiteOverride,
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
  debounceTimer: number | null;
  autoFillTimer: number | null;
  activeHandle: ActiveTranslationHandle | null;
  isComposing: boolean;
  isProgrammaticWrite: boolean;
  lastWrittenText: string | null;
  paragraphCache: ParagraphPair[];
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
  private readonly draftStore = new DraftStore();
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

  private get hostname(): string {
    return typeof location !== 'undefined' ? location.hostname.toLowerCase() : '';
  }

  private isInsideOurUi(target: EventTarget | null): boolean {
    if (target instanceof Element) {
      return Boolean(target.closest('[data-suilingo-ui]'));
    }
    return false;
  }

  private get effectiveSite() {
    return getEffectiveSiteConfig(this.settings, this.hostname);
  }

  private isFeatureActive(): boolean {
    return this.settings.enabled && !this.effectiveSite.domainDisabled;
  }

  async init(): Promise<void> {
    this.settings = await getSettings();
    if (this.destroyed) return;
    this.reading.showOriginal = this.settings.readingShowOriginal;
    this.reading.targetLang = this.effectiveSite.readingTargetLang;

    this.unsubscribeSettings = subscribeSettings((next) => {
      this.settings = next;
      if (!this.isFeatureActive()) {
        this.hideReading(true);
        this.clearAllActiveComposeTimers();
        this.hidePill();
      }
      this.emit();
    });

    window.addEventListener('mouseup', this.onMouseUp, true);
    window.addEventListener('mousedown', this.onMouseDown, true);
    window.addEventListener('focusin', this.onFocusIn, true);
    window.addEventListener('focusout', this.onFocusOut, true);
    window.addEventListener('input', this.onInput, true);
    window.addEventListener('compositionstart', this.onCompositionStart, true);
    window.addEventListener('compositionend', this.onCompositionEnd, true);
    window.addEventListener('keydown', this.onKeyDown, true);

    this.emit();
  }

  destroy(): void {
    this.clearAllActiveComposeTimers();
    this.destroyed = true;
    this.unsubscribeSettings?.();
    this.readingHandle?.cancel();
    if (this.pillTimer !== null) window.clearTimeout(this.pillTimer);
    window.removeEventListener('mouseup', this.onMouseUp, true);
    window.removeEventListener('mousedown', this.onMouseDown, true);
    window.removeEventListener('focusin', this.onFocusIn, true);
    window.removeEventListener('focusout', this.onFocusOut, true);
    window.removeEventListener('input', this.onInput, true);
    window.removeEventListener('compositionstart', this.onCompositionStart, true);
    window.removeEventListener('compositionend', this.onCompositionEnd, true);
    window.removeEventListener('keydown', this.onKeyDown, true);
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
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  private showPill(next: Omit<ComposePillState, 'visible'>, autoHideMs: number | null): void {
    if (this.pillTimer !== null) {
      window.clearTimeout(this.pillTimer);
      this.pillTimer = null;
    }
    this.pill = { ...next, visible: true };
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
      void this.draftStore.removeDraft(fp);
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
    if (!this.isFeatureActive()) return;
    if (this.settings.readingTrigger === 'hotkey') return;

    window.setTimeout(() => {
      if (this.destroyed) return;
      const info = this.getSelectionInfo();
      if (!info) return;

      const targetLang = this.effectiveSite.readingTargetLang;
      if (!shouldTriggerReading(info.text, targetLang)) return;

      if (this.settings.readingTrigger === 'instant') {
        this.openReadingAndTranslate(info.text, info.rect, targetLang);
      } else {
        this.readingHandle?.cancel();
        this.reading = {
          visible: true,
          mode: 'pill',
          pinned: this.reading.pinned,
          showOriginal: this.settings.readingShowOriginal,
          sourceText: info.text,
          translatedText: '',
          targetLang,
          status: 'idle',
          errorCode: null,
          errorMessage: null,
          rect: info.rect,
        };
        this.emit();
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

  openReadingAndTranslate(
    text: string,
    rect: DOMRect | null,
    targetLang: LanguageCode = this.effectiveSite.readingTargetLang,
  ): void {
    this.readingHandle?.cancel();
    this.reading = {
      visible: true,
      mode: 'card',
      pinned: this.reading.pinned,
      showOriginal: this.settings.readingShowOriginal,
      sourceText: text,
      translatedText: '',
      targetLang,
      status: 'translating',
      errorCode: null,
      errorMessage: null,
      rect,
    };
    this.emit();

    const currentText = text;
    this.readingHandle = this.client.translate(
      {
        mode: 'reading',
        text: currentText,
        targetLang,
        domain: this.hostname,
      },
      {
        onChunk: (_delta, fullText) => {
          if (this.reading.sourceText !== currentText) return;
          this.reading = { ...this.reading, translatedText: fullText, status: 'translating' };
          this.emit();
        },
        onDone: (fullText) => {
          if (this.reading.sourceText !== currentText) return;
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
    void updateSiteOverride(this.hostname, { readingTargetLang: lang });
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
      targetLang: this.effectiveSite.readingTargetLang,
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
        debounceTimer: null,
        autoFillTimer: null,
        activeHandle: null,
        isComposing: false,
        isProgrammaticWrite: false,
        lastWrittenText: null,
        paragraphCache: [],
      };
      this.fields.set(adapter.element, runtime);
    } else {
      runtime.adapter = adapter;
    }
    return runtime;
  }

  private clearRuntimeTimers(runtime: FieldRuntime): void {
    if (runtime.debounceTimer !== null) {
      window.clearTimeout(runtime.debounceTimer);
      runtime.debounceTimer = null;
    }
    if (runtime.autoFillTimer !== null) {
      window.clearTimeout(runtime.autoFillTimer);
      runtime.autoFillTimer = null;
    }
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
      const fromEvt = resolveEditorAdapter(getEventTargetElement(event));
      if (fromEvt) return fromEvt;
    }
    return this.activeAdapter;
  }

  private onFocusIn = (e: FocusEvent): void => {
    const targetEl = getEventTargetElement(e);
    if (this.isInsideOurUi(targetEl)) return;
    const adapter = resolveEditorAdapter(targetEl) ?? resolveEditorAdapter(getDeepActiveElement());
    if (!adapter) return;

    this.activeAdapter = adapter;
    const runtime = this.getOrCreateRuntime(adapter);
    const currentText = adapter.readText();
    const state = runtime.machine.getState();

    if (
      !currentText.trim() &&
      !state.sourceText.trim() &&
      this.isFeatureActive() &&
      this.settings.composeEnabled &&
      this.settings.draftPersistenceEnabled
    ) {
      const fp = adapter.getFingerprint();
      void this.draftStore
        .getDraft(fp, this.settings.draftTtlHours)
        .then((draft) => {
          if (!draft || this.activeAdapter?.element !== adapter.element) return;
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
        });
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
        if (this.pill.kind === 'draft') {
          this.availableDraft = null;
          this.hidePill();
        }
      }
    }, 120);
  };

  private onCompositionStart = (e: CompositionEvent): void => {
    const targetEl = getEventTargetElement(e);
    if (this.isInsideOurUi(targetEl)) return;
    const adapter = resolveEditorAdapter(targetEl);
    if (!adapter) return;
    const runtime = this.getOrCreateRuntime(adapter);
    runtime.isComposing = true;
    this.executeCommands(runtime, runtime.machine.onCancelTranslation().commands);
  };

  private onCompositionEnd = (e: CompositionEvent): void => {
    const targetEl = getEventTargetElement(e);
    if (this.isInsideOurUi(targetEl)) return;
    const adapter = resolveEditorAdapter(targetEl);
    if (!adapter || !this.isFeatureActive() || !this.settings.composeEnabled) return;
    const runtime = this.getOrCreateRuntime(adapter);
    runtime.isComposing = false;
    this.activeAdapter = adapter;

    const text = adapter.readText();
    const res = runtime.machine.onCompositionEnd(text, {
      targetLang: this.effectiveSite.composeTargetLang,
      autoTranslate: this.effectiveSite.composeAutoFill,
    });
    this.executeCommands(runtime, res.commands);
  };

  private onInput = (e: Event): void => {
    const targetEl = getEventTargetElement(e);
    if (this.isInsideOurUi(targetEl)) return;
    const adapter = resolveEditorAdapter(targetEl);
    if (!adapter || !this.isFeatureActive() || !this.settings.composeEnabled) return;

    const runtime = this.getOrCreateRuntime(adapter);
    const text = adapter.readText();

    // Echo-loop guard
    if (runtime.isProgrammaticWrite) return;
    if (runtime.lastWrittenText !== null && text === runtime.lastWrittenText) {
      return;
    }
    runtime.lastWrittenText = null;
    this.activeAdapter = adapter;

    if (this.pill.kind === 'draft') {
      this.availableDraft = null;
      this.hidePill();
    }

    const res = runtime.machine.onUserInput(text, {
      isComposing: runtime.isComposing,
      targetLang: this.effectiveSite.composeTargetLang,
      autoTranslate: this.effectiveSite.composeAutoFill,
    });
    this.executeCommands(runtime, res.commands);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.isFeatureActive() || e.isComposing) return;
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

    if (matchesHotkey(e, hotkeys.toggleAutoFill)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const next = !this.effectiveSite.composeAutoFill;
      void updateSiteOverride(this.hostname, { composeAutoFill: next });
      this.showPill(
        {
          kind: 'toast',
          message: next ? '已开启当前站点自动填入' : '已关闭自动填入（按快捷键原地翻译）',
          toggleAction: null,
          draft: null,
        },
        2600,
      );
      return;
    }

    if (matchesHotkey(e, hotkeys.triggerTranslate)) {
      const sel = this.getSelectionInfo();
      if (sel) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.openReadingAndTranslate(sel.text, sel.rect, this.effectiveSite.readingTargetLang);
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

      const res = runtime.machine.onToggleHotkey(currentText, this.effectiveSite.composeTargetLang);
      this.executeCommands(runtime, res.commands);
    }
  };

  private executeCommands(runtime: FieldRuntime, commands: SessionCommand[]): void {
    if (this.destroyed) return;
    for (const cmd of commands) {
      switch (cmd.type) {
        case 'CLEAR_TIMERS':
          this.clearRuntimeTimers(runtime);
          break;
        case 'CANCEL_TRANSLATE':
          runtime.activeHandle?.cancel();
          runtime.activeHandle = null;
          if (this.pill.kind === 'translating') {
            this.hidePill();
          }
          break;
        case 'SCHEDULE_DEBOUNCE':
          runtime.debounceTimer = window.setTimeout(() => {
            runtime.debounceTimer = null;
            const res = runtime.machine.onDebounceElapsed(cmd.revisionId);
            this.executeCommands(runtime, res.commands);
          }, this.settings.composeDebounceMs);
          break;
        case 'SCHEDULE_AUTOFILL':
          runtime.autoFillTimer = window.setTimeout(() => {
            runtime.autoFillTimer = null;
            const res = runtime.machine.onAutoFillElapsed(cmd.revisionId);
            this.executeCommands(runtime, res.commands);
          }, this.settings.composeAutoFillDelayMs);
          break;
        case 'START_TRANSLATE':
          this.runComposeTranslation(runtime, cmd.revisionId, cmd.text);
          break;
        case 'WRITE_EDITOR':
          this.writeToEditorSafely(runtime, cmd.text, cmd.targetMode);
          break;
        case 'SAVE_DRAFT':
          this.persistRuntimeDraft(runtime);
          break;
        case 'CLEAR_DRAFT':
          if (this.settings.draftPersistenceEnabled) {
            void this.draftStore.removeDraft(runtime.adapter.getFingerprint());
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
    runtime.lastWrittenText = text;
    let result;
    try {
      result = runtime.adapter.writeText(text);
    } finally {
      runtime.isProgrammaticWrite = false;
    }

    if (!result.ok) {
      runtime.lastWrittenText = null;
      const showCopyFallback = () => {
        this.showPill(
          {
            kind: 'toast',
            message:
              targetMode === 'target'
                ? '写入受限，点击复制译文'
                : '写入受限，点击复制原文',
            toggleAction: null,
            draft: null,
            copyText: text,
          },
          8000,
        );
      };

      if (navigator.clipboard?.writeText) {
        void navigator.clipboard
          .writeText(text)
          .then(() => {
            this.showPill(
              {
                kind: 'toast',
                message:
                  targetMode === 'target'
                    ? '已复制译文，请直接粘贴'
                    : '已复制原文，请直接粘贴',
                toggleAction: null,
                draft: null,
              },
              3600,
            );
          })
          .catch(() => {
            showCopyFallback();
          });
      } else {
        showCopyFallback();
      }
      return;
    }

    const hotkeyLabel = formatHotkey(this.settings.hotkeys.toggleCompose);
    if (targetMode === 'target') {
      this.showPill(
        {
          kind: 'translated',
          message: `已替换为译文 (${hotkeyLabel} 还原)`,
          toggleAction: 'to-source',
          draft: null,
        },
        3200,
      );
    } else {
      this.showPill(
        {
          kind: 'restored',
          message: `已还原原文 (${hotkeyLabel} 切回译文)`,
          toggleAction: 'to-target',
          draft: null,
        },
        2800,
      );
    }
  }

  private persistRuntimeDraft(runtime: FieldRuntime): void {
    if (!this.settings.draftPersistenceEnabled) return;
    const st = runtime.machine.getState();
    if (!st.sourceText.trim() && !st.translatedText.trim()) return;
    void this.draftStore.saveDraft(
      {
        key: runtime.adapter.getFingerprint(),
        sourceText: st.sourceText,
        translatedText: st.translatedText,
        manualTargetText: st.manualTargetText,
        url: location.href,
      },
      this.settings.draftTtlHours,
    );
  }

  private runComposeTranslation(
    runtime: FieldRuntime,
    revisionId: number,
    fullSourceText: string,
  ): void {
    runtime.activeHandle?.cancel();
    const site = this.effectiveSite;
    const segments = diffParagraphChunks(runtime.paragraphCache, fullSourceText);
    const dirtySegments = segments.filter((s) => s.dirty);

    if (dirtySegments.length === 0) {
      const assembled = reassembleParagraphs(
        segments.map((s) => ({
          text: s.cachedTranslation ?? s.source,
          separatorAfter: s.separatorAfter,
        })),
      );
      const res = runtime.machine.onTranslateDone(revisionId, assembled, {
        autoFill: site.composeAutoFill,
      });
      this.executeCommands(runtime, res.commands);
      return;
    }

    const workingTexts = segments.map((s) =>
      s.dirty ? '' : (s.cachedTranslation ?? s.source),
    );
    let dirtyCursor = 0;

    const translateNextDirty = () => {
      if (runtime.machine.getState().revisionId !== revisionId) {
        if (this.pill.kind === 'translating') {
          this.hidePill();
        }
        return;
      }

      if (dirtyCursor >= dirtySegments.length) {
        const finalText = reassembleParagraphs(
          segments.map((s, idx) => ({
            text: workingTexts[idx] ?? s.source,
            separatorAfter: s.separatorAfter,
          })),
        );
        if (!finalText.trim()) {
          runtime.activeHandle = null;
          runtime.machine.onTranslateError(revisionId, 'PROVIDER_ERROR', '模型返回内容为空，请重试');
          this.showPill(
            {
              kind: 'error',
              message: '模型返回内容为空，请重试',
              toggleAction: null,
              draft: null,
            },
            4500,
          );
          return;
        }
        runtime.paragraphCache = segments.map((s, idx) => ({
          source: s.source,
          translated: workingTexts[idx] ?? s.source,
        }));
        runtime.activeHandle = null;
        if (this.pill.kind === 'translating') this.hidePill();
        const res = runtime.machine.onTranslateDone(revisionId, finalText, {
          autoFill: site.composeAutoFill,
        });
        this.executeCommands(runtime, res.commands);
        return;
      }

      const seg = dirtySegments[dirtyCursor];
      if (!seg) return;
      const prevSeg = seg.index > 0 ? segments[seg.index - 1]?.source : undefined;
      const nextSeg =
        seg.index < segments.length - 1 ? segments[seg.index + 1]?.source : undefined;

      runtime.activeHandle = this.client.translate(
        {
          mode: 'compose',
          text: seg.source,
          targetLang: site.composeTargetLang,
          tone: site.composeTone,
          contextBefore: prevSeg,
          contextAfter: nextSeg,
          domain: this.hostname,
        },
        {
          onChunk: (_delta, partial) => {
            workingTexts[seg.index] = partial;
            const combined = reassembleParagraphs(
              segments.map((s, idx) => ({
                text: workingTexts[idx] || (s.dirty ? '...' : s.source),
                separatorAfter: s.separatorAfter,
              })),
            );
            runtime.machine.onTranslateChunk(revisionId, combined);
          },
          onDone: (doneText) => {
            if (!doneText.trim()) {
              runtime.activeHandle = null;
              runtime.machine.onTranslateError(
                revisionId,
                'PROVIDER_ERROR',
                '模型返回内容为空，请检查模型配置',
              );
              this.showPill(
                {
                  kind: 'error',
                  message: '模型返回内容为空，请检查模型配置',
                  toggleAction: null,
                  draft: null,
                },
                4500,
              );
              return;
            }
            workingTexts[seg.index] = doneText;
            dirtyCursor += 1;
            translateNextDirty();
          },
          onError: (code, message) => {
            runtime.activeHandle = null;
            runtime.machine.onTranslateError(revisionId, code, message);
            if (code !== 'ABORTED') {
              const errMsg =
                code === 'NO_API_KEY' || code === 'AUTH_ERROR'
                  ? '请点击右上角 SuiLingo 图标配置 API Key'
                  : message;
              this.showPill(
                {
                  kind: 'error',
                  message: errMsg,
                  toggleAction: null,
                  draft: null,
                },
                4500,
              );
            } else if (this.pill.kind === 'translating') {
              this.hidePill();
            }
          },
        },
      );
    };

    this.showPill(
      {
        kind: 'translating',
        message: '正在翻译…',
        toggleAction: null,
        draft: null,
      },
      null,
    );
    translateNextDirty();
  }

  // ==================== UI Action Handlers ====================

  toggleComposeView = (): void => {
    const adapter = this.resolveLiveAdapter();
    if (!adapter) return;
    const runtime = this.getOrCreateRuntime(adapter);
    const res = runtime.machine.onToggleHotkey(adapter.readText(), this.effectiveSite.composeTargetLang);
    this.executeCommands(runtime, res.commands);
  };

  triggerImmediateComposeTranslate = (adapterOverride?: EditorAdapter): void => {
    const adapter = adapterOverride ?? this.resolveLiveAdapter();
    if (!adapter) return;
    const runtime = this.getOrCreateRuntime(adapter);
    const res = runtime.machine.onForceTranslate(adapter.readText(), this.effectiveSite.composeTargetLang);
    this.executeCommands(runtime, res.commands);
  };

  restoreAvailableDraft = (): void => {
    const adapter = this.resolveLiveAdapter();
    if (!adapter || !this.availableDraft) return;
    const runtime = this.getOrCreateRuntime(adapter);
    const draft = this.availableDraft;
    this.availableDraft = null;
    const res = runtime.machine.onRestoreDraft(draft);
    this.executeCommands(runtime, res.commands);
    this.hidePill();
  };
}
