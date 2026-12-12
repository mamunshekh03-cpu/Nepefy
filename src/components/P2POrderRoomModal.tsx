import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ImagePlus,
  MessageSquare,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { formatFiatAmount } from '../lib/currencies';
import type { P2PMessage, P2POrder, UserProfile } from '../types';
import { GatewayLogo } from './CryptoIcon';
import { SecurityConfirmModal, type SensitiveActionAuthPayload } from './SecurityConfirmModal';
import { playNotificationSound } from '../lib/sound';

export interface P2PLiveSignal {
  seq: number;
  type: 'P2P_ORDER_CREATED' | 'P2P_RELEASE_REQUEST' | 'P2P_ORDER_UPDATED' | 'P2P_CHAT_MESSAGE';
  orderId?: string;
  order?: P2POrder;
  message?: P2PMessage;
}

interface P2POrderRoomModalProps {
  order: P2POrder;
  user: UserProfile;
  liveSignal: P2PLiveSignal | null;
  onClose: () => void;
  onOrderUpdated: (updated: P2POrder) => Promise<void> | void;
}

interface ParsedPaymentSnapshot {
  method?: string;
  account_label?: string;
  account_number?: string;
  extra_details?: string;
}

function formatCountdown(expiresAt?: string | null, nowMs?: number): { label: string; expired: boolean } {
  if (!expiresAt) return { label: '15:00', expired: false };
  const target = Date.parse(expiresAt);
  if (Number.isNaN(target)) return { label: '15:00', expired: false };
  const diffSec = Math.max(0, Math.floor((target - (nowMs ?? Date.now())) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    expired: diffSec <= 0,
  };
}

export const P2POrderRoomModal: React.FC<P2POrderRoomModalProps> = ({
  order: initialOrder,
  user,
  liveSignal,
  onClose,
  onOrderUpdated,
}) => {
  const [order, setOrder] = useState<P2POrder>(initialOrder);
  const [messages, setMessages] = useState<P2PMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Buyer Mark Paid form
  const [payRefInput, setPayRefInput] = useState(initialOrder.payment_reference || '');
  const [payReceiptData, setPayReceiptData] = useState<string | null>(null);

  // Seller Release security & confirmation
  const [sellerConfirmedReceipt, setSellerConfirmedReceipt] = useState(false);
  const [showReleaseSecurity, setShowReleaseSecurity] = useState(false);

  // Dispute form
  const [showDisputeBox, setShowDisputeBox] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');

  // Action busy state
  const [busyAction, setBusyAction] = useState(false);

  // Chat composer
  const [chatText, setChatText] = useState('');
  const [chatImage, setChatImage] = useState<string | null>(null);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  // Copy payment number feedback
  const [copiedAcc, setCopiedAcc] = useState(false);

  // Blocking success popup shown when escrow completes (stays until OK is clicked)
  const [showSuccessPopup, setShowSuccessPopup] = useState(false);
  const prevOrderStatusRef = useRef(initialOrder.status);

  // Live 1s UI clock for countdown display
  const [nowMs, setNowMs] = useState(() => Date.now());
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatFileRef = useRef<HTMLInputElement | null>(null);
  const payFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    if (order.status !== 'ESCROW_LOCKED') return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [order.status]);

  // Initial load of chat messages + fresh order state
  useEffect(() => {
    let active = true;
    setLoadingChat(true);
    apiFetch<{ order: P2POrder; messages: P2PMessage[] }>(`/api/p2p/orders/${initialOrder.id}/messages`)
      .then((res) => {
        if (!active) return;
        if (res.order) setOrder(res.order);
        if (Array.isArray(res.messages)) setMessages(res.messages);
      })
      .catch((err: any) => {
        if (active) setError(err?.message || 'Unable to load order chat history.');
      })
      .finally(() => {
        if (active) setLoadingChat(false);
      });
    return () => {
      active = false;
    };
  }, [initialOrder.id]);

  // Real-time WebSocket updates scoped to this order
  useEffect(() => {
    if (!liveSignal) return;
    if (liveSignal.type === 'P2P_CHAT_MESSAGE' && liveSignal.orderId === order.id && liveSignal.message) {
      const incoming = liveSignal.message;
      setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
    }
    if (
      (liveSignal.type === 'P2P_ORDER_UPDATED' ||
        liveSignal.type === 'P2P_RELEASE_REQUEST' ||
        liveSignal.type === 'P2P_ORDER_CREATED') &&
      liveSignal.order?.id === order.id
    ) {
      setOrder(liveSignal.order);
    }
  }, [liveSignal, order.id]);

  // Show the success popup (with the default sound) the moment escrow completes
  useEffect(() => {
    const prev = prevOrderStatusRef.current;
    if (prev === order.status) return;
    prevOrderStatusRef.current = order.status;
    if (order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER') {
      setShowSuccessPopup(true);
      playNotificationSound('success');
    }
  }, [order.status]);

  const handleSuccessOk = () => {
    setShowSuccessPopup(false);
    void onOrderUpdated(order);
    onClose();
  };

  // Auto-scroll chat to bottom
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length]);

  const amBuyer = order.buyer_id === user.id;
  const amSeller = order.seller_id === user.id;
  const counterpartyName = amBuyer ? order.seller_name : order.buyer_name;
  const cur = String(order.fiat_currency || 'USD').toUpperCase();
  const countdown = useMemo(() => formatCountdown(order.expires_at, nowMs), [order.expires_at, nowMs]);

  const sellerSnapshot = useMemo<ParsedPaymentSnapshot | null>(() => {
    if (!order.seller_payment_snapshot) return null;
    try {
      return JSON.parse(order.seller_payment_snapshot);
    } catch {
      return null;
    }
  }, [order.seller_payment_snapshot]);

  const readImageFile = (file: File, onDone: (dataUrl: string) => void) => {
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Please select a PNG, JPG, GIF, or WebP image file.');
      return;
    }
    if (file.size > 1_500_000) {
      setError('Receipt image must be smaller than 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setError(null);
        onDone(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    if (payRefInput.trim().length < 3) {
      setError('Please enter your Transaction ID / Payment Reference (at least 3 characters).');
      return;
    }
    setBusyAction(true);
    try {
      const res = await apiFetch<{ order: P2POrder; messages?: P2PMessage[] }>(
        `/api/p2p/orders/${order.id}/mark-paid`,
        {
          method: 'POST',
          body: JSON.stringify({
            payment_reference: payRefInput.trim(),
            ...(payReceiptData ? { screenshot_data: payReceiptData } : {}),
          }),
        }
      );
      setOrder(res.order);
      if (Array.isArray(res.messages)) {
        setMessages((prev) => {
          const next = [...prev];
          for (const m of res.messages!) {
            if (!next.some((x) => x.id === m.id)) next.push(m);
          }
          return next;
        });
      }
      setPayReceiptData(null);
      setSuccessMsg('Marked as Paid! Automatic USDT Release request sent to the seller.');
      await onOrderUpdated(res.order);
    } catch (err: any) {
      setError(err?.message || 'Unable to mark order as paid.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleCancelOrder = async () => {
    setError(null);
    setSuccessMsg(null);
    setBusyAction(true);
    try {
      const res = await apiFetch<{ order: P2POrder; message?: P2PMessage }>(`/api/p2p/orders/${order.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setOrder(res.order);
      if (res.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]));
      }
      setSuccessMsg('Order cancelled and locked escrow refunded to Seller.');
      await onOrderUpdated(res.order);
    } catch (err: any) {
      setError(err?.message || 'Unable to cancel order.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAuthorizeRelease = async (auth: SensitiveActionAuthPayload) => {
    const res = await apiFetch<{ order: P2POrder; message?: P2PMessage }>(`/api/p2p/orders/${order.id}/release`, {
      method: 'POST',
      body: JSON.stringify(auth),
    });
    setOrder(res.order);
    if (res.message) {
      setMessages((prev) => (prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]));
    }
    setShowReleaseSecurity(false);
    setSellerConfirmedReceipt(false);
    setSuccessMsg('Escrow released! USDT has been credited to the Buyer.');
    await onOrderUpdated(res.order);
  };

  const handleOpenDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setBusyAction(true);
    try {
      const res = await apiFetch<{ order: P2POrder; message?: P2PMessage }>(`/api/p2p/orders/${order.id}/dispute`, {
        method: 'POST',
        body: JSON.stringify({
          reason: disputeReason.trim() || 'Payment / release verification dispute — requesting Admin arbitration',
        }),
      });
      setOrder(res.order);
      if (res.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]));
      }
      setShowDisputeBox(false);
      setDisputeReason('');
      setSuccessMsg('Dispute opened. Escrow remains frozen until Master Admin resolves it.');
      await onOrderUpdated(res.order);
    } catch (err: any) {
      setError(err?.message || 'Unable to open dispute.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendMessage = async (customText?: string) => {
    const textToSend = (customText !== undefined ? customText : chatText).trim();
    const imgToSend = customText !== undefined ? null : chatImage;
    if (!textToSend && !imgToSend) return;

    setSendingMsg(true);
    setError(null);
    try {
      const res = await apiFetch<{ message: P2PMessage }>(`/api/p2p/orders/${order.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: textToSend,
          ...(imgToSend ? { attachment_data: imgToSend } : {}),
        }),
      });
      if (res.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      }
      if (customText === undefined) {
        setChatText('');
        setChatImage(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to send message.');
    } finally {
      setSendingMsg(false);
    }
  };

  const stepIndex =
    order.status === 'ESCROW_LOCKED'
      ? 1
      : order.status === 'PAID'
      ? 2
      : order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER'
      ? 3
      : 2;

  const quickReplies = amBuyer
    ? [
        'Please share your payment account number.',
        'I have sent the fiat payment, please verify & release USDT.',
      ]
    : [
        'Please pay to my account and upload the receipt screenshot here.',
        'Payment received! Releasing your USDT from escrow now.',
      ];

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-5"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-[#0a0a0a] border border-[#262626] rounded-xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        >
          {/* Header */}
          <div className="px-5 py-4 bg-[#0d0d0d] border-b border-[#262626] text-[#E2E2EA] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="w-5 h-5 text-[#F0B90B] shrink-0" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-[#E2E2EA] truncate">
                    {amBuyer ? 'Buy USDT' : 'Sell USDT'} · Order {order.id}
                  </h3>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded ${
                      order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER'
                        ? 'bg-[#3FE397]/15 text-[#3FE397]'
                        : order.status === 'DISPUTED'
                        ? 'bg-[#ff3b3b]/15 text-[#ff3b3b]'
                        : order.status === 'CANCELLED' || order.status === 'RESOLVED_SELLER'
                        ? 'bg-[#262626] text-[#9B8F79]'
                        : order.status === 'PAID'
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                        : 'bg-sky-500/15 text-sky-400'
                    }`}
                  >
                    {order.status}
                  </span>
                </div>
                <p className="text-xs text-[#9B8F79] mt-0.5 truncate">
                  with <span className="font-semibold text-[#E2E2EA]">{counterpartyName}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              {order.status === 'ESCROW_LOCKED' && (
                <div className="flex items-center gap-1.5 text-xs font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] px-3 py-1.5 rounded-lg">
                  <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
                  <span>{countdown.expired ? 'Window Expired' : `Pay within ${countdown.label}`}</span>
                </div>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] rounded-lg transition-colors"
                aria-label="Close order room"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Slim 3-step progress */}
          <div className="px-5 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex items-center gap-2 shrink-0 text-xs">
            {[
              { step: 1, label: 'Escrow' },
              { step: 2, label: 'Payment' },
              { step: 3, label: 'Released' },
            ].map((item, idx) => {
              const done =
                stepIndex > item.step ||
                (item.step === 3 && (order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER'));
              const active = stepIndex === item.step && !done;
              return (
                <React.Fragment key={item.step}>
                  {idx > 0 && <span aria-hidden="true" className="h-px flex-1 bg-[#262626]" />}
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`w-5 h-5 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                        done
                          ? 'bg-[#3FE397] text-[#000000]'
                          : active
                          ? 'bg-[#F0B90B] text-[#000000]'
                          : 'bg-[#262626] text-[#9B8F79]'
                      }`}
                    >
                      {done ? <Check className="w-3 h-3" /> : item.step}
                    </span>
                    <span
                      className={`font-semibold ${
                        done ? 'text-[#3FE397]' : active ? 'text-[#F0B90B]' : 'text-[#9B8F79]'
                      }`}
                    >
                      {item.label}
                    </span>
                  </span>
                </React.Fragment>
              );
            })}
          </div>

          {/* Alerts */}
          {(error || successMsg) && (
            <div className="px-5 pt-3 shrink-0 space-y-2">
              {error && (
                <div className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/12 text-[#ff3b3b] text-xs px-3.5 py-2.5 rounded-lg flex items-center justify-between gap-2">
                  <span>{error}</span>
                  <button type="button" onClick={() => setError(null)} className="font-semibold hover:underline">
                    Dismiss
                  </button>
                </div>
              )}
              {successMsg && (
                <div className="border border-[#3FE397]/30 bg-[#3FE397]/12 text-[#3FE397] text-xs px-3.5 py-2.5 rounded-lg flex items-center justify-between gap-2">
                  <span>{successMsg}</span>
                  <button type="button" onClick={() => setSuccessMsg(null)} className="font-semibold hover:underline">
                    Dismiss
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Split Body: Left = Escrow & Payment Controls | Right = Real-Time User-to-User Chat */}
          <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
            {/* LEFT COLUMN */}
            <div className="lg:col-span-5 shrink-0 lg:shrink max-h-[42vh] lg:max-h-none overflow-y-auto p-4 space-y-3 border-b lg:border-b-0 lg:border-r border-[#262626]">
              {/* Order Summary Card */}
              <div className="border border-[#262626] rounded-xl p-4 bg-[#171717] space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Fiat Amount to {amBuyer ? 'Pay' : 'Receive'}</span>
                  <span className="text-lg font-bold font-mono-tabular text-[#E2E2EA]">
                    {formatFiatAmount(order.fiat_total, cur)} {cur}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Escrowed Crypto</span>
                  <span className="font-bold font-mono-tabular text-[#E2E2EA]">
                    {formatUsd(order.amount_vusd)} USDT
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Payment Method</span>
                  <GatewayLogo gateway={order.payment_method} size="sm" />
                </div>
              </div>

              {/* Seller Payment Account Details (buyer only) */}
              {amBuyer && (
              <div className="border border-[#262626] bg-[#0a0a0a] rounded-xl p-4 space-y-2 text-xs">
                <div className="font-semibold text-[#E2E2EA] flex items-center justify-between">
                  <span>{amBuyer ? "Seller's Receiving Account" : 'Your Receiving Account'}</span>
                  <span className="text-xs font-normal text-[#9B8F79]">{order.payment_method}</span>
                </div>
                {sellerSnapshot ? (
                  <div className="bg-[#171717] border border-[#262626] rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[#9B8F79]">Account Name</span>
                      <span className="font-semibold text-[#E2E2EA]">{sellerSnapshot.account_label}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Account / Pay ID</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular font-bold text-[#E2E2EA]">
                          {sellerSnapshot.account_number}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(sellerSnapshot.account_number || '').catch(() => {});
                            setCopiedAcc(true);
                            setTimeout(() => setCopiedAcc(false), 1500);
                          }}
                          className="p-1 text-[#F0B90B] hover:bg-[#262626] rounded transition-colors"
                          title="Copy account number"
                        >
                          {copiedAcc ? <Check className="w-3.5 h-3.5 text-[#3FE397]" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                    {sellerSnapshot.extra_details && (
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Bank / Branch Info</span>
                        <span className="text-[#D3C5AC]">{sellerSnapshot.extra_details}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-[#D3C5AC] bg-[#171717] border border-[#262626] rounded-lg p-3 leading-relaxed">
                    {amBuyer
                      ? `${order.seller_name} has not attached a saved ${order.payment_method} account yet. Message them in the live chat box to confirm their receiving number before paying.`
                      : `No saved ${order.payment_method} method found in your profile. Share your receiving number in the chat box on the right, or add it under Profile & Security → Payment Methods.`}
                  </p>
                )}
                {order.offer_terms && (
                  <div className="text-xs text-[#9B8F79] pt-1">
                    <span className="font-semibold text-[#D3C5AC]">Terms:</span> {order.offer_terms}
                  </div>
                )}
              </div>

              )}

              {/* ROLE-SPECIFIC ESCROW CONTROLS */}
              {amBuyer && order.status === 'ESCROW_LOCKED' && (
                <form onSubmit={handleMarkPaid} className="border border-[#F0B90B]/30 bg-[#F0B90B]/8 rounded-xl p-4 space-y-3 text-xs">
                  <div className="font-semibold text-[#E2E2EA]">Step 2: Send Fiat &amp; Notify Seller</div>
                  <p className="text-[#D3C5AC] leading-relaxed">
                    Send <span className="font-bold text-[#E2E2EA]">{formatFiatAmount(order.fiat_total, cur)} {cur}</span>{' '}
                    via {order.payment_method} to the account above, then enter your TrxID and notify {order.seller_name}.
                  </p>

                  <div>
                    <label className="block font-medium text-[#D3C5AC] mb-1">
                      Transaction ID / Payment Reference *
                    </label>
                    <input
                      type="text"
                      required
                      value={payRefInput}
                      onChange={(e) => setPayRefInput(e.target.value)}
                      placeholder="e.g. BK9920184X or last 4 digits"
                      className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder:text-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={payFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) readImageFile(f, setPayReceiptData);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => payFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#171717] border border-[#262626] hover:border-[#4A4D55] text-[#E2E2EA] rounded-lg font-medium whitespace-nowrap"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{payReceiptData ? 'Change Receipt Screenshot' : 'Attach Payment Receipt (Optional)'}</span>
                    </button>
                    {payReceiptData && (
                      <button
                        type="button"
                        onClick={() => setPayReceiptData(null)}
                        className="text-[#ff3b3b] hover:underline font-medium"
                      >
                        Remove image
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="flex-1 h-10 px-4 bg-[#00C77E] hover:bg-[#00A96B] disabled:opacity-60 text-white font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      {busyAction ? 'Notifying Seller...' : 'Transferred, Notify Seller'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleCancelOrder}
                      className="h-10 px-4 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] font-medium rounded-lg whitespace-nowrap"
                    >
                      Cancel Order
                    </button>
                  </div>
                </form>
              )}

              {amBuyer && order.status === 'PAID' && (
                <div className="border border-[#F0B90B]/30 bg-[#F0B90B]/10 rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-start gap-2.5">
                    <BellRing className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#E2E2EA]">
                        Automatic Release Request Sent to {order.seller_name}
                      </div>
                      <p className="text-[#D3C5AC] mt-1 leading-relaxed">
                        {formatUsd(order.amount_vusd)} USDT is locked in escrow. It credits to your Main Balance once {order.seller_name} confirms receipt.
                      </p>
                    </div>
                  </div>
                  {!showDisputeBox ? (
                    <button
                      type="button"
                      onClick={() => setShowDisputeBox(true)}
                      className="px-3.5 py-2 border border-[#ff3b3b]/40 bg-[#ff3b3b]/10 hover:bg-[#ff3b3b]/20 text-[#ff3b3b] font-semibold rounded-lg whitespace-nowrap"
                    >
                      Seller Not Releasing? Open Dispute / Appeal
                    </button>
                  ) : null}
                </div>
              )}

              {amSeller && order.status === 'ESCROW_LOCKED' && (
                <div className="border border-[#F0B90B]/30 bg-[#F0B90B]/10 rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#E2E2EA]">
                        Wait for Buyer Payment Before Releasing
                      </div>
                      <p className="text-[#D3C5AC] mt-1 leading-relaxed">
                        {formatUsd(order.amount_vusd)} USDT is locked. Wait for {order.buyer_name} to send{' '}
                        <span className="font-semibold text-[#E2E2EA]">{formatFiatAmount(order.fiat_total, cur)} {cur}</span> via {order.payment_method}.
                      </p>
                    </div>
                  </div>
                  {countdown.expired && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleCancelOrder}
                      className="px-4 py-2 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] font-semibold rounded-lg whitespace-nowrap"
                    >
                      {busyAction ? 'Refunding...' : 'Payment Timer Expired — Cancel & Refund Escrow'}
                    </button>
                  )}
                </div>
              )}

              {amSeller && order.status === 'PAID' && (
                <div className="border border-[#3FE397]/30 bg-[#3FE397]/10 rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-start gap-2.5">
                    <BellRing className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#E2E2EA]">
                        Action Required: Buyer Marked Payment Sent (Release USDT)
                      </div>
                      <p className="text-[#D3C5AC] mt-1 leading-relaxed">
                        {order.buyer_name} sent Ref:{' '}
                        <span className="font-mono-tabular font-bold text-[#F0B90B]">{order.payment_reference}</span>. Verify{' '}
                        <span className="font-bold text-[#E2E2EA]">{formatFiatAmount(order.fiat_total, cur)} {cur}</span> in your {order.payment_method} before releasing.
                      </p>
                    </div>
                  </div>

                  <label className="flex items-start gap-2 cursor-pointer select-none bg-[#171717] border border-[#3FE397]/30 rounded-lg p-2.5">
                    <input
                      type="checkbox"
                      checked={sellerConfirmedReceipt}
                      onChange={(e) => setSellerConfirmedReceipt(e.target.checked)}
                      className="mt-0.5 rounded border-[#4A4D55] bg-[#0d0d0d] text-[#3FE397] focus:ring-[#3FE397]"
                    />
                    <span className="text-[#E2E2EA] font-medium leading-snug">
                      I have logged into my {order.payment_method} account and confirmed receipt of{' '}
                      {formatFiatAmount(order.fiat_total, cur)} {cur}.
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!sellerConfirmedReceipt || busyAction}
                      onClick={() => setShowReleaseSecurity(true)}
                      className="flex-1 h-10 px-4 bg-[#00C77E] hover:bg-[#00A96B] disabled:opacity-50 text-white font-semibold rounded-lg transition-colors whitespace-nowrap"
                    >
                      Confirm &amp; Release {formatUsd(order.amount_vusd)} USDT
                    </button>
                    {!showDisputeBox && (
                      <button
                        type="button"
                        onClick={() => setShowDisputeBox(true)}
                        className="h-10 px-3.5 border border-[#ff3b3b]/40 bg-[#ff3b3b]/10 hover:bg-[#ff3b3b]/20 text-[#ff3b3b] font-semibold rounded-lg whitespace-nowrap"
                      >
                        Not Received (Dispute)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Dispute Form */}
              {showDisputeBox && (order.status === 'ESCROW_LOCKED' || order.status === 'PAID') && (
                <form onSubmit={handleOpenDispute} className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 rounded-xl p-4 space-y-3 text-xs">
                  <div className="font-semibold text-[#ff3b3b]">Escalate to Escrow Dispute (Master Admin Arbitration)</div>
                  <p className="text-[#D3C5AC] leading-relaxed">
                    Escrowed USDT will remain frozen and protected. Upload payment receipts in the chat box so Admin can verify and award funds fairly.
                  </p>
                  <input
                    type="text"
                    required
                    value={disputeReason}
                    onChange={(e) => setDisputeReason(e.target.value)}
                    placeholder="Describe the issue (e.g., Paid via bKash TrxID..., Seller not releasing)"
                    className="w-full h-9 px-3 bg-[#171717] text-[#E2E2EA] placeholder:text-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#ff3b3b]"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="px-4 py-2 bg-[#ff3b3b] hover:bg-[#d92d2d] disabled:opacity-60 text-white font-semibold rounded-lg whitespace-nowrap"
                    >
                      {busyAction ? 'Opening Dispute...' : 'Submit Dispute'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDisputeBox(false)}
                      className="px-3 py-2 text-[#9B8F79] hover:text-[#E2E2EA]"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              {/* Settled / Disputed / Cancelled State Cards */}
              {order.status === 'DISPUTED' && (
                <div className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/12 rounded-xl p-4 space-y-1.5 text-xs">
                  <div className="font-semibold text-[#ff3b3b]">Order Under Dispute Review</div>
                  <p className="text-[#D3C5AC]">
                    Reason: {order.dispute_reason || 'Payment verification dispute'}. Escrowed {formatUsd(order.amount_vusd)} USDT is frozen while Master Admin inspects this order&apos;s chat &amp; receipts.
                  </p>
                </div>
              )}

              {(order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER') && (
                <div className="border border-[#3FE397]/30 bg-[#3FE397]/12 rounded-xl p-4 flex items-start gap-2.5 text-xs">
                  <CheckCircle2 className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-[#3FE397]">Order Completed</div>
                    <p className="text-[#D3C5AC] mt-0.5">
                      {formatUsd(order.amount_vusd)} USDT was released from Escrow to {order.buyer_name}&apos;s Main Balance.
                      {order.admin_resolution_note ? ` (${order.admin_resolution_note})` : ''}
                    </p>
                  </div>
                </div>
              )}

              {(order.status === 'CANCELLED' || order.status === 'RESOLVED_SELLER') && (
                <div className="border border-[#262626] bg-[#171717] rounded-xl p-4 text-xs text-[#D3C5AC]">
                  <div className="font-semibold text-[#E2E2EA]">
                    {order.status === 'CANCELLED' ? 'Order Cancelled' : 'Dispute Resolved in Seller Favor'}
                  </div>
                  <p className="mt-0.5">
                    Escrowed {formatUsd(order.amount_vusd)} USDT was returned to {order.seller_name}&apos;s Main Balance.
                    {order.admin_resolution_note ? ` (${order.admin_resolution_note})` : ''}
                  </p>
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: LIVE USER-TO-USER CHAT BOX */}
            <div className="lg:col-span-7 flex flex-col flex-1 min-h-0 bg-[#0a0a0a]">
              <div className="px-4 py-3 border-b border-[#262626] flex items-center justify-between bg-[#0d0d0d] shrink-0">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-[#F0B90B]" />
                  <span className="text-xs font-semibold text-[#E2E2EA]">
                    Live Escrow Chat with {counterpartyName}
                  </span>
                </div>
                <span className="text-xs text-[#9B8F79] hidden sm:inline">Admin audited</span>
              </div>

              {/* Message Feed */}
              <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#000000]/60">
                {loadingChat ? (
                  <div className="text-xs text-[#9B8F79] text-center py-8">Loading chat messages...</div>
                ) : messages.length === 0 ? (
                  <div className="text-xs text-[#9B8F79] text-center py-8">
                    No messages yet. Say hello or confirm payment details below.
                  </div>
                ) : (
                  messages.map((msg) => {
                    if (msg.msg_type === 'RELEASE_REQUEST') {
                      return (
                        <div
                          key={msg.id}
                          className="border border-[#F0B90B]/30 bg-[#F0B90B]/10 rounded-xl px-3.5 py-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-[#F0B90B] font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <BellRing className="w-3.5 h-3.5 text-[#F0B90B]" />
                              <span>Escrow Release Alert</span>
                            </span>
                            <span className="text-xs font-normal text-[#F0B90B]/80">
                              {formatDateTime(msg.created_at)}
                            </span>
                          </div>
                          <p className="text-[#E2E2EA] leading-relaxed line-clamp-3">{msg.body}</p>
                        </div>
                      );
                    }

                    if (msg.msg_type === 'SYSTEM' || msg.sender_role === 'SYSTEM') {
                      return (
                        <div key={msg.id} className="flex justify-center">
                          <div className="max-w-[92%] bg-[#171717] border border-[#262626] rounded-lg px-3 py-2 text-xs text-[#D3C5AC] text-center leading-relaxed">
                            <span className="block line-clamp-3">{msg.body}</span>
                            <span className="block text-xs text-[#9B8F79] mt-0.5">
                              {formatDateTime(msg.created_at)}
                            </span>
                          </div>
                        </div>
                      );
                    }

                    const isMine = msg.sender_id === user.id;
                    const senderTag =
                      msg.sender_role === 'ADMIN'
                        ? 'Master Admin'
                        : isMine
                        ? 'You'
                        : msg.sender_name || counterpartyName;

                    return (
                      <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                        <div className="text-xs text-[#9B8F79] mb-1 px-1">
                          {senderTag} · {formatDateTime(msg.created_at)}
                        </div>
                        <div
                          className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs space-y-2 ${
                            msg.sender_role === 'ADMIN'
                              ? 'bg-[#F0B90B] text-[#000000] font-medium'
                              : isMine
                              ? 'bg-[#262626] border border-[#4A4D55] text-[#E2E2EA]'
                              : 'bg-[#171717] border border-[#262626] text-[#E2E2EA]'
                          }`}
                        >
                          {msg.body && <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.body}</p>}
                          {msg.attachment_data && (
                            <button
                              type="button"
                              onClick={() => setPreviewImg(msg.attachment_data || null)}
                              className="block overflow-hidden rounded-lg border border-[#262626] bg-[#000000]"
                            >
                              <img
                                src={msg.attachment_data}
                                alt="Payment receipt"
                                className="max-h-48 w-auto object-contain"
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Quick Replies + Composer */}
              <div className="p-3 border-t border-[#262626] bg-[#0a0a0a] space-y-2.5 shrink-0">
                <div className="flex flex-wrap gap-1.5">
                  {quickReplies.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sendingMsg}
                      onClick={() => handleSendMessage(q)}
                      className="text-xs px-2.5 py-1 bg-[#171717] hover:bg-[#262626] border border-[#262626] text-[#D3C5AC] hover:text-[#E2E2EA] rounded-md transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                {chatImage && (
                  <div className="flex items-center justify-between bg-[#171717] border border-[#262626] rounded-lg px-3 py-1.5 text-xs">
                    <span className="text-[#E2E2EA] font-medium">Receipt image attached</span>
                    <button
                      type="button"
                      onClick={() => setChatImage(null)}
                      className="text-[#ff3b3b] hover:underline font-medium"
                    >
                      Remove
                    </button>
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    ref={chatFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) readImageFile(f, setChatImage);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => chatFileRef.current?.click()}
                    title="Attach payment receipt screenshot"
                    className="h-9 w-9 shrink-0 flex items-center justify-center bg-[#171717] border border-[#262626] hover:border-[#4A4D55] text-[#D3C5AC] hover:text-[#E2E2EA] rounded-lg transition-colors"
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder={`Message ${counterpartyName}...`}
                    className="flex-1 h-9 px-3 text-xs bg-[#171717] text-[#E2E2EA] placeholder:text-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || (!chatText.trim() && !chatImage)}
                    className="h-9 px-3.5 inline-flex items-center gap-1.5 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-50 text-[#000000] text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sendingMsg ? 'Sending' : 'Send'}</span>
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Success popup — stays visible until OK is clicked */}
      {showSuccessPopup && (
        <div className="fixed inset-0 z-[70] bg-black/85 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-[#3FE397]/40 bg-[#0d0d0d] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-[#3FE397]/15">
              <CheckCircle2 className="w-9 h-9 text-[#3FE397]" />
            </div>
            <h3 className="text-lg font-bold text-[#E2E2EA]">
              {amBuyer ? 'Payment Successful' : 'Escrow Released'}
            </h3>
            <p className="mt-1 text-sm text-[#D3C5AC]">
              {formatUsd(order.amount_vusd)} USDT {amBuyer ? `received from ${order.seller_name}` : `sent to ${order.buyer_name}`}
            </p>
            <p className="mt-1 text-xs text-[#9B8F79]">
              Order {order.id} · {formatFiatAmount(order.fiat_total, cur)} {cur} via {order.payment_method}
            </p>
            <button
              type="button"
              onClick={handleSuccessOk}
              className="mt-5 h-11 w-full rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-black text-sm font-bold transition-colors"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Receipt Lightbox */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
        >
          <div onClick={(e) => e.stopPropagation()} className="relative max-w-2xl w-full bg-[#0a0a0a] border border-[#262626] rounded-xl p-3">
            <button
              type="button"
              onClick={() => setPreviewImg(null)}
              className="absolute top-3 right-3 p-1.5 bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={previewImg} alt="Receipt full view" className="w-full max-h-[80vh] object-contain rounded-lg" />
          </div>
        </div>
      )}

      {/* Security Verification Modal before Seller Releases Escrow */}
      <SecurityConfirmModal
        open={showReleaseSecurity}
        title={`Release ${formatUsd(order.amount_vusd)} USDT from Escrow`}
        description={`Verify your identity to permanently release ${formatUsd(order.amount_vusd)} USDT to ${order.buyer_name}. Make sure fiat funds are in your ${order.payment_method} account.`}
        authenticatorEnabled={Boolean(user.two_fa_enabled)}
        onClose={() => setShowReleaseSecurity(false)}
        onAuthorize={handleAuthorizeRelease}
      />
    </>
  );
};
