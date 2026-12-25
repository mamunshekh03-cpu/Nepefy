import React, { useEffect, useState } from 'react';
import { Check, Copy, Lock, ShieldCheck, X } from 'lucide-react';
import { formatUsd } from '../lib/api';
import { LoadingBars } from './LoadingBars';
import { formatFiatAmount } from '../lib/currencies';
import type { P2POrder } from '../types';
import type { SensitiveActionAuthPayload } from './SecurityConfirmModal';

interface P2PReleaseConfirmModalProps {
  open: boolean;
  order: P2POrder;
  cur: string;
  authenticatorEnabled: boolean;
  buyerReceipt?: string | null;
  onClose: () => void;
  onConfirm: (auth: SensitiveActionAuthPayload) => Promise<void>;
}

export const P2PReleaseConfirmModal: React.FC<P2PReleaseConfirmModalProps> = ({
  open,
  order,
  cur,
  authenticatorEnabled,
  buyerReceipt,
  onClose,
  onConfirm,
}) => {
  const [verified, setVerified] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) {
      setVerified(false);
      setCode('');
      setPassword('');
      setError(null);
      setBusy(false);
      setPreview(null);
      setCopied(false);
    }
  }, [open]);

  if (!open) return null;

  const fiatText = `${formatFiatAmount(order.fiat_total, cur)} ${cur}`;
  const canConfirm = verified && !busy && (authenticatorEnabled ? code.length === 6 : password.length > 0);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const digits = (text || '').replace(/\D/g, '').slice(0, 6);
      if (digits) setCode(digits);
    } catch {
      /* clipboard permission denied — user types manually */
    }
  };

  const handleCopyTrx = async () => {
    const trx = order.payment_reference || '';
    try {
      await navigator.clipboard.writeText(trx);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };

  const handleConfirm = async () => {
    if (!verified) {
      setError('Please confirm you have verified the fiat payment in your account.');
      return;
    }
    if (authenticatorEnabled ? code.length !== 6 : !password) {
      setError(
        authenticatorEnabled
          ? 'Enter the 6-digit Authenticator code.'
          : 'Enter your Account Password to confirm.',
      );
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onConfirm(authenticatorEnabled ? { totp_code: code } : { password });
    } catch (err: any) {
      setError(err?.message || 'Release failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={() => !busy && onClose()}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[calc(100dvh-1.5rem)] overflow-y-auto bg-[#0d0d0d] border border-[#4f4633]/50 rounded-xl shadow-2xl px-4 pt-4 pb-5 flex flex-col gap-4 my-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#E2E2EA]">Confirm &amp; Release Crypto</h2>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close"
            className="-mr-1.5 w-11 h-11 rounded-lg flex items-center justify-center text-[#9B8F79] hover:bg-[#171717] hover:text-[#E2E2EA] active:scale-95 transition-all"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 px-3 py-2 text-[11px] leading-relaxed text-[#ffb4ab]">
            {error}
          </div>
        )}

        {/* Security warning */}
        <div className="bg-[#F0B90B]/10 border border-[#F0B90B]/30 rounded-xl p-3 flex items-start gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[#F0B90B] shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed text-[#E2E2EA]">
            Log into your <span className="font-semibold text-[#F0B90B]">{order.payment_method}</span> account and
            verify you have received the full{' '}
            <span className="font-semibold text-[#F0B90B] font-mono-tabular">{fiatText}</span> before releasing
            crypto.{' '}
            <span className="text-[#9B8F79]">Once released, crypto cannot be recovered.</span>
          </p>
        </div>

        {/* Order summary */}
        <div className="bg-[#0a0a0a] border border-[#4f4633]/40 rounded-xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#9B8F79]">Order ID</span>
            <span className="text-[#E2E2EA] font-mono-tabular truncate">#{order.id}</span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#9B8F79]">Buyer</span>
            <span className="inline-flex items-center gap-1 text-[#E2E2EA] font-medium truncate">
              {order.buyer_name}
              <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
            </span>
          </div>
          <div className="h-px bg-[#4f4633]/30" />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#9B8F79]">Fiat Received</span>
            <span className="text-sm font-bold text-[#3FE397] font-mono-tabular">{fiatText}</span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#9B8F79]">Crypto to Release</span>
            <span className="text-[#E2E2EA] font-semibold font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#9B8F79]">Payment Method</span>
            <span className="inline-flex items-center gap-1.5 text-[#E2E2EA]">
              <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
              {order.payment_method}
            </span>
          </div>
        </div>

        {/* Buyer payment proof */}
        <div className="bg-[#171717] border border-[#3FE397]/25 rounded-xl p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-[#9B8F79]">Buyer TrxID / Reference</span>
            <button
              type="button"
              onClick={handleCopyTrx}
              className="inline-flex items-center gap-1.5 text-[#F0B90B] hover:text-[#FFD87F] transition-colors"
            >
              <span className="text-[11px] font-bold font-mono-tabular truncate max-w-[180px]">
                {order.payment_reference || '—'}
              </span>
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
          {buyerReceipt ? (
            <button type="button" onClick={() => setPreview(buyerReceipt)} className="block w-full text-left">
              <img
                src={buyerReceipt}
                alt="Buyer payment receipt"
                className="w-full h-24 object-cover rounded-lg border border-[#262626] bg-black"
              />
              <span className="mt-1 block text-[10px] text-[#9B8F79]">Buyer receipt — tap to view full size</span>
            </button>
          ) : (
            <p className="text-[10px] leading-relaxed text-[#9B8F79]">
              No receipt uploaded. Match the TrxID above in your {order.payment_method} account.
            </p>
          )}
        </div>

        {/* Verification checkbox */}
        <label className="flex items-start gap-3 cursor-pointer select-none">
          <span className="relative flex items-center justify-center mt-0.5 shrink-0">
            <input
              type="checkbox"
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
              className="sr-only"
            />
            <span
              className={`w-5 h-5 rounded border-[1.5px] flex items-center justify-center transition-colors ${
                verified ? 'bg-[#F0B90B] border-[#F0B90B]' : 'bg-transparent border-[#4f4633]'
              }`}
            >
              {verified && <Check className="w-3.5 h-3.5 text-[#111319]" strokeWidth={3.5} />}
            </span>
          </span>
          <span className="text-[11px] leading-snug text-[#E2E2EA]">
            I have logged into my {order.payment_method} account and verified that{' '}
            <span className="font-semibold font-mono-tabular">{fiatText}</span> has been credited.
          </span>
        </label>

        {/* 2FA / password */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] font-medium text-[#D3C5AC]">
              {authenticatorEnabled ? 'Google Authenticator (2FA)' : 'Account Password'}
            </label>
            <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-semibold">
              Required
            </span>
          </div>
          <div className="relative flex items-center">
            {authenticatorEnabled ? (
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter 6-digit code"
                className="w-full h-12 bg-[#171717] border border-[#4f4633]/60 rounded-lg pl-3.5 pr-16 text-sm text-[#E2E2EA] placeholder:text-[#9B8F79]/60 focus:outline-none focus:border-[#F0B90B] font-mono-tabular tracking-widest transition-colors"
              />
            ) : (
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter account password"
                className="w-full h-12 bg-[#171717] border border-[#4f4633]/60 rounded-lg pl-3.5 pr-16 text-sm text-[#E2E2EA] placeholder:text-[#9B8F79]/60 focus:outline-none focus:border-[#F0B90B] transition-colors"
              />
            )}
            {authenticatorEnabled && (
              <button
                type="button"
                onClick={handlePaste}
                className="absolute right-2 px-2.5 py-1.5 rounded text-[11px] font-semibold text-[#F0B90B] hover:bg-[#F0B90B]/10 active:scale-95 transition-all"
              >
                Paste
              </button>
            )}
            {!authenticatorEnabled && (
              <Lock className="absolute right-3.5 w-4 h-4 text-[#9B8F79]" />
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirm}
            className="w-full h-12 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-50 disabled:cursor-not-allowed text-[#111319] text-sm font-bold flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
          >
            {busy ? (
              <LoadingBars />
            ) : (
              <span>Confirm &amp; Release {formatUsd(order.amount_vusd)} USDT</span>
            )}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="w-full h-10 rounded-lg text-sm font-semibold text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-[0.98] transition-all"
          >
            Cancel
          </button>
        </div>
      </div>

      {/* Receipt lightbox */}
      {preview && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            setPreview(null);
          }}
          className="fixed inset-0 z-[70] bg-black/90 flex items-center justify-center p-4"
        >
          <div onClick={(e) => e.stopPropagation()} className="relative max-w-2xl w-full">
            <button
              type="button"
              onClick={() => setPreview(null)}
              aria-label="Close receipt preview"
              className="absolute top-2 right-2 z-10 inline-flex h-11 w-11 items-center justify-center bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={preview} alt="Buyer receipt full view" className="w-full max-h-[80vh] object-contain rounded-lg" />
          </div>
        </div>
      )}
    </div>
  );
};
