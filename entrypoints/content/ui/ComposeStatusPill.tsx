import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  History,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { formatHotkey } from '@/core/hotkey';
import type { HotkeyBinding } from '@/shared/types';
import type { ComposePillState } from '../controller';

interface ComposeStatusPillProps {
  state: ComposePillState;
  toggleHotkey: HotkeyBinding;
  onToggleView: () => void;
  onRestoreDraft: () => void;
  onDismiss: () => void;
}

const icons = {
  translating: Loader2, translated: CheckCircle2, restored: RotateCcw,
  draft: History, error: AlertCircle, toast: Sparkles,
};

export const ComposeStatusPill: React.FC<ComposeStatusPillProps> = ({
  state,
  toggleHotkey,
  onToggleView,
  onRestoreDraft,
  onDismiss,
}) => {
  if (!state.visible) return null;

  const hotkeyLabel = formatHotkey(toggleHotkey);
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  const Icon = icons[state.kind];
  const color = state.kind === 'error' ? 'danger' : state.kind === 'translated' ? 'success' : 'accent';
  const spinning = state.kind === 'translating';
  const size = ['translating', 'translated', 'error'].includes(state.kind) ? 14 : 13;

  const handleCopyFallback = () => {
    if (!state.copyText) return;
    void navigator.clipboard?.writeText(state.copyText).finally(() => {
      onDismiss();
    });
  };

  return (
    <div className="sl-interactive sl-micro-pill-wrap" onMouseDown={keepFocus}>
      <div className={`sl-micro-pill ${state.kind === 'error' ? 'error' : ''}`}>
        <span className={`sl-pill-icon ${color}`}>
          <Icon size={size} className={spinning ? 'sl-spin' : undefined} />
        </span>
        <span className="sl-pill-text" title={state.message}>
          {state.message}
        </span>

        {state.copyText ? (
          <button
            type="button"
            className="sl-pill-action primary"
            onMouseDown={keepFocus}
            onClick={handleCopyFallback}
          >
            <Copy size={11} />
            <span>复制</span>
          </button>
        ) : state.kind === 'draft' ? (
          <button
            type="button"
            className="sl-pill-action primary"
            onMouseDown={keepFocus}
            onClick={onRestoreDraft}
          >
            恢复草稿
          </button>
        ) : state.toggleAction ? (
          <button
            type="button"
            className="sl-pill-action"
            onMouseDown={keepFocus}
            onClick={onToggleView}
          >
            <span>{state.toggleAction === 'to-source' ? '还原' : '译文'}</span>
            <span className="sl-kbd">{hotkeyLabel}</span>
          </button>
        ) : null}

        <button
          type="button"
          className="sl-icon-btn"
          onMouseDown={keepFocus}
          onClick={onDismiss}
          title="关闭"
        >
          <X size={12} />
        </button>
      </div>
    </div>
  );
};
