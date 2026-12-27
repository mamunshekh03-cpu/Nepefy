import React, { useState } from 'react';
import { BellRing, Check, Copy, MessageSquare, ShieldCheck, X } from 'lucide-react';
import { formatUsd } from '../lib/api';
import { formatFiatAmount } from '../lib/currencies';
import type { P2POrder } from '../types';

interface P2PNewOrderModalProps {
  order: P2POrder;
  /** Open the order room (escrow is already locked server-side). */
  onAccept: () => void;
  /** Open the order room straight into the chat. */
  onChat: () => void;
  /** Dismiss the modal (order stays in the Orders list). */
  onDismiss: () => void;
  /**
   * Decline the order request (seller only). The server refunds the escrow,
   * cancels the order and sends the buyer an "Order Declined" message.
   */
  onDecline?: () => void;
}

/** Seller-facing "New P2P Order Request" modal shown the moment a buyer creates an order. */
export const P2PNewOrderModal: React.FC<P2PNewOrderModalProps> = ({ order, onAccept, onChat, onDismiss, onDecline }) => {
  const [copied, setCopied] = useState(false);
  const [declining, setDeclining] = useState(false);

  const cur = String(order.fiat_currency || 'USD').toUpperCase();

  const copyOrderId = () => {
    navigator.clipboard?.writeText(`#${order.id}`).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-[2px] flex items-stretch sm:items-center justify-center p-0 sm:p-4"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New P2P order request"
        onClick={(e) => e.stopPropagation()}
        className="nepefy-animate-modal-enter w-full max-w-sm bg-[#030304] border-0 sm:border border-[#16181f] rounded-none sm:rounded-xl p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-5 shadow-2xl h-full sm:h-auto max-h-none sm:max-h-[92dvh] overflow-y-auto flex flex-col"
      >
        {/* Mobile full-screen header */}
        <div className="flex items-center justify-between gap-2 -mt-1 mb-3 sm:hidden">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#a1a5b4]">Order Request</span>
          <button
            type="button"
            aria-label="Close"
            onClick={onDismiss}
            className="-mr-1.5 flex h-9 w-9 items-center justify-center rounded-full text-[#a1a5b4] transition-colors hover:bg-[#030304] hover:text-[#f4f5f7]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {/* Icon + heading */}
        <div className="flex flex-col items-center text-center mb-4">
          <div className="relative mb-3.5">
            <div className="w-14 h-14 rounded-full bg-[#ffb732]/15 border border-[#ffb732]/30 flex items-center justify-center">
              <BellRing className="w-7 h-7 text-[#ffb732]" />
            </div>
            <span className="absolute top-0.5 right-0.5 flex h-3.5 w-3.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10b981] opacity-75" />
              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-[#10b981] border-2 border-[#030304]" />
            </span>
          </div>
          <h2 className="text-base font-bold text-[#f4f5f7] mb-1.5">New P2P Order Request</h2>
          <p className="text-xs leading-relaxed text-[#a1a5b4]">
            Buyer (<span className="text-[#f4f5f7] font-medium">{order.buyer_name}</span>) wants to buy{' '}
            <span className="text-[#f4f5f7] font-medium font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>{' '}
            from you for{' '}
            <span className="text-[#f4f5f7] font-medium font-mono-tabular">
              {formatFiatAmount(order.fiat_total, cur)} {cur}
            </span>
            .
          </p>
        </div>

        {/* Order summary */}
        <div className="bg-[#000000] border border-[#16181f] rounded-lg p-3.5 space-y-2.5 text-xs mb-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Order ID</span>
            <button
              type="button"
              onClick={copyOrderId}
              title="Copy Order ID"
              className="inline-flex items-center gap-1.5 text-[#f4f5f7] hover:text-[#ffb732] transition-colors font-mono-tabular"
            >
              <span>#{order.id}</span>
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#10b981]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#a1a5b4]" />
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Buyer</span>
            <span className="inline-flex items-center gap-1 text-[#f4f5f7] font-medium min-w-0">
              <span className="truncate">{order.buyer_name}</span>
              <ShieldCheck className="w-4 h-4 text-[#ffb732] shrink-0" />
            </span>
          </div>

          <div className="h-px bg-[#030304]" />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Crypto Amount</span>
            <span className="text-sm font-bold text-[#10b981] font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Fiat Amount</span>
            <span className="text-sm font-bold text-[#ffb732] font-mono-tabular">
              {formatFiatAmount(order.fiat_total, cur)} {cur}
            </span>
          </div>

          <div className="h-px bg-[#030304]" />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#a1a5b4]">Payment Method</span>
            <span className="inline-flex items-center gap-1.5 text-[#f4f5f7] font-medium">
              <span className="w-1.5 h-3.5 rounded-full bg-[#ffb732]" />
              {order.payment_method}
            </span>
          </div>
        </div>

        {/* Escrow banner */}
        <div className="bg-[#ffb732]/10 border border-[#ffb732]/30 rounded-lg p-3 flex items-start gap-2.5 mb-4">
          <ShieldCheck className="w-[18px] h-[18px] text-[#ffb732] shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed text-[#f4f5f7]">
            <span className="font-semibold text-[#f4f5f7] font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>{' '}
            is locked in escrow. Wait for the buyer to complete payment before releasing.
          </p>
        </div>

        {/* Actions */}
        <div className="mt-auto flex flex-col gap-2.5 pt-2">
          <button
            type="button"
            onClick={onAccept}
            className="w-full h-12 rounded-lg bg-[#ffb732] hover:bg-[#ffb732] text-black text-sm font-bold transition-all active:scale-[0.98]"
          >
            Accept Order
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
            disabled={declining}
            onClick={() => {
              setDeclining(true);
              (onDecline ?? onDismiss)();
            }}
            className="w-full py-2 font-medium text-sm text-[#f4f5f7] hover:text-[#f4f5f7] transition-colors disabled:opacity-60"
          >
            {declining ? 'Declining...' : 'Decline Order'}
          </button>
        </div>
      </div>
    </div>
  );
};
