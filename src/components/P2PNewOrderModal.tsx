import React, { useEffect, useState } from 'react';
import { BellRing, Check, Clock, Copy, MessageSquare, ShieldCheck } from 'lucide-react';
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
      className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New P2P order request"
        onClick={(e) => e.stopPropagation()}
        className="nepefy-animate-modal-enter w-full max-w-sm bg-[#171717] border border-[#262626] rounded-xl p-5 shadow-2xl max-h-[92dvh] overflow-y-auto"
      >
        {/* Icon + heading */}
        <div className="flex flex-col items-center text-center mb-4">
          <div className="relative mb-3.5">
            <div className="w-14 h-14 rounded-full bg-[#F0B90B]/15 border border-[#F0B90B]/30 flex items-center justify-center">
              <BellRing className="w-7 h-7 text-[#F0B90B]" />
            </div>
            <span className="absolute top-0.5 right-0.5 flex h-3.5 w-3.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#3FE397] opacity-75" />
              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-[#3FE397] border-2 border-[#171717]" />
            </span>
          </div>
          <h2 className="text-base font-bold text-[#E2E2EA] mb-1.5">New P2P Order Request</h2>
          <p className="text-xs leading-relaxed text-[#9B8F79]">
            Buyer (<span className="text-[#E2E2EA] font-medium">{order.buyer_name}</span>) wants to buy{' '}
            <span className="text-[#E2E2EA] font-medium font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>{' '}
            from you for{' '}
            <span className="text-[#E2E2EA] font-medium font-mono-tabular">
              {formatFiatAmount(order.fiat_total, cur)} {cur}
            </span>
            .
          </p>
        </div>

        {/* Order summary */}
        <div className="bg-[#0d0d0d] border border-[#262626] rounded-lg p-3.5 space-y-2.5 text-xs mb-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#9B8F79]">Order ID</span>
            <button
              type="button"
              onClick={copyOrderId}
              title="Copy Order ID"
              className="inline-flex items-center gap-1.5 text-[#E2E2EA] hover:text-[#F0B90B] transition-colors font-mono-tabular"
            >
              <span>#{order.id}</span>
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#3FE397]" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#9B8F79]">Buyer</span>
            <span className="inline-flex items-center gap-1 text-[#E2E2EA] font-medium min-w-0">
              <span className="truncate">{order.buyer_name}</span>
              <ShieldCheck className="w-4 h-4 text-[#F0B90B] shrink-0" />
            </span>
          </div>

          <div className="h-px bg-[#262626]" />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#9B8F79]">Crypto Amount</span>
            <span className="text-sm font-bold text-[#3FE397] font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#9B8F79]">Fiat Amount</span>
            <span className="text-sm font-bold text-[#F0B90B] font-mono-tabular">
              {formatFiatAmount(order.fiat_total, cur)} {cur}
            </span>
          </div>

          <div className="h-px bg-[#262626]" />

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#9B8F79]">Payment Method</span>
            <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
              <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
              {order.payment_method}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[#9B8F79]">Time Limit</span>
            <span className="inline-flex items-center gap-1.5 text-[#E2E2EA]">
              <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
              <span className="text-sm font-semibold font-mono-tabular">{countdownLabel}</span>
            </span>
          </div>
        </div>

        {/* Escrow banner */}
        <div className="bg-[#F0B90B]/10 border border-[#F0B90B]/30 rounded-lg p-3 flex items-start gap-2.5 mb-4">
          <ShieldCheck className="w-[18px] h-[18px] text-[#F0B90B] shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed text-[#D3C5AC]">
            <span className="font-semibold text-[#E2E2EA] font-mono-tabular">
              {formatUsd(order.amount_vusd)} USDT
            </span>{' '}
            is locked in escrow. Wait for the buyer to complete payment before releasing.
          </p>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onAccept}
            className="w-full h-12 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-black text-sm font-bold transition-all active:scale-[0.98]"
          >
            Accept Order
          </button>
          <button
            type="button"
            onClick={onChat}
            className="w-full h-12 rounded-lg bg-[#262626] hover:bg-[#333] border border-[#262626] text-[#E2E2EA] text-sm font-semibold transition-all active:scale-[0.98] flex items-center justify-center gap-2"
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
            className="w-full py-2 font-medium text-sm text-[#D3C5AC] hover:text-[#E2E2EA] transition-colors disabled:opacity-60"
          >
            {declining ? 'Declining...' : 'Decline Order'}
          </button>
        </div>
      </div>
    </div>
  );
};
