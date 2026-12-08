import React, { useEffect, useRef, useState } from 'react';
import { computePosition, flip, offset, shift, type VirtualElement } from '@floating-ui/dom';
import { Check, Copy, Eye, EyeOff, Loader2, Pin, PinOff, X } from 'lucide-react';
import { LANGUAGES } from '@/shared/constants';
import type { LanguageCode } from '@/shared/types';
import type { ReadingUiState } from '../controller';

interface ReadingCardProps {
  state: ReadingUiState;
  onExpandPill: () => void;
  onClose: () => void;
  onTogglePin: () => void;
  onToggleOriginal: () => void;
  onChangeTargetLang: (lang: LanguageCode) => void;
}

export const ReadingCard: React.FC<ReadingCardProps> = ({
  state,
  onExpandPill,
  onClose,
  onTogglePin,
  onToggleOriginal,
  onChangeTargetLang,
}) => {
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ x: number; y: number }>({ x: 16, y: 16 });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!state.visible || !state.rect || !floatingRef.current) return;
    const rect = state.rect;
    const virtualEl: VirtualElement = {
      getBoundingClientRect: () => rect,
    };

    void computePosition(virtualEl, floatingRef.current, {
      strategy: 'fixed',
      placement: 'bottom-start',
      middleware: [offset(8), flip({ padding: 12 }), shift({ padding: 12 })],
    }).then(({ x, y }) => {
      setCoords({ x, y });
    });
  }, [state.visible, state.rect, state.mode, state.translatedText, state.showOriginal]);

  if (!state.visible) return null;

  const style: React.CSSProperties = {
    position: 'fixed',
    left: `${Math.round(coords.x)}px`,
    top: `${Math.round(coords.y)}px`,
    margin: 0,
  };

  if (state.mode === 'pill') {
    return (
      <div ref={floatingRef} className="sl-interactive" style={style}>
        <button
          type="button"
          className="sl-trigger-pill"
          onClick={onExpandPill}
          title="查看划词译文"
        >
          <span className="sl-trigger-dot">译</span>
          <span>翻译</span>
        </button>
      </div>
    );
  }

  const handleCopy = () => {
    if (!state.translatedText) return;
    void navigator.clipboard?.writeText(state.translatedText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div ref={floatingRef} className="sl-interactive sl-card" style={style}>
      <div className="sl-card-head">
        <div className="sl-head-left">
          <span className="sl-brand-dot" />
          <select
            className="sl-select"
            value={state.targetLang}
            onChange={(e) => onChangeTargetLang(e.target.value as LanguageCode)}
            title="阅读目标语言"
          >
            {LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
          {state.status === 'translating' && (
            <Loader2 size={12} className="sl-spin" color="var(--sl-accent)" />
          )}
        </div>

        <div className="sl-actions">
          {state.translatedText ? (
            <button
              type="button"
              className={`sl-icon-btn ${copied ? 'active' : ''}`}
              onClick={handleCopy}
              title={copied ? '已复制' : '复制译文'}
            >
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
          ) : null}
          <button
            type="button"
            className={`sl-icon-btn ${state.showOriginal ? 'active' : ''}`}
            onClick={onToggleOriginal}
            title={state.showOriginal ? '隐藏原文' : '原文对照'}
          >
            {state.showOriginal ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>
          <button
            type="button"
            className={`sl-icon-btn ${state.pinned ? 'active' : ''}`}
            onClick={onTogglePin}
            title={state.pinned ? '取消固定' : '固定'}
          >
            {state.pinned ? <Pin size={13} /> : <PinOff size={13} />}
          </button>
          <button type="button" className="sl-icon-btn" onClick={onClose} title="关闭">
            <X size={13} />
          </button>
        </div>
      </div>

      <div className="sl-card-body">
        {state.showOriginal && <div className="sl-quote">{state.sourceText}</div>}

        {state.status === 'error' ? (
          <div className="sl-error-inline">
            {state.errorCode === 'NO_API_KEY' || state.errorCode === 'AUTH_ERROR'
              ? '请点击浏览器右上角 SuiLingo 图标配置 API Key'
              : (state.errorMessage ?? '翻译失败，请稍后重试')}
          </div>
        ) : state.translatedText ? (
          <div className="sl-translation">{state.translatedText}</div>
        ) : (
          <div className="sl-muted-text">
            <Loader2 size={13} className="sl-spin" />
            <span>正在生成译文…</span>
          </div>
        )}
      </div>
    </div>
  );
};
