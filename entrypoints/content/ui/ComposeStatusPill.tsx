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

  const icon = (() => {
    switch (state.kind) {
      case 'translating':
        return (
          <span className="sl-pill-icon accent">
            <Loader2 size={14} className="sl-spin" />
          </span>
        );
      case 'translated':
        return (
          <span className="sl-pill-icon success">
            <CheckCircle2 size={14} />
          </span>
        );
      case 'restored':
        return (
          <span className="sl-pill-icon accent">
            <RotateCcw size={13} />
          </span>
        );
      case 'draft':
        return (
          <span className="sl-pill-icon accent">
            <History size={13} />
          </span>
        );
      case 'error':
        return (
          <span className="sl-pill-icon danger">
            <AlertCircle size={14} />
          </span>
        );
      default:
        return (
          <span className="sl-pill-icon accent">
            <Sparkles size={13} />
          </span>
        );
    }
  })();

  const handleCopyFallback = () => {
    if (!state.copyText) return;
    void navigator.clipboard?.writeText(state.copyText).finally(() => {
      onDismiss();
    });
  };

  return (
    <div className="sl-interactive sl-micro-pill-wrap" onMouseDown={keepFocus}>
      <div className={`sl-micro-pill ${state.kind === 'error' ? 'error' : ''}`}>
        {icon}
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
            <span>{state.toggleAction === 'to-source' ? '还原原文' : '切回译文'}</span>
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
