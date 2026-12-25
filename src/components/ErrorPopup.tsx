import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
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
