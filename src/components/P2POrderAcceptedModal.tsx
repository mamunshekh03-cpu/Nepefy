import React, { useEffect, useState } from 'react';
import { Check, Clock, Copy, MessageSquare, ShieldCheck } from 'lucide-react';
import { formatUsd } from '../lib/api';
import { formatFiatAmount } from '../lib/currencies';
import type { P2POrder } from '../types';

interface P2POrderAcceptedModalProps {
  order: P2POrder;
  /** Open the order room. */
  onViewDetails: () => void;
  /** Open the order room straight into the chat. */
  onChat: () => void;
  /** Go back to the P2P orders list. */
  onBackToOrders: () => void;
  /** Dismiss the sheet (backdrop tap). */
  onDismiss: () => void;
}

/** Seller confirmation sheet shown right after accepting a new P2P order request. */
export const P2POrderAcceptedModal: React.FC<P2POrderAcceptedModalProps> = ({
  order,
  onViewDetails,
  onChat,
  onBackToOrders,
  onDismiss,
}) => {
  const [copied, setCopied] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const cur = String(order.fiat_currency || 'USD').toUpperCase();
  const remainingMs = order.expires_at ? Math.max(0, Date.parse(order.expires_at) - nowMs) : 0;
  const countdownLabel = `${String(Math.floor(remainingMs / 60000)).padStart(2, '0')}:${String(
    Math.floor((remainingMs % 60000) / 1000),
  ).padStart(2, '0')}`;

  const copyOrderId = () => {
    navigator.clipboard?.writeText(`#${order.id}`).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Order accepted"
        onClick={(e) => e.stopPropagation()}
        className="nepefy-animate-modal-enter w-full max-w-[430px] bg-[#030304] border-t sm:border border-[#16181f] rounded-t-2xl sm:rounded-2xl p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-7 shadow-2xl flex flex-col gap-4 max-h-[92dvh] overflow-y-auto"
      >
        {/* Drag handle (mobile) */}
        <div className="w-10 h-1 bg-[#333] rounded-full mx-auto -mt-1 sm:hidden shrink-0" />

        {/* Header */}
        <div className="flex flex-col items-center text-center gap-3">
          <div className="flex items-center justify-center w-16 h-16 rounded-full bg-[#059669]/15 ring-8 ring-[#059669]/5">
            <div className="w-11 h-11 rounded-full bg-[#059669] flex items-center justify-center">
              <Check className="w-6 h-6 text-black" strokeWidth={3} />
            </div>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#f4f5f7]">Order Accepted</h2>
            <p className="text-xs leading-relaxed text-[#a1a5b4] max-w-[310px] mx-auto">
              You have accepted the P2P order. Waiting for{' '}
              <span className="text-[#f4f5f7] font-medium">{order.buyer_name}</span> to complete the payment.
            </p>
          </div>
        </div>

        {/* Order summary */}
        <div className="bg-[#000000] border border-[#16181f] rounded-xl p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Order ID</span>
            <button
              type="button"
              onClick={copyOrderId}
              title="Copy Order ID"
              className="inline-flex items-center gap-1.5 text-[#f4f5f7] hover:text-[#ffb732] transition-colors font-medium font-mono-tabular"
            >
              <span>#{order.id}</span>
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#059669]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#a1a5b4]" />
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Buyer</span>
            <span className="inline-flex items-center gap-1.5 text-[#f4f5f7] font-medium min-w-0">
              <span className="truncate">{order.buyer_name}</span>
              <ShieldCheck className="w-4 h-4 text-[#ffb732] shrink-0" />
            </span>
          </div>

          <div className="border-t border-[#16181f]" />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Crypto in Escrow</span>
            <span className="text-sm font-bold text-[#059669] font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Fiat to Receive</span>
            <span className="text-sm font-bold text-[#ffb732] font-mono-tabular">
              {formatFiatAmount(order.fiat_total, cur)} {cur}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Payment Method</span>
            <span className="text-[#f4f5f7] font-semibold">{order.payment_method}</span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Payment Time Limit</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ffb732]/15 border border-[#ffb732]/30 text-[#ffb732]">
              <Clock className="w-3.5 h-3.5" />
              <span className="text-[11px] font-semibold font-mono-tabular">{countdownLabel}</span>
            </span>
          </div>
        </div>

        {/* Escrow security notice */}
        <div className="flex items-start gap-2.5 bg-[#030304] border border-[#16181f] rounded-lg p-3">
          <ShieldCheck className="w-[18px] h-[18px] text-[#059669] shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed text-[#f4f5f7]">
            {formatUsd(order.amount_vusd)} USDT is safely locked in escrow. Do not release crypto until you
            confirm receipt of {formatFiatAmount(order.fiat_total, cur)} {cur} in your {order.payment_method}{' '}
            account.
          </p>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onViewDetails}
            className="w-full h-12 rounded-lg bg-[#ffb732] hover:bg-[#ffb732] text-black text-sm font-bold transition-all active:scale-[0.98]"
          >
            View Order Details
          </button>
          <button
            type="button"
            onClick={onChat}
            className="w-full h-12 rounded-lg bg-[#030304] hover:bg-[#333] border border-[#16181f] text-[#f4f5f7] text-sm font-semibold transition-all active:scale-[0.98] flex items-center justify-center gap-2"
          >
            <MessageSquare className="w-4 h-4" />
            <span>Chat with Buyer</span>
          </button>
          <button
            type="button"
            onClick={onBackToOrders}
            className="w-full py-2 text-center text-sm font-medium text-[#f4f5f7] hover:text-[#f4f5f7] transition-colors"
          >
            Back to P2P Orders
          </button>
        </div>
      </div>
    </div>
  );
};
