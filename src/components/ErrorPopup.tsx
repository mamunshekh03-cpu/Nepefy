import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';

export interface ErrorPopupModalProps {
  open: boolean;
  message: string;
  title?: string;
  onClose: () => void;
}

/**
 * Project-wide wrong/error message popup.
 * Inline top banners-এর বদলে centered popup box হিসেবে error দেখায়।
 * সব main view-এর notice system থেকে err হলে এই popup-ই খোলে।
 */
export const ErrorPopupModal: React.FC<ErrorPopupModalProps> = ({
  open,
  message,
  title = 'Something went wrong',
  onClose,
}) => {
  useHistoryOverlay(open, onClose, 'error-popup');

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-[#ff3b3b]/40 bg-[#170607] p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#ff3b3b]/15 text-[#ff5b5b]">
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] leading-[20px] font-bold text-[#ffb3b3]">{title}</h3>
            <p className="mt-1 text-[13px] leading-[19px] text-[#ff7a7a]">{message}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss error"
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#ff8a8a] transition-colors hover:bg-[#ff3b3b]/15 hover:text-[#ffb3b3]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#ff3b3b] px-4 py-2 text-[13px] leading-[18px] font-bold text-white transition-all hover:bg-[#ff5252] active:scale-95"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
};

export interface SuccessPopupModalProps {
  open: boolean;
  message: string;
  title?: string;
  onClose: () => void;
  autoCloseMs?: number;
}

/**
 * Centered success popup modal (matches ErrorPopupModal styling).
 * Used in Admin Console so Save/Update actions never shift the page layout.
 */
export const SuccessPopupModal: React.FC<SuccessPopupModalProps> = ({
  open,
  message,
  title = 'Saved successfully',
  onClose,
  autoCloseMs = 3000,
}) => {
  useHistoryOverlay(open, onClose, 'success-popup');

  useEffect(() => {
    if (!open || !autoCloseMs) return;
    const timer = window.setTimeout(onClose, autoCloseMs);
    return () => window.clearTimeout(timer);
  }, [open, autoCloseMs, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="status"
      aria-live="polite"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-[#3FE397]/40 bg-[#07150f] p-5 shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#3FE397]/15 text-[#3FE397]">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] leading-[20px] font-bold text-[#c7ffe2]">{title}</h3>
            <p className="mt-1 text-[13px] leading-[19px] text-[#7ef0b9]">{message}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss message"
            className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[#7ef0b9] transition-colors hover:bg-[#3FE397]/15 hover:text-[#c7ffe2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#3FE397] px-4 py-2 text-[13px] leading-[18px] font-bold text-[#04140d] transition-all hover:bg-[#62eba9] active:scale-95"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
};

const ERROR_POPUP_EVENT = 'nepefy:error-popup';

/** যেকোনো component থেকে global error popup দেখাতে: showErrorPopup('মেসেজ') */
export function showErrorPopup(message: string): void {
  if (typeof window === 'undefined' || !message?.trim()) return;
  window.dispatchEvent(new CustomEvent(ERROR_POPUP_EVENT, { detail: { message } }));
}

/** App root-এ একবার mount করলেই পুরো project-এ popup কাজ করবে। */
export const GlobalErrorPopup: React.FC = () => {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      if (detail?.message?.trim()) setMessage(detail.message);
    };
    window.addEventListener(ERROR_POPUP_EVENT, handler);
    return () => window.removeEventListener(ERROR_POPUP_EVENT, handler);
  }, []);

  return (
    <ErrorPopupModal open={!!message} message={message || ''} onClose={() => setMessage(null)} />
  );
};
