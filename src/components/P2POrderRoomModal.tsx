import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  ImagePlus,
  Info,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { formatFiatAmount } from '../lib/currencies';
import type { P2PMessage, P2POrder, UserProfile } from '../types';
import type { SensitiveActionAuthPayload } from './SecurityConfirmModal';
import { P2PReleaseConfirmModal } from './P2PReleaseConfirmModal';
import { FireworksOverlay } from './FireworksOverlay';
import { markP2pCompletionHandled } from '../lib/p2pAlertBus';

export interface P2PLiveSignal {
  seq: number;
  type: 'P2P_ORDER_CREATED' | 'P2P_RELEASE_REQUEST' | 'P2P_ORDER_UPDATED' | 'P2P_CHAT_MESSAGE' | 'P2P_CHAT_SEEN';
  orderId?: string;
  order?: P2POrder;
  message?: P2PMessage;
  seenAt?: string;
}

interface P2POrderRoomModalProps {
  order: P2POrder;
  user: UserProfile;
  liveSignal: P2PLiveSignal | null;
  onClose: () => void;
  onOrderUpdated: (updated: P2POrder) => Promise<void> | void;
  /** Show the "Order Created" confirmation screen first (freshly created orders). */
  startInCreatedView?: boolean;
  /** Navigate to the wallet after a completed trade. */
  onViewWallet?: () => void;
  /** Open customer support (cancelled order helper). */
  onContactSupport?: () => void;
  /** Open the full-screen chat immediately when the room mounts (mobile). */
  startInChatView?: boolean;
  onStartInChatConsumed?: () => void;
}

interface ParsedPaymentSnapshot {
  method?: string;
  account_type?: string;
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

function formatElapsed(from?: string | null, nowMs?: number): string {
  if (!from) return '--:--';
  const start = Date.parse(from);
  if (Number.isNaN(start)) return '--:--';
  const sec = Math.max(0, Math.floor(((nowMs ?? Date.now()) - start) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const P2POrderRoomModal: React.FC<P2POrderRoomModalProps> = ({
  order: initialOrder,
  user,
  liveSignal,
  onClose,
  onOrderUpdated,
  startInCreatedView = false,
  onViewWallet,
  onContactSupport,
  startInChatView = false,
  onStartInChatConsumed,
}) => {
  const [order, setOrder] = useState<P2POrder>(initialOrder);
  const [showCreatedView, setShowCreatedView] = useState(Boolean(startInCreatedView));
  const [showReleasingView, setShowReleasingView] = useState(
    Boolean(startInCreatedView) ? false : initialOrder.buyer_id === user.id && initialOrder.status === 'PAID',
  );
  const isCompletedStatus = initialOrder.status === 'COMPLETED' || initialOrder.status === 'RESOLVED_BUYER';
  const [showCompletedView, setShowCompletedView] = useState(isCompletedStatus);
  // Fireworks celebration when an order completes during this session
  // (not when an old completed order is reopened from history).
  const [celebrate, setCelebrate] = useState(false);
  const [showCancelledView, setShowCancelledView] = useState(initialOrder.status === 'CANCELLED');
  const [messages, setMessages] = useState<P2PMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Buyer Mark Paid form
  const [payRefInput, setPayRefInput] = useState(initialOrder.payment_reference || '');
  const [payReceiptData, setPayReceiptData] = useState<string | null>(null);

  // Seller Release security & confirmation
  const [showReleaseSecurity, setShowReleaseSecurity] = useState(false);

  // Dispute form
  const [showDisputeBox, setShowDisputeBox] = useState(false);
  const [disputeReason, setDisputeReason] = useState('');

  // Full-screen chat view (mobile): room screen stays behind, Back returns to it
  const [showChatView, setShowChatView] = useState(Boolean(startInChatView));

  // Buyer-facing "Order Accepted" popup (shown the moment the seller accepts)
  const [showBuyerAcceptedModal, setShowBuyerAcceptedModal] = useState(false);
  const buyerAcceptedShownRef = useRef<Set<string>>(new Set());
  const [acceptingOrder, setAcceptingOrder] = useState(false);
  const [decliningOrder, setDecliningOrder] = useState(false);

  useEffect(() => {
    if (startInChatView) {
      setShowChatView(true);
      onStartInChatConsumed?.();
    }
  }, [startInChatView, onStartInChatConsumed]);

  // Track whether the other party is online (green dot) while the room is open.
  useEffect(() => {
    const orderId = initialOrder.id;
    if (!orderId) return;
    let active = true;
    const loadPresence = () => {
      apiFetch<{ online?: boolean; last_seen_at?: string | null }>(`/api/p2p/orders/${orderId}/presence`)
        .then((res) => {
          if (!active) return;
          setCounterpartyPresence({ online: Boolean(res?.online), lastSeenAt: res?.last_seen_at || null });
        })
        .catch(() => {});
    };
    loadPresence();
    const timer = window.setInterval(loadPresence, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [initialOrder.id]);

  // Full Appeal / Dispute screen
  const [showDisputeView, setShowDisputeView] = useState(false);
  const [appealReasonKey, setAppealReasonKey] = useState('unreleased');
  const [appealDetails, setAppealDetails] = useState('');
  const [appealProof, setAppealProof] = useState<string | null>(null);
  const [appealProofName, setAppealProofName] = useState('');

  // Action busy state
  const [busyAction, setBusyAction] = useState(false);

  // Chat composer
  const [chatText, setChatText] = useState('');
  const [chatImage, setChatImage] = useState<string | null>(null);
  const [sendingMsg, setSendingMsg] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  // Copy feedback (which row was just copied)
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Buyer "Transferred, notify seller" panel (hidden until needed)
  const [showPayView, setShowPayView] = useState(false);
  const [payReceiptName, setPayReceiptName] = useState('');

  // Rating (saved locally per order)
  const [rating, setRating] = useState(0);
  const [ratingTags, setRatingTags] = useState<string[]>([]);
  const ratingTagsCatalog = ['Fast Release', 'Polite', 'Accurate'];
  const prevOrderStatusRef = useRef(initialOrder.status);

  // Counterparty online/offline presence (polled while the room is open)
  const [counterpartyPresence, setCounterpartyPresence] = useState<{ online: boolean; lastSeenAt: string | null } | null>(null);

  // Live 1s UI clock for countdown display
  const [nowMs, setNowMs] = useState(() => Date.now());
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<P2PMessage[]>([]);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const chatFileRef = useRef<HTMLInputElement | null>(null);
  const payFileRef = useRef<HTMLInputElement | null>(null);
  const appealFileRef = useRef<HTMLInputElement | null>(null);
  const leftColRef = useRef<HTMLDivElement | null>(null);

  const copyToClipboard = (key: string, value?: string | null) => {
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  const focusChat = () => {
    chatInputRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    chatInputRef.current?.focus();
  };

  const isDesktopViewport = () => typeof window !== 'undefined' && window.innerWidth >= 1024;

  /** Open chat: full-screen sheet on mobile, inline split-view chat on desktop. */
  const openChat = () => {
    if (!isDesktopViewport()) {
      setShowChatView(true);
      window.setTimeout(() => chatInputRef.current?.focus(), 150);
      return;
    }
    requestAnimationFrame(() => focusChat());
  };

  /** Chat opened from one of the dedicated screens — Back must return to that screen. */
  const openChatFromScreen = () => {
    if (!isDesktopViewport()) {
      setShowChatView(true);
      window.setTimeout(() => chatInputRef.current?.focus(), 150);
      return;
    }
    setShowCreatedView(false);
    setShowReleasingView(false);
    requestAnimationFrame(() => focusChat());
  };

  /** Leave chat and land on the payment card of the order room. */
  const goToPayment = () => {
    setShowChatView(false);
    setShowCreatedView(false);
    setShowReleasingView(false);
    requestAnimationFrame(() => scrollToPayment());
  };

  // The seller-accepted system message (inserted by /api/p2p/orders/:id/accept).
  const isAcceptedSystemMessage = (m: P2PMessage) =>
    m.sender_role === 'SYSTEM' &&
    m.msg_type === 'SYSTEM' &&
    String(m.body || '').startsWith('Order Accepted:');

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  /** Buyer only: pop the "Order Accepted" sheet the moment acceptance arrives. */
  const maybeShowBuyerAccepted = (candidates: P2PMessage[]) => {
    if (initialOrder.buyer_id !== user.id) return;
    for (const m of candidates) {
      if (!isAcceptedSystemMessage(m)) continue;
      if (buyerAcceptedShownRef.current.has(m.id)) continue;
      buyerAcceptedShownRef.current.add(m.id);
      setShowBuyerAcceptedModal(true);
      // The seller-side "new order" popup is the only alert sound in the P2P
      // flow. No sound here (and no sound on button clicks).
      break;
    }
  };

  /** Seller: accept the buyer's request from inside the room (notifies buyer). */
  const handleAcceptOrder = async () => {
    if (acceptingOrder) return;
    setAcceptingOrder(true);
    setError(null);
    try {
      const res = await apiFetch<{ order?: P2POrder; messages?: P2PMessage[] }>(
        `/api/p2p/orders/${order.id}/accept`,
        { method: 'POST' }
      );
      if (res.order) setOrder(res.order);
      if (Array.isArray(res.messages) && res.messages.length) {
        setMessages((prev) => [
          ...prev,
          ...res.messages!.filter((m) => !prev.some((p) => p.id === m.id)),
        ]);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to accept this order.');
    } finally {
      setAcceptingOrder(false);
    }
  };

  /** Seller: decline the request (refunds escrow, cancels the order, tells the buyer). */
  const handleDeclineOrder = async () => {
    if (decliningOrder) return;
    setDecliningOrder(true);
    setError(null);
    try {
      const res = await apiFetch<{ order?: P2POrder; message?: P2PMessage }>(
        `/api/p2p/orders/${order.id}/decline`,
        { method: 'POST' }
      );
      if (res.order) setOrder(res.order);
      if (res.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]));
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to decline this order.');
    } finally {
      setDecliningOrder(false);
    }
  };

  const saveRating = (stars: number, tags: string[]) => {
    try {
      localStorage.setItem(`p2p-rating-${order.id}`, JSON.stringify({ stars, tags }));
    } catch {
      /* storage unavailable — ignore */
    }
  };

  const scrollToPayment = () => {
    leftColRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    if (order.status !== 'ESCROW_LOCKED' && order.status !== 'PAID') return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [order.status]);

  // Leave the "Order Created" screen automatically if the order moves on
  useEffect(() => {
    if (showCreatedView && order.status !== 'ESCROW_LOCKED') setShowCreatedView(false);
  }, [order.status, showCreatedView]);

  // Show the "Awaiting Seller Release" screen when the buyer marks the order paid
  useEffect(() => {
    if (order.buyer_id !== user.id) return;
    if (order.status === 'PAID') {
      setShowReleasingView(true);
    } else if (order.status !== 'ESCROW_LOCKED') {
      setShowReleasingView(false);
    }
  }, [order.status, order.buyer_id, user.id]);

  // Initial load of chat messages + fresh order state
  useEffect(() => {
    let active = true;
    setLoadingChat(true);
    apiFetch<{ order: P2POrder; messages: P2PMessage[] }>(`/api/p2p/orders/${initialOrder.id}/messages`)
      .then((res) => {
        if (!active) return;
        if (res.order) setOrder(res.order);
        if (Array.isArray(res.messages)) {
          setMessages(res.messages);
          // Already-accepted orders must not re-pop the modal on open; the
          // persistent banner in the room covers visibility instead.
          res.messages.forEach((m) => {
            if (isAcceptedSystemMessage(m)) buyerAcceptedShownRef.current.add(m.id);
          });
        }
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
      maybeShowBuyerAccepted([incoming]);
    }
    if (liveSignal.type === 'P2P_CHAT_SEEN' && liveSignal.orderId === order.id) {
      const seenAt = liveSignal.seenAt || new Date().toISOString();
      setMessages((prev) =>
        prev.map((m) => (m.sender_id === user.id && !m.read_at ? { ...m, read_at: seenAt } : m))
      );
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

  // Read receipts: mark the counterparty's messages as seen once they are on
  // screen, so the sender's ✓✓ turns green.
  useEffect(() => {
    if (loadingChat) return;
    if (document.visibilityState !== 'visible') return;
    const unreadIds = messages
      .filter((m) => m.sender_id && m.sender_id !== user.id && !m.read_at)
      .map((m) => m.id);
    if (!unreadIds.length) return;
    const seenAt = new Date().toISOString();
    apiFetch(`/api/p2p/orders/${initialOrder.id}/messages/seen`, { method: 'POST' })
      .then(() => {
        setMessages((prev) =>
          prev.map((m) => (unreadIds.includes(m.id) && !m.read_at ? { ...m, read_at: seenAt } : m))
        );
      })
      .catch(() => {});
  }, [messages, loadingChat, user.id, initialOrder.id]);

  // Polling fallback: the mobile WebSocket can be frozen/dropped in the
  // background, so a seller release (or cancel/dispute) may never arrive live.
  // While the room is open on an unsettled order, re-fetch its state every
  // 10s — a status flip drives the same Completed/Cancelled/Releasing flows.
  useEffect(() => {
    if (!['ESCROW_LOCKED', 'PAID', 'DISPUTED'].includes(order.status)) return;
    const orderId = order.id;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      apiFetch<{ order: P2POrder; messages: P2PMessage[] }>(`/api/p2p/orders/${orderId}/messages`)
        .then((res) => {
          if (res.order) {
            setOrder((prev) =>
              prev.id === res.order!.id &&
              (prev.status !== res.order!.status || prev.updated_at !== res.order!.updated_at)
                ? res.order!
                : prev,
            );
          }
          if (Array.isArray(res.messages)) {
            const known = new Set(messagesRef.current.map((m) => m.id));
            const fresh = res.messages!.filter((m) => !known.has(m.id));
            if (fresh.length) {
              maybeShowBuyerAccepted(fresh);
              setMessages((prev) => [
                ...prev,
                ...fresh.filter((m) => !prev.some((p) => p.id === m.id)),
              ]);
            }
            // Reconcile read receipts in case the live WS signal was missed.
            const readById = new Map(
              res.messages!.filter((m) => m.read_at).map((m) => [m.id, m.read_at as string])
            );
            if (readById.size) {
              setMessages((prev) =>
                prev.map((m) => (!m.read_at && readById.has(m.id) ? { ...m, read_at: readById.get(m.id) } : m))
              );
            }
          }
        })
        .catch(() => {
          // transient poll error — next tick retries
        });
    }, 10000);
    return () => clearInterval(timer);
  }, [order.id, order.status]);

  // Show the success screen (with the default sound) the moment escrow completes
  useEffect(() => {
    const prev = prevOrderStatusRef.current;
    if (prev === order.status) return;
    prevOrderStatusRef.current = order.status;
    if (order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER') {
      setShowCreatedView(false);
      setShowReleasingView(false);
      setShowCancelledView(false);
      setShowChatView(false);
      setShowPayView(false);
      setShowCompletedView(true);
      setCelebrate(true);
      // No sound here: the only P2P sound is the seller's new-order popup.
    }
    if (order.status === 'CANCELLED') {
      setShowCreatedView(false);
      setShowReleasingView(false);
      setShowChatView(false);
      setShowPayView(false);
      setShowCancelledView(true);
    }
  }, [order.status]);

  const handleCompletedDismiss = () => {
    setShowCompletedView(false);
    void onOrderUpdated(order);
    onClose();
  };

  // The room itself already announced the completion (success screen / refund
  // screen). Remember that so the app-wide banner does not repeat it later.
  useEffect(() => {
    if (showCompletedView) markP2pCompletionHandled(order.id);
    if (order.status === 'RESOLVED_SELLER') markP2pCompletionHandled(order.id);
  }, [showCompletedView, order.id, order.status]);

  const handleViewWallet = () => {
    setShowCompletedView(false);
    // Close the room first, then jump straight to the Wallet page. Refreshing
    // the order afterwards must not re-open the room (see onOrderUpdated).
    onClose();
    onViewWallet?.();
    void onOrderUpdated(order);
  };

  const handleCancelledDismiss = () => {
    setShowCancelledView(false);
    void onOrderUpdated(order);
    onClose();
  };

  const handleContactSupport = () => {
    setShowCancelledView(false);
    void onOrderUpdated(order);
    onContactSupport?.();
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
  const sellerAcceptedMessage = messages.find((m) => isAcceptedSystemMessage(m));
  // The accept endpoint stamps expires_at, so a live timer means the order was
  // already accepted even before the chat history finishes loading. Without
  // this the seller briefly saw the "Accept Order" button again on open.
  const sellerHasAccepted = Boolean(sellerAcceptedMessage) || Boolean(order.expires_at);
  const showSellerAcceptedBanner = Boolean(
    amBuyer && sellerAcceptedMessage && order.status === 'ESCROW_LOCKED'
  );
  const counterpartyName = amBuyer ? order.seller_name : order.buyer_name;
  const cur = String(order.fiat_currency || 'USD').toUpperCase();
  // Escrow fee captured on the order. It is funded from the seller's
  // escrow lock (platform revenue) — shown here so both sides see the full cost.
  const networkingFee = Number(order.fee_usd || 0);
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
      setPayReceiptName('');
      setShowPayView(false);
      setSuccessMsg('Payment has been completed. The seller has been notified to verify and release your USDT.');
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

  const appealReasons = [
    {
      key: 'unreleased',
      label: amBuyer ? "Paid, but seller hasn't released crypto" : 'Buyer marked paid but funds not received',
    },
    { key: 'amount', label: 'Incorrect payment amount' },
    { key: 'unresponsive', label: amBuyer ? 'Seller unresponsive in chat' : 'Buyer unresponsive in chat' },
    { key: 'other', label: 'Other issue' },
  ];

  const handleSubmitAppeal = async () => {
    setError(null);
    setSuccessMsg(null);
    setBusyAction(true);
    try {
      if (appealProof) {
        const proofRes = await apiFetch<{ message: P2PMessage }>(`/api/p2p/orders/${order.id}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            body: 'Payment proof attached for my appeal.',
            attachment_data: appealProof,
          }),
        });
        if (proofRes.message) {
          setMessages((prev) =>
            prev.some((m) => m.id === proofRes.message!.id) ? prev : [...prev, proofRes.message!],
          );
        }
      }

      const reasonLabel = appealReasons.find((r) => r.key === appealReasonKey)?.label || 'Other issue';
      const composedReason = appealDetails.trim()
        ? `${reasonLabel} — ${appealDetails.trim()}`
        : reasonLabel;
      const res = await apiFetch<{ order: P2POrder; message?: P2PMessage }>(
        `/api/p2p/orders/${order.id}/dispute`,
        { method: 'POST', body: JSON.stringify({ reason: composedReason }) },
      );
      setOrder(res.order);
      if (res.message) {
        setMessages((prev) => (prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]));
      }
      setShowDisputeView(false);
      setShowDisputeBox(false);
      setAppealDetails('');
      setAppealProof(null);
      setAppealProofName('');
      setSuccessMsg('Appeal submitted. Escrow stays frozen until Master Admin resolves it.');
      await onOrderUpdated(res.order);
    } catch (err: any) {
      setError(err?.message || 'Unable to submit appeal.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendMessage = async (customText?: string) => {    const textToSend = (customText !== undefined ? customText : chatText).trim();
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

  const statusLabel =
    order.status === 'ESCROW_LOCKED'
      ? 'Escrow Locked'
      : order.status === 'PAID'
      ? 'Paid'
      : order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER'
      ? 'Completed'
      : order.status === 'DISPUTED'
      ? 'Disputed'
      : order.status === 'RESOLVED_SELLER'
      ? 'Refunded'
      : 'Cancelled';

  const stepIndex =
    order.status === 'ESCROW_LOCKED'
      ? 1
      : order.status === 'PAID'
      ? 2
      : order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER'
      ? 3
      : 2;

  const quickReplies = amBuyer
    ? ['Share your payment number please', 'Paid — please verify & release']
    : ['Please pay & upload the receipt', 'Received — releasing USDT now'];

  const paymentRows: Array<{ key: string; label: string; value?: string | null; mono?: boolean; highlight?: boolean }> = [
    { key: 'type', label: 'Account Type', value: sellerSnapshot?.account_type },
    { key: 'name', label: 'Account name', value: sellerSnapshot?.account_label },
    { key: 'number', label: 'Account / Pay ID', value: sellerSnapshot?.account_number, mono: true },
    ...(sellerSnapshot?.extra_details
      ? [{ key: 'extra', label: 'Bank / Branch', value: sellerSnapshot.extra_details }]
      : []),
  ].filter((row) => Boolean(row.value));

  // Latest receipt uploaded by the buyer (shown to the seller for verification)
  const buyerReceipt =
    [...messages]
      .reverse()
      .find((m) => m.attachment_data && m.sender_id === order.buyer_id)?.attachment_data || null;

  const cancelledReason =
    order.admin_resolution_note ||
    order.dispute_reason ||
    (order.dispute_opened_by
      ? order.dispute_opened_by === order.buyer_id
        ? 'Cancelled by Buyer'
        : 'Cancelled by Seller'
      : 'Payment window expired');

  const chatBody = (
    <>
              {/* Chat header: counterparty */}
              <div className="px-2.5 py-1.5 border-b border-[#262626] flex items-center justify-between gap-2 bg-[#0d0d0d] shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setShowChatView(false)}
                    aria-label="Back"
                    className="lg:hidden w-11 h-11 -ml-1.5 shrink-0 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="relative flex items-center justify-center w-8 h-8 rounded-full bg-[#171717] border border-[#262626] shrink-0">
                    <span className="text-xs font-bold text-[#F0B90B]">
                      {counterpartyName.charAt(0).toUpperCase()}
                    </span>
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#0d0d0d] ${
                        counterpartyPresence?.online ? 'bg-[#3FE397]' : 'bg-[#4A4D55]'
                      }`}
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-xs font-bold text-[#E2E2EA] truncate">{counterpartyName}</span>
                      <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                    </div>
                    <p className="text-[11px] text-[#9B8F79] truncate flex items-center gap-1.5">
                      <span className={counterpartyPresence?.online ? 'text-[#3FE397] font-semibold' : 'text-[#9B8F79]'}>
                        {counterpartyPresence === null
                          ? 'Checking…'
                          : counterpartyPresence.online
                            ? 'Online'
                            : counterpartyPresence.lastSeenAt
                              ? `Offline · last seen ${formatDateTime(counterpartyPresence.lastSeenAt)}`
                              : 'Offline'}
                      </span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={goToPayment}
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] transition-colors shrink-0"
                >
                  <Info className="w-4 h-4" />
                  <span className="hidden sm:inline">Details</span>
                </button>
              </div>

              {/* Pinned order summary banner */}
              <div className="px-2.5 py-1 bg-[#0d0d0d] border-b border-[#262626] shrink-0">
                <div className="flex items-center justify-between gap-2 rounded-xl bg-[#171717] border border-[#262626] px-2.5 py-1.5">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-[#3FE397] font-mono-tabular">
                        {amBuyer ? 'Buy' : 'Sell'} {formatUsd(order.amount_vusd)} USDT
                      </span>
                      {order.status === 'ESCROW_LOCKED' && order.expires_at && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-semibold font-mono-tabular">
                          <Clock className="w-3 h-3" />
                          <span>{countdown.expired ? 'Expired' : countdown.label}</span>
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#9B8F79] truncate">
                      <span className="text-[#E2E2EA] font-medium font-mono-tabular">
                        {formatFiatAmount(order.fiat_total, cur)} {cur}
                      </span>{' '}
                      · {statusLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={goToPayment}
                    className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-[11px] font-bold transition-colors"
                  >
                    View Payment
                  </button>
                </div>
              </div>

              {/* Message Feed */}
              <div ref={chatScrollRef} className="flex-1 overflow-y-auto p-2.5 space-y-2.5 bg-black">
                <div className="flex items-start gap-2.5 rounded-xl bg-[#171717] border border-[#262626] px-2.5 py-2">
                  <ShieldCheck className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed text-[#D3C5AC]">
                    Never release or cancel outside the platform.
                  </p>
                </div>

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
                          className="max-w-[88%] border border-[#F0B90B]/30 bg-[#F0B90B]/10 rounded-xl px-3.5 py-2.5 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-[#F0B90B] font-semibold">
                            <span className="inline-flex items-center gap-1.5">
                              <BellRing className="w-3.5 h-3.5 text-[#F0B90B]" />
                              <span>Escrow Release Alert</span>
                            </span>
                            <span className="text-[10px] font-normal text-[#F0B90B]/80">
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
                          <div className="max-w-[92%] rounded-full bg-[#171717] border border-[#262626] px-3 py-1.5 text-center">
                            <p className="text-[11px] leading-snug text-[#9B8F79] line-clamp-2">{msg.body}</p>
                          </div>
                        </div>
                      );
                    }

                    const isMine = msg.sender_id === user.id;

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col max-w-[80%] sm:max-w-[75%] ${isMine ? 'items-end ml-auto' : 'items-start'}`}
                      >
                        <div
                          className={`rounded-2xl border px-3.5 py-2.5 text-xs space-y-2 ${
                            isMine
                              ? 'border-[#F0B90B]/35 bg-[#F0B90B]/12 text-[#E2E2EA] rounded-br-md'
                              : 'border-[#262626] bg-[#171717] text-[#E2E2EA] rounded-bl-md'
                          }`}
                        >
                          {!isMine && msg.sender_role === 'ADMIN' && (
                            <p className="text-[10px] font-bold uppercase tracking-wide opacity-70">Admin</p>
                          )}
                          {msg.body && (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.body}</p>
                          )}
                          {msg.attachment_data && (
                            <button
                              type="button"
                              onClick={() => setPreviewImg(msg.attachment_data || null)}
                              aria-label="View payment receipt full screen"
                              className="group relative block h-24 w-24 overflow-hidden rounded-lg border border-[#262626] bg-[#000000]"
                            >
                              <img
                                src={msg.attachment_data}
                                alt="Payment receipt"
                                className="h-full w-full object-cover"
                              />
                              <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-gradient-to-t from-black/90 to-transparent pb-1 pt-3 text-[10px] font-semibold text-white">
                                <Maximize2 className="h-3 w-3" />
                                View
                              </span>
                            </button>
                          )}
                          <div className="flex items-center justify-end gap-1 pt-0.5 text-[9px] leading-none text-[#9B8F79]">
                            <span>{formatDateTime(msg.created_at)}</span>
                            <CheckCheck
                              className={`w-3 h-3 ${msg.read_at ? 'text-[#3FE397]' : 'text-[#9B8F79]'}`}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Quick Replies + Composer */}
              <div className="px-2.5 pt-2 pb-2.5 border-t border-[#262626] bg-[#0a0a0a] space-y-2.5 shrink-0">
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {quickReplies.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sendingMsg}
                      onClick={() => handleSendMessage(q)}
                      className="shrink-0 text-[11px] leading-[14px] px-3 py-1.5 bg-[#171717] hover:bg-[#262626] border border-[#262626] hover:border-[#F0B90B]/60 text-[#D3C5AC] hover:text-[#E2E2EA] rounded-full transition-colors"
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
                    aria-label="Attach image"
                    className="h-10 w-10 shrink-0 flex items-center justify-center bg-[#171717] border border-[#262626] hover:border-[#4A4D55] text-[#D3C5AC] hover:text-[#E2E2EA] rounded-lg transition-colors"
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>
                  <input
                    ref={chatInputRef}
                    type="text"
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    placeholder="Type a message..."
                    className="flex-1 min-w-0 h-10 px-3.5 text-xs bg-[#171717] text-[#E2E2EA] placeholder:text-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || (!chatText.trim() && !chatImage)}
                    aria-label="Send message"
                    className="h-10 w-10 shrink-0 inline-flex items-center justify-center bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-50 text-[#000000] rounded-lg transition-colors"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
    </>
  );

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-50 bg-black/75 flex items-stretch sm:items-center justify-center p-0 sm:p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-[#0a0a0a] border-0 sm:border sm:border-[#262626] rounded-none sm:rounded-xl max-w-5xl w-full h-full sm:h-auto max-h-[100dvh] sm:max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0"
        >
          {showDisputeView ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Appeal / Dispute header */}
              <div className="px-3 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowDisputeView(false)}
                  aria-label="Back to order"
                  className="w-11 h-11 -ml-1.5 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-bold text-[#E2E2EA]">Appeal / Dispute</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowDisputeView(false);
                    onContactSupport?.();
                  }}
                  aria-label="Help"
                  className="w-11 h-11 -mr-1.5 flex items-center justify-center rounded-full text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <Info className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-6 space-y-4 w-full max-w-md mx-auto">
                {/* Order reference */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#9B8F79] font-mono-tabular">Order #{order.id}</span>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#F0B90B]/12 border border-[#F0B90B]/30 text-[#F0B90B] text-[10px] font-semibold">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B]" />
                      Appeal / Dispute
                    </span>
                  </div>
                  <div>
                    <p className="text-base font-bold text-[#E2E2EA] font-mono-tabular">
                      {amBuyer ? 'Buy' : 'Sell'} {formatUsd(order.amount_vusd)} USDT
                    </p>
                    <p className="text-[11px] text-[#9B8F79] font-mono-tabular mt-0.5">
                      Total: {formatFiatAmount(order.fiat_total, cur)} {cur}
                    </p>
                  </div>
                  <div className="pt-2.5 border-t border-[#262626] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#9B8F79]">Merchant</span>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#E2E2EA] min-w-0">
                      <span className="truncate">{counterpartyName}</span>
                      <ShieldCheck className="w-4 h-4 text-[#F0B90B] shrink-0" />
                    </span>
                  </div>
                </div>

                {/* Reason */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[#E2E2EA]">Reason for Appeal</h4>
                  <div className="space-y-2" role="radiogroup" aria-label="Reason for Appeal">
                    {appealReasons.map((reason) => {
                      const active = appealReasonKey === reason.key;
                      return (
                        <button
                          key={reason.key}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setAppealReasonKey(reason.key)}
                          className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left transition-colors ${
                            active
                              ? 'bg-[#171717] border-[#F0B90B]'
                              : 'bg-[#0d0d0d] border-[#262626] hover:bg-[#171717]'
                          }`}
                        >
                          <span
                            className={`text-xs ${active ? 'text-[#E2E2EA]' : 'text-[#9B8F79]'}`}
                          >
                            {reason.label}
                          </span>
                          <span
                            className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                              active
                                ? 'border-[#F0B90B] bg-[#F0B90B]'
                                : 'border-[#4A4D55]'
                            }`}
                          >
                            {active && <span className="w-2 h-2 rounded-full bg-black" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Proof upload */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold text-[#E2E2EA]">Upload Payment Proof</h4>
                  <input
                    ref={appealFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        readImageFile(f, setAppealProof);
                        setAppealProofName(f.name || 'payment_proof.jpg');
                      }
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => appealFileRef.current?.click()}
                    className="w-full rounded-xl border border-dashed border-[#3a3a3a] bg-[#0d0d0d] hover:bg-[#171717] hover:border-[#F0B90B]/60 transition-colors px-4 py-5 text-center"
                  >
                    <div className="flex flex-col items-center gap-2">
                      <div className="w-10 h-10 rounded-full bg-[#262626] flex items-center justify-center">
                        <ImagePlus className="w-5 h-5 text-[#F0B90B]" />
                      </div>
                      <p className="text-[11px] text-[#9B8F79]">
                        Tap to upload bank receipt or screenshot
                      </p>
                    </div>
                  </button>
                  {appealProof && (
                    <div className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#171717] border border-[#262626] max-w-full">
                      <ImagePlus className="w-4 h-4 text-[#F0B90B] shrink-0" />
                      <span className="text-[11px] text-[#E2E2EA] truncate">{appealProofName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppealProof(null);
                          setAppealProofName('');
                        }}
                        aria-label="Remove attached file"
                        className="ml-1 text-[#9B8F79] hover:text-[#E2E2EA] shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Details */}
                <div className="space-y-2">
                  <label htmlFor="appeal-details" className="block text-xs font-semibold text-[#E2E2EA]">
                    Additional Details
                  </label>
                  <textarea
                    id="appeal-details"
                    rows={4}
                    value={appealDetails}
                    onChange={(e) => setAppealDetails(e.target.value)}
                    placeholder="Describe the issue clearly for our support team..."
                    className="w-full rounded-lg bg-[#0d0d0d] border border-[#262626] focus:border-[#F0B90B] text-[#E2E2EA] placeholder:text-[#9B8F79] text-xs p-3 resize-none outline-none transition-colors"
                  />
                </div>

                {/* Escrow notice */}
                <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-xl bg-[#171717] border border-[#262626]">
                  <ShieldCheck className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed text-[#9B8F79]">
                    <span className="text-[#E2E2EA] font-medium">
                      {formatUsd(order.amount_vusd)} USDT
                    </span>{' '}
                    is locked in P2P Escrow. Support typically responds within 15–30 minutes.
                  </p>
                </div>

                {error && (
                  <p className="text-[11px] text-[#ff3b3b] bg-[#ff3b3b]/10 border border-[#ff3b3b]/30 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}
              </div>

              {/* Sticky actions */}
              <div className="shrink-0 bg-[#0d0d0d]/95 border-t border-[#262626] px-4 pt-3 pb-4 space-y-2.5 w-full max-w-md mx-auto">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleSubmitAppeal}
                  className="w-full h-11 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-75 disabled:cursor-wait text-black text-sm font-bold transition-colors"
                >
                  {busyAction && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{busyAction ? 'Submitting...' : 'Submit Appeal'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDisputeView(false);
                    openChatFromScreen();
                  }}
                  className="w-full h-10 rounded-lg bg-[#171717] border border-[#262626] hover:bg-[#262626] text-[#E2E2EA] text-xs font-semibold transition-colors"
                >
                  Back to Order Chat
                </button>
              </div>
            </div>
          ) : showCancelledView ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Cancelled screen header */}
              <div className="px-3 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCancelledDismiss}
                  aria-label="Close"
                  className="w-11 h-11 -ml-1.5 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-bold text-[#E2E2EA]">Order Cancelled</h3>
                <button
                  type="button"
                  onClick={handleContactSupport}
                  aria-label="Contact support"
                  className="w-11 h-11 -mr-1.5 flex items-center justify-center rounded-full text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <Info className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-6 space-y-4 w-full max-w-md mx-auto">
                {/* Hero */}
                <div className="flex flex-col items-center text-center">
                  <div className="relative mb-4 w-20 h-20 rounded-full bg-[#ff3b3b]/15 ring-8 ring-[#ff3b3b]/5 flex items-center justify-center">
                    <div className="w-14 h-14 rounded-full bg-[#ff3b3b]/25 border border-[#ff3b3b]/40 flex items-center justify-center">
                      <X className="w-7 h-7 text-[#ff3b3b]" strokeWidth={2.5} />
                    </div>
                  </div>
                  <div className="text-3xl font-bold text-[#E2E2EA] font-mono-tabular tracking-tight">
                    {formatUsd(order.amount_vusd)} USDT
                  </div>
                  <div className="mt-2.5 inline-flex items-center px-3 py-1 rounded-full bg-[#ff3b3b]/15 border border-[#ff3b3b]/30 text-[#ff3b3b] text-[11px] font-semibold">
                    Cancelled • No Funds Deducted
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#9B8F79] max-w-[280px]">
                    This P2P {amBuyer ? 'buy' : 'sell'} order was cancelled. No funds were deducted.
                  </p>
                </div>

                {/* Summary */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between pb-2.5 border-b border-[#262626]">
                    <span className="text-sm font-semibold text-[#E2E2EA]">Order Summary</span>
                    <span className="px-2 py-0.5 rounded bg-[#262626] text-[10px] text-[#9B8F79] font-semibold">
                      {amBuyer ? 'Buy' : 'Sell'} USDT
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Order Number</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('order-id', order.id)}
                      className="inline-flex items-center gap-1.5 text-[#E2E2EA] hover:text-[#F0B90B] transition-colors font-mono-tabular"
                    >
                      <span>#{order.id}</span>
                      {copiedKey === 'order-id' ? (
                        <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Fiat Amount</span>
                    <span className="text-sm font-semibold text-[#E2E2EA] font-mono-tabular">
                      {formatFiatAmount(order.fiat_total, cur)} {cur}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Price</span>
                    <span className="text-[#E2E2EA] font-mono-tabular">
                      {formatFiatAmount(
                        Number(order.fiat_total) / Math.max(Number(order.amount_vusd), 0.0001),
                        cur,
                      )}{' '}
                      <span className="text-[10px] text-[#9B8F79]">{cur}</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Crypto Amount</span>
                    <span className="text-sm font-semibold text-[#E2E2EA] font-mono-tabular">
                      {formatUsd(order.amount_vusd)} USDT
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
                    <span className="text-[#9B8F79]">Merchant</span>
                    <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium min-w-0">
                      <span className="truncate">{counterpartyName}</span>
                      <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Cancelled Time</span>
                    <span className="text-[11px] text-[#9B8F79] font-mono-tabular text-right">
                      {formatDateTime(order.updated_at || order.created_at)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Reason</span>
                    <span className="text-[#ff3b3b] text-right">{cancelledReason}</span>
                  </div>
                </div>

                {/* Support notice */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl px-3.5 py-3 flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-relaxed text-[#9B8F79]">
                    Already paid? Please contact Customer Support with your payment receipt to resolve this
                    order.
                  </p>
                </div>
              </div>

              {/* Sticky actions */}
              <div className="shrink-0 bg-[#0d0d0d]/95 border-t border-[#262626] px-4 pt-3 pb-4 space-y-2.5 w-full max-w-md mx-auto">
                <button
                  type="button"
                  onClick={handleCancelledDismiss}
                  className="w-full h-11 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-black text-sm font-bold transition-colors"
                >
                  Back to P2P Trading
                </button>
                <button
                  type="button"
                  onClick={handleContactSupport}
                  className="w-full h-11 rounded-lg bg-[#171717] border border-[#262626] hover:bg-[#262626] text-[#E2E2EA] text-sm font-semibold transition-colors"
                >
                  Contact Support
                </button>
              </div>
            </div>
          ) : showCompletedView ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Completed screen header */}
              <div className="px-3 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCompletedDismiss}
                  aria-label="Close"
                  className="w-11 h-11 -ml-1.5 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-bold text-[#E2E2EA]">Order Completed</h3>
                <button
                  type="button"
                  onClick={handleCompletedDismiss}
                  aria-label="Close"
                  className="w-11 h-11 -mr-1.5 flex items-center justify-center rounded-full text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-5 pb-6 space-y-4 w-full max-w-md mx-auto">
                {/* Success hero */}
                <div className="flex flex-col items-center text-center">
                  <div className="relative mb-4">
                    <div className="w-20 h-20 rounded-full bg-[#3FE397]/10 border border-[#3FE397]/40 flex items-center justify-center">
                      <div className="w-14 h-14 rounded-full bg-[#3FE397] flex items-center justify-center">
                        <Check className="w-7 h-7 text-black" strokeWidth={3} />
                      </div>
                    </div>
                  </div>
                  <div className="text-3xl font-bold text-[#E2E2EA] font-mono-tabular tracking-tight">
                    {formatUsd(order.amount_vusd)} USDT
                  </div>
                  <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#3FE397]/12 border border-[#3FE397]/30 text-[#3FE397] text-[11px] font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#3FE397]" />
                    <span>
                      Completed • Released to {amBuyer ? 'Main Balance' : 'Seller'}
                    </span>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-[#9B8F79] max-w-[280px]">
                    Your P2P {amBuyer ? 'buy' : 'sell'} order has been completed successfully.
                  </p>
                </div>

                {/* Summary */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Order Number</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('order-id', order.id)}
                      className="inline-flex items-center gap-1.5 text-[#E2E2EA] hover:text-[#F0B90B] transition-colors font-mono-tabular"
                    >
                      <span>#{order.id}</span>
                      {copiedKey === 'order-id' ? (
                        <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                      )}
                    </button>
                  </div>
                  <div className="h-px bg-[#262626]" />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Fiat Amount</span>
                    <span className="text-sm font-bold text-[#E2E2EA] font-mono-tabular">
                      {formatFiatAmount(order.fiat_total, cur)} {cur}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Price</span>
                    <span className="text-[#E2E2EA] font-mono-tabular">
                      {formatFiatAmount(
                        Number(order.fiat_total) / Math.max(Number(order.amount_vusd), 0.0001),
                        cur,
                      )}{' '}
                      <span className="text-[10px] text-[#9B8F79]">{cur}</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">
                      Crypto {amBuyer ? 'Received' : 'Released'}
                    </span>
                    <span className="text-sm font-bold text-[#3FE397] font-mono-tabular">
                      {formatUsd(order.amount_vusd)} USDT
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
                    <span className="text-[#9B8F79]">Merchant</span>
                    <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium min-w-0">
                      <span className="truncate">{counterpartyName}</span>
                      <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Completed Time</span>
                    <span className="text-[11px] text-[#9B8F79] font-mono-tabular text-right">
                      {formatDateTime(order.updated_at || order.paid_at || order.created_at)}
                    </span>
                  </div>
                </div>

                {/* Rating */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-4 space-y-3">
                  <h4 className="text-xs font-semibold text-[#E2E2EA]">
                    Rate Your Experience with {counterpartyName}
                  </h4>
                  <div className="flex items-center gap-2">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        aria-label={`${star} star`}
                        onClick={() => {
                          setRating(star);
                          saveRating(star, ratingTags);
                        }}
                        className="p-0.5 active:scale-95 transition-transform"
                      >
                        <span
                          className={`text-2xl leading-none ${
                            star <= rating ? 'text-[#F0B90B]' : 'text-[#4A4D55]'
                          }`}
                        >
                          ★
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ratingTagsCatalog.map((tag) => {
                      const active = ratingTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? ratingTags.filter((t) => t !== tag)
                              : [...ratingTags, tag];
                            setRatingTags(next);
                            saveRating(rating, next);
                          }}
                          className={`h-7 px-3 rounded-full text-[11px] font-medium border transition-colors ${
                            active
                              ? 'bg-[#F0B90B]/10 border-[#F0B90B] text-[#F0B90B]'
                              : 'bg-[#0d0d0d] border-[#262626] text-[#9B8F79] hover:text-[#E2E2EA]'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sticky actions */}
              <div className="shrink-0 bg-[#0d0d0d]/95 border-t border-[#262626] px-4 pt-3 pb-4 space-y-2.5 w-full max-w-md mx-auto">
                <button
                  type="button"
                  onClick={handleViewWallet}
                  className="w-full h-11 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-black text-sm font-bold transition-colors"
                >
                  View Wallet
                </button>
                <button
                  type="button"
                  onClick={handleCompletedDismiss}
                  className="w-full h-11 rounded-lg bg-[#171717] border border-[#262626] hover:bg-[#262626] text-[#E2E2EA] text-sm font-semibold transition-colors"
                >
                  Back to P2P Trading
                </button>
              </div>
            </div>
          ) : showCreatedView ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Created screen header */}
              <div className="px-3 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreatedView(false);
                    requestAnimationFrame(() => scrollToPayment());
                  }}
                  aria-label="Proceed to order room"
                  className="w-11 h-11 -ml-1.5 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-bold text-[#E2E2EA]">Order Created</h3>
                <button
                  type="button"
                  onClick={() => setShowCreatedView(false)}
                  aria-label="Order details"
                  className="w-11 h-11 -mr-1.5 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <Info className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-5 space-y-4 w-full max-w-md mx-auto">
                {/* Hero */}
                <div className="flex flex-col items-center text-center">
                  <div className="relative mb-3.5 w-20 h-20 rounded-full bg-[#F0B90B]/18 border border-[#F0B90B]/35 flex items-center justify-center">
                    <div className="w-14 h-14 rounded-full border-2 border-[#F0B90B] flex items-center justify-center">
                      <Check className="w-7 h-7 text-[#F0B90B]" strokeWidth={2.5} />
                    </div>
                  </div>
                  <h2 className="text-2xl font-bold text-[#E2E2EA] tracking-tight">
                    {formatUsd(order.amount_vusd)} USDT Reserved
                  </h2>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#B8AB93] max-w-[340px]">
                    Your P2P {amBuyer ? 'Buy' : 'Sell'} order has been created and{' '}
                    {formatUsd(order.amount_vusd)} USDT is locked in Escrow. Please complete payment within
                    the time limit.
                  </p>
                </div>

                {/* Stepper */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-4">
                  <div className="relative flex items-start justify-between">
                    <div className="absolute top-3.5 left-[16%] right-[16%] h-[2px] bg-[#262626]">
                      <div
                        className={`h-full bg-[#F0B90B]/70 transition-all ${
                          stepIndex >= 3 ? 'w-full' : stepIndex >= 2 ? 'w-1/2' : 'w-0'
                        }`}
                      />
                    </div>
                    {[
                      { step: 1, label: 'Order Created' },
                      { step: 2, label: 'Payment Pending' },
                      { step: 3, label: 'Crypto Released' },
                    ].map((item) => {
                      const done = stepIndex > item.step || (item.step === 3 && stepIndex >= 3);
                      const active = stepIndex === item.step && !done;
                      return (
                        <div key={item.step} className="relative z-10 flex flex-col items-center text-center w-1/3">
                          <div
                            className={`w-7 h-7 rounded-full flex items-center justify-center mb-2 text-[11px] font-bold ${
                              done
                                ? 'bg-[#F0B90B] text-black'
                                : active
                                ? 'bg-[#171717] border border-[#F0B90B] text-[#F0B90B]'
                                : 'bg-[#1f1f1f] border border-[#333] text-[#9B8F79]'
                            }`}
                          >
                            {done ? <Check className="w-4 h-4" /> : item.step}
                          </div>
                          <span
                            className={`text-[10px] leading-tight ${
                              done ? 'text-[#F0B90B] font-semibold' : active ? 'text-[#E2E2EA] font-semibold' : 'text-[#9B8F79]'
                            }`}
                          >
                            {item.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Order summary */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-4">
                  <div className="flex items-center justify-between pb-3 border-b border-[#262626]">
                    <h4 className="text-sm font-semibold text-[#E2E2EA]">Order Summary</h4>
                    <span className="px-2.5 py-1 rounded-full bg-[#3FE397]/15 text-[#3FE397] text-[10px] font-semibold">
                      {amBuyer ? 'Buy' : 'Sell'} USDT
                    </span>
                  </div>

                  <div className="mt-3 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Order ID</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('order-id', order.id)}
                        className="inline-flex items-center gap-1.5 text-[#E2E2EA] hover:text-[#F0B90B] transition-colors font-mono-tabular"
                      >
                        <span>#{order.id}</span>
                        {copiedKey === 'order-id' ? (
                          <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">{amBuyer ? 'Seller' : 'Buyer'}</span>
                      <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium min-w-0">
                        <span className="truncate">{counterpartyName}</span>
                        <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Fiat Amount</span>
                      <span className="text-sm font-bold text-[#F0B90B] font-mono-tabular">
                        {formatFiatAmount(order.fiat_total, cur)} {cur}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Price</span>
                      <span className="text-[#E2E2EA] font-mono-tabular">
                        {formatFiatAmount(
                          Number(order.fiat_total) / Math.max(Number(order.amount_vusd), 0.0001),
                          cur,
                        )}{' '}
                        <span className="text-[10px] text-[#9B8F79]">{cur}</span>
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Crypto Amount</span>
                      <span className="text-sm font-bold text-[#3FE397] font-mono-tabular">
                        {formatUsd(order.amount_vusd)} USDT
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Payment Method</span>
                      <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
                        <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
                        {order.payment_method}
                      </span>
                    </div>
                  </div>

                </div>
              </div>

              {/* Sticky actions */}
              <div className="shrink-0 bg-[#0d0d0d]/95 border-t border-[#262626] px-4 pt-3 pb-5 space-y-2.5 w-full max-w-md mx-auto">
                <button
                  type="button"
                  onClick={() => {
                    setShowCreatedView(false);
                    requestAnimationFrame(() => scrollToPayment());
                  }}
                  className="w-full h-12 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-black text-sm font-bold transition-colors"
                >
                  Proceed to Pay ({formatFiatAmount(order.fiat_total, cur)} {cur})
                </button>
                <div className="flex items-stretch gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      openChatFromScreen();
                    }}
                    className="flex-[2.2] h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#171717] border border-[#262626] hover:bg-[#262626] text-[#E2E2EA] text-sm font-semibold transition-colors"
                  >
                    <MessageSquare className="w-4 h-4" />
                    Chat with {amBuyer ? 'Seller' : 'Buyer'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => {
                      setShowCreatedView(false);
                      handleCancelOrder();
                    }}
                    className="flex-1 h-11 bg-[#171717] border border-[#262626] hover:bg-[#262626] disabled:opacity-60 text-[#9B8F79] hover:text-[#ff3b3b] text-[11px] font-medium rounded-lg transition-colors"
                  >
                    {busyAction ? 'Cancelling...' : 'Cancel Order'}
                  </button>
                </div>
              </div>
            </div>
          ) : showPayView ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Confirm payment header */}
              <div className="px-3 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowPayView(false)}
                  aria-label="Back to order room"
                  className="w-11 h-11 -ml-1.5 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-bold text-[#E2E2EA]">Confirm Payment</h3>
                <button
                  type="button"
                  onClick={() => {
                    setShowPayView(false);
                    onContactSupport?.();
                  }}
                  aria-label="Help"
                  className="w-11 h-11 -mr-1.5 flex items-center justify-center rounded-full text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <Info className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleMarkPaid} className="flex flex-col flex-1 min-h-0">
                <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-6 space-y-4 w-full max-w-md mx-auto">
                  {/* Amount summary */}
                  <div className="bg-[#171717] border border-[#262626] rounded-xl p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Amount to pay</span>
                      <span className="text-sm font-bold text-[#F0B90B] font-mono-tabular">
                        {formatFiatAmount(order.fiat_total, cur)} {cur}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Payment method</span>
                      <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
                        <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
                        {order.payment_method}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Pay to</span>
                      <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium min-w-0">
                        <span className="truncate">{order.seller_name}</span>
                        <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                      </span>
                    </div>
                    <p className="pt-2.5 border-t border-[#262626] text-[11px] leading-relaxed text-[#9B8F79]">
                      Add the transaction ID from your {order.payment_method} transfer so {order.seller_name}{' '}
                      can verify it.
                    </p>
                  </div>

                  {/* Transaction ID */}
                  <div className="space-y-2">
                    <label htmlFor="pay-trxid" className="block text-xs font-semibold text-[#E2E2EA]">
                      Transaction ID
                    </label>
                    <input
                      id="pay-trxid"
                      type="text"
                      required
                      autoFocus
                      value={payRefInput}
                      onChange={(e) => setPayRefInput(e.target.value)}
                      placeholder="TrxID or last 4 digits"
                      className="w-full h-11 px-3.5 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder:text-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B] transition-colors"
                    />
                  </div>

                  {/* Receipt upload */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-[#E2E2EA]">
                      Payment Receipt <span className="text-[#9B8F79] font-normal">(optional)</span>
                    </h4>
                    <input
                      ref={payFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          readImageFile(f, setPayReceiptData);
                          setPayReceiptName(f.name || 'receipt.jpg');
                        }
                        e.target.value = '';
                      }}
                    />
                    {payReceiptData ? (
                      <div className="rounded-xl border border-[#3a3a3a] bg-[#171717] px-3.5 py-3">
                        <div className="flex items-center gap-3">
                          <img
                            src={payReceiptData}
                            alt="Payment receipt"
                            className="w-12 h-12 rounded-lg object-cover border border-[#262626] shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-medium text-[#E2E2EA] truncate">
                              {payReceiptName || 'Receipt attached'}
                            </p>
                            <p className="text-[11px] text-[#3FE397]">Receipt ready to send</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => payFileRef.current?.click()}
                            className="h-8 px-3 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-black text-[11px] font-bold shrink-0 transition-colors"
                          >
                            Attach
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setPayReceiptData(null);
                              setPayReceiptName('');
                            }}
                            aria-label="Remove receipt"
                            className="inline-flex h-11 w-11 items-center justify-center text-[#9B8F79] hover:text-[#ff3b3b] shrink-0 transition-colors"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => payFileRef.current?.click()}
                        className="w-full rounded-xl border border-dashed border-[#3a3a3a] bg-[#171717] hover:bg-[#1f1f1f] hover:border-[#F0B90B]/60 transition-colors px-4 py-5 text-center"
                      >
                        <div className="flex flex-col items-center gap-2">
                          <div className="w-10 h-10 rounded-full bg-[#262626] flex items-center justify-center">
                            <ImagePlus className="w-5 h-5 text-[#F0B90B]" />
                          </div>
                          <p className="text-[11px] text-[#9B8F79]">Tap to upload payment receipt screenshot</p>
                          <span className="inline-flex items-center gap-1.5 h-7 px-3.5 rounded-lg bg-[#F0B90B] text-black text-[11px] font-bold">
                            <ImagePlus className="w-3.5 h-3.5" />
                            Attach
                          </span>
                        </div>
                      </button>
                    )}
                  </div>

                  {/* Safety note */}
                  <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-xl bg-[#171717] border border-[#262626]">
                    <ShieldCheck className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
                    <p className="text-[11px] leading-relaxed text-[#D3C5AC]">
                      Only confirm after sending exactly{' '}
                      <span className="font-bold text-[#3FE397]">
                        {formatFiatAmount(order.fiat_total, cur)} {cur}
                      </span>{' '}
                      from your own account. Never write USDT or crypto in the transfer note.
                    </p>
                  </div>

                  {error && (
                    <p className="text-[11px] text-[#ff3b3b] bg-[#ff3b3b]/10 border border-[#ff3b3b]/30 rounded-lg px-3 py-2">
                      {error}
                    </p>
                  )}
                </div>

                {/* Sticky actions */}
                <div className="shrink-0 bg-[#0d0d0d]/95 border-t border-[#262626] px-4 pt-3 pb-5 space-y-2.5 w-full max-w-md mx-auto">
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="w-full h-12 rounded-lg bg-[#00C77E] hover:bg-[#00A96B] disabled:opacity-60 text-white text-sm font-bold transition-colors inline-flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{busyAction ? 'Notifying Seller...' : 'Payment Sent'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setShowPayView(false)}
                    className="w-full h-11 rounded-lg bg-[#171717] border border-[#262626] hover:bg-[#262626] text-[#E2E2EA] text-sm font-semibold transition-colors"
                  >
                    Back
                  </button>
                </div>
              </form>
            </div>
          ) : showReleasingView ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Releasing screen header */}
              <div className="px-3 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowReleasingView(false)}
                  aria-label="Back to order room"
                  className="w-11 h-11 -ml-1.5 flex items-center justify-center rounded-lg text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h3 className="text-sm font-bold text-[#E2E2EA] font-mono-tabular truncate">
                  Order #{order.id}
                </h3>
                <button
                  type="button"
                  onClick={openChatFromScreen}
                  aria-label="Open seller chat"
                  className="relative w-11 h-11 -mr-1.5 flex items-center justify-center rounded-lg text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
                >
                  <MessageSquare className="w-5 h-5" />
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#F0B90B]" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-4 pb-6 space-y-5 w-full max-w-md mx-auto">
                {/* Hero */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#171717] border border-[#262626]">
                      <span className="relative flex h-2 w-2">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F0B90B] opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#F0B90B]" />
                      </span>
                      <span className="text-[11px] font-semibold text-[#F0B90B]">Releasing Crypto</span>
                    </div>
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#171717] border border-[#262626]">
                      <Clock className="w-4 h-4 text-[#F0B90B]" />
                      <span className="text-[11px] text-[#9B8F79]">
                        Waiting{' '}
                        <span className="text-[#E2E2EA] font-semibold font-mono-tabular">
                          {formatElapsed(order.paid_at, nowMs)}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="text-3xl font-bold text-[#E2E2EA] font-mono-tabular tracking-tight">
                      {formatUsd(order.amount_vusd)}{' '}
                      <span className="text-[#F0B90B]">USDT</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#9B8F79]">
                      You have marked{' '}
                      <span className="text-[#E2E2EA] font-medium">
                        {formatFiatAmount(order.fiat_total, cur)} {cur}
                      </span>{' '}
                      as paid. Waiting for <span className="text-[#E2E2EA] font-medium">{order.seller_name}</span>{' '}
                      to verify and release your USDT.
                    </p>
                  </div>
                </div>

                {/* Stepper */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-4">
                  <div className="relative flex items-start justify-between">
                    <div className="absolute top-3.5 left-[16%] right-[16%] h-[2px] bg-[#262626]" />
                    <div className="absolute top-3.5 left-[16%] w-1/3 h-[2px] bg-[#3FE397]" />
                    <div className="absolute top-3.5 left-[50%] right-[16%] h-[2px] bg-gradient-to-r from-[#3FE397] to-[#F0B90B]" />
                    {[
                      { step: 1, label: 'Order Created', done: true, active: false },
                      { step: 2, label: 'Payment Completed', done: true, active: false },
                      { step: 3, label: 'Releasing', done: false, active: true },
                    ].map((item) => (
                      <div key={item.step} className="relative z-10 flex flex-col items-center text-center w-1/3">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center ${
                            item.done
                              ? 'bg-[#3FE397]/20 border border-[#3FE397] text-[#3FE397]'
                              : 'bg-[#F0B90B]/20 border-2 border-[#F0B90B]'
                          }`}
                        >
                          {item.done ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <span className="w-2.5 h-2.5 rounded-full bg-[#F0B90B] animate-pulse" />
                          )}
                        </div>
                        <span
                          className={`mt-2 text-[10px] leading-tight ${
                            item.active ? 'text-[#F0B90B] font-semibold' : 'text-[#D3C5AC]'
                          }`}
                        >
                          {item.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Order summary */}
                <div className="bg-[#171717] border border-[#262626] rounded-xl p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-[#E2E2EA]">Order Summary</span>
                    <span className="text-[10px] text-[#9B8F79] font-semibold">
                      {amBuyer ? 'Buy' : 'Sell'} USDT
                    </span>
                  </div>
                  <div className="h-px bg-[#262626] my-3" />

                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Merchant</span>
                      <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium min-w-0">
                        <span className="truncate">{order.seller_name}</span>
                        <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Fiat Amount</span>
                      <span className="text-sm font-bold text-[#E2E2EA] font-mono-tabular">
                        {formatFiatAmount(order.fiat_total, cur)} {cur}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Price</span>
                      <span className="text-[#E2E2EA] font-mono-tabular">
                        {formatFiatAmount(
                          Number(order.fiat_total) / Math.max(Number(order.amount_vusd), 0.0001),
                          cur,
                        )}{' '}
                        <span className="text-[10px] text-[#9B8F79]">{cur}</span>
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Payment Method</span>
                      <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
                        <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
                        {order.payment_method}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 rounded-lg bg-[#3FE397]/10 border border-[#3FE397]/20 px-3 py-2.5 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
                    <p className="text-[11px] leading-snug text-[#9B8F79]">
                      <span className="text-[#3FE397] font-semibold">
                        {formatUsd(order.amount_vusd)} USDT
                      </span>{' '}
                      is safely locked in P2P Escrow until released.
                    </p>
                  </div>
                </div>
              </div>

              {/* Sticky actions */}
              <div className="shrink-0 bg-[#0d0d0d]/95 border-t border-[#262626] px-4 pt-3 pb-4 space-y-2.5 w-full max-w-md mx-auto">
                <div className="w-full h-11 rounded-lg bg-[#00C77E] text-white text-sm font-bold flex items-center justify-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Payment Has Been Completed
                </div>
                <button
                  type="button"
                  onClick={openChatFromScreen}
                  className="w-full h-11 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-black text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageSquare className="w-4 h-4" />
                  Chat with Seller
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDisputeView(true);
                    setShowReleasingView(false);
                  }}
                  className="w-full h-10 rounded-lg bg-[#171717] border border-[#262626] hover:bg-[#262626] text-[#E2E2EA] text-xs font-semibold transition-colors"
                >
                  Appeal / Dispute
                </button>
              </div>
            </div>
          ) : (
            <>
          {/* Header */}
          <div className="px-2.5 py-2 bg-[#0d0d0d] border-b border-[#262626] text-[#E2E2EA] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back"
              className="w-11 h-11 -ml-1.5 shrink-0 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex-1 min-w-0 text-center">
              <div className="flex flex-wrap items-center justify-center gap-2">
                <h3 className="text-sm sm:text-base font-bold text-[#E2E2EA] truncate">
                  {amBuyer ? 'Buy USDT' : 'Sell USDT'}
                </h3>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded whitespace-nowrap ${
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
                  {statusLabel}
                </span>
              </div>
              <p className="text-xs text-[#9B8F79] mt-0.5 truncate">
                with <span className="font-semibold text-[#E2E2EA]">{counterpartyName}</span> ·{' '}
                <span className="font-mono-tabular">{order.id}</span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1 -mr-1">
              <button
                type="button"
                onClick={onClose}
                aria-label="Close order room"
                className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#171717] active:scale-95 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Alerts */}
          {(error || successMsg) && (
            <div className="px-2.5 pt-1.5 shrink-0 space-y-2">
              {error && (
                <div className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/12 text-[#ff3b3b] text-xs px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
                  <span>{error}</span>
                  <button type="button" onClick={() => setError(null)} className="font-semibold hover:underline">
                    Dismiss
                  </button>
                </div>
              )}
              {successMsg && (
                <div className="border border-[#3FE397]/30 bg-[#3FE397]/12 text-[#3FE397] text-xs px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2">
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
            <div
              ref={leftColRef}
              className="lg:col-span-5 flex-1 min-h-0 lg:flex-none overflow-y-auto p-3 space-y-3 border-b lg:border-b-0 lg:border-r border-[#262626]"
            >
              {amSeller && order.status === 'ESCROW_LOCKED' ? (
                <>
                  {/* Seller order details: status card */}
                  <div className="bg-[#171717] border border-[#262626] rounded-xl p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F0B90B]/15 border border-[#F0B90B]/30 text-[#F0B90B] text-[11px] font-semibold">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B] animate-pulse" />
                        {order.expires_at ? 'Awaiting Buyer Payment' : 'Awaiting Your Acceptance'}
                      </span>
                      {order.expires_at && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#262626] text-[#F0B90B]">
                          <Clock className="w-3.5 h-3.5" />
                          <span className="text-[11px] font-semibold font-mono-tabular">
                            {countdown.expired ? '00:00' : countdown.label}
                          </span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-[#9B8F79]">
                      Waiting for{' '}
                      <span className="font-semibold text-[#E2E2EA]">{order.buyer_name}</span> to complete the{' '}
                      {order.payment_method} of{' '}
                      <span className="font-semibold text-[#E2E2EA] font-mono-tabular">
                        {formatFiatAmount(order.fiat_total, cur)} {cur}
                      </span>
                      .
                    </p>
                    <div className="pt-1">
                      <div className="flex items-center justify-between relative">
                        <div className="absolute left-6 right-6 top-3 h-[2px] bg-[#262626] z-0" />
                        <div
                          className="absolute left-6 top-3 h-[2px] bg-[#3FE397] z-0"
                          style={{ width: 'calc(50% - 24px)' }}
                        />
                        <div className="relative z-10 flex flex-col items-center gap-1.5 w-1/3">
                          <div className="w-6 h-6 rounded-full bg-[#3FE397]/20 border border-[#3FE397] flex items-center justify-center text-[#3FE397]">
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </div>
                          <span className="text-[10px] font-semibold text-[#3FE397] text-center">
                            Order Accepted
                          </span>
                        </div>
                        <div className="relative z-10 flex flex-col items-center gap-1.5 w-1/3">
                          <div className="w-6 h-6 rounded-full bg-[#F0B90B]/20 border border-[#F0B90B] flex items-center justify-center">
                            <span className="w-2.5 h-2.5 rounded-full bg-[#F0B90B] animate-pulse" />
                          </div>
                          <span className="text-[10px] font-semibold text-[#F0B90B] text-center">
                            Buyer Payment
                          </span>
                        </div>
                        <div className="relative z-10 flex flex-col items-center gap-1.5 w-1/3">
                          <div className="w-6 h-6 rounded-full bg-[#1f1f1f] border border-[#333] flex items-center justify-center">
                            <span className="w-2 h-2 rounded-full bg-[#4A4D55]" />
                          </div>
                          <span className="text-[10px] text-[#9B8F79]/60 text-center">Release Crypto</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Seller order summary */}
                  <div className="bg-[#171717] border border-[#262626] rounded-xl p-3.5">
                    <div className="flex items-center justify-between pb-2.5 border-b border-[#262626]">
                      <span className="px-2.5 py-1 rounded-md bg-[#ff3b3b]/15 border border-[#ff3b3b]/30 text-[#ff3b3b] text-[11px] font-semibold">
                        Sell USDT
                      </span>
                      <span className="text-sm font-bold text-[#3FE397] font-mono-tabular">
                        {formatUsd(order.amount_vusd)} USDT
                      </span>
                    </div>
                    <div className="mt-2.5 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Order ID</span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard('order-id', order.id)}
                          className="inline-flex items-center gap-1.5 text-[#E2E2EA] hover:text-[#F0B90B] transition-colors font-mono-tabular"
                        >
                          <span>#{order.id}</span>
                          {copiedKey === 'order-id' ? (
                            <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                          )}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Created Time</span>
                        <span className="text-[#E2E2EA] font-mono-tabular">
                          {formatDateTime(order.created_at)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Fiat to Receive</span>
                        <span className="text-sm font-bold text-[#F0B90B] font-mono-tabular">
                          {formatFiatAmount(order.fiat_total, cur)} {cur}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Price</span>
                        <span className="text-[#E2E2EA] font-mono-tabular">
                          {formatFiatAmount(
                            Number(order.fiat_total) / Math.max(Number(order.amount_vusd), 0.0001),
                            cur,
                          )}{' '}
                          <span className="text-[10px] text-[#9B8F79]">{cur}</span>
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Crypto in Escrow</span>
                        <span className="font-semibold text-[#E2E2EA] font-mono-tabular">
                          {formatUsd(order.amount_vusd)} USDT
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Payment Method</span>
                        <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
                          <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
                          {order.payment_method}
                        </span>
                      </div>
                    </div>
                    {networkingFee > 0 && (
                      <div className="mt-2.5 pt-2.5 border-t border-[#262626] flex items-center justify-between gap-2 text-xs">
                        <span className="text-[#9B8F79]">Escrow fee</span>
                        <span className="font-mono-tabular text-[#E2E2EA]">
                          ${formatUsd(networkingFee)} USDT
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Counterparty (buyer) card */}
                  <div className="bg-[#171717] border border-[#262626] rounded-xl p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#262626] border border-[#333] flex items-center justify-center text-[#F0B90B] text-sm font-bold shrink-0">
                        {order.buyer_name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-sm font-semibold text-[#E2E2EA] truncate">
                            {order.buyer_name}
                          </span>
                          <ShieldCheck className="w-4 h-4 text-[#F0B90B] shrink-0" />
                        </div>
                        {order.buyer_uid && (
                          <p className="text-[11px] text-[#9B8F79] truncate">UID {order.buyer_uid}</p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={openChat}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#262626] hover:bg-[#333] border border-[#333] text-[#E2E2EA] text-[11px] font-medium active:scale-95 transition-all"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-[#F0B90B]" />
                      Chat with Buyer
                    </button>
                  </div>

                  {/* Escrow security notice */}
                  <div className="bg-[#171717] border border-[#3FE397]/20 rounded-xl p-3.5 flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-[#3FE397] shrink-0 mt-0.5" />
                    <div className="flex-1 space-y-2.5">
                      <p className="text-[11px] leading-relaxed text-[#D3C5AC]">
                        <span className="font-semibold text-[#E2E2EA] font-mono-tabular">
                          {formatUsd(order.amount_vusd)} USDT
                        </span>{' '}
                        is safely locked in escrow. Do not release crypto until you confirm receipt of{' '}
                        <span className="font-semibold text-[#E2E2EA] font-mono-tabular">
                          {formatFiatAmount(order.fiat_total, cur)} {cur}
                        </span>{' '}
                        in your {order.payment_method} account.
                      </p>
                      {countdown.expired && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={handleCancelOrder}
                          className="w-full px-4 py-2 border border-[#262626] bg-[#0d0d0d] hover:bg-[#262626] text-[#E2E2EA] font-semibold rounded-lg whitespace-nowrap text-xs"
                        >
                          {busyAction ? 'Refunding...' : 'Timer expired — cancel & refund escrow'}
                        </button>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <>
              {/* Escrow hero */}
              <div className="flex flex-col items-center text-center pt-1.5">
                <div className="relative mb-3 w-16 h-16 rounded-full bg-[#F0B90B]/18 border border-[#F0B90B]/35 flex items-center justify-center">
                  <div className="w-11 h-11 rounded-full border-2 border-[#F0B90B] flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5 text-[#F0B90B]" />
                  </div>
                </div>
                <h2 className="text-xl font-bold text-[#E2E2EA] tracking-tight">
                  {formatUsd(order.amount_vusd)} USDT in Escrow
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-[#B8AB93] max-w-[340px]">
                  {order.status === 'ESCROW_LOCKED'
                    ? amBuyer
                      ? `Send ${formatFiatAmount(order.fiat_total, cur)} ${cur} via ${order.payment_method} to ${order.seller_name} to unlock your USDT.`
                      : `${order.buyer_name} is paying ${formatFiatAmount(order.fiat_total, cur)} ${cur} via ${order.payment_method}. Escrow releases once payment is confirmed.`
                    : order.status === 'PAID'
                    ? amBuyer
                      ? `Payment sent. ${order.seller_name} is verifying and will release your USDT shortly.`
                      : `${order.buyer_name} has completed the payment. Verify the receipt in your ${order.payment_method} account, then release.`
                    : order.status === 'DISPUTED'
                    ? 'Escrow is frozen while our support team reviews this order.'
                    : 'This order has been settled. Thank you for trading on Nepefy.'}
                </p>
                {order.status === 'ESCROW_LOCKED' && !amBuyer && (
                  <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#F0B90B]/12 border border-[#F0B90B]/40">
                    <Clock className="w-4 h-4 text-[#F0B90B]" />
                    <span className="text-xs text-[#D9B45B]">
                      Waiting for buyer ·{' '}
                      <span className="font-bold font-mono-tabular text-[#F0B90B]">
                        {formatElapsed(order.created_at, nowMs)}
                      </span>
                    </span>
                  </div>
                )}
                {order.status === 'PAID' && (
                  <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#3FE397]/12 border border-[#3FE397]/35">
                    <CheckCircle2 className="w-4 h-4 text-[#3FE397]" />
                    <span className="text-xs font-semibold text-[#3FE397]">
                      {amBuyer ? 'Payment sent — awaiting release' : 'Payment received — verify & release'}
                    </span>
                  </div>
                )}
                {order.status === 'DISPUTED' && (
                  <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#ff3b3b]/12 border border-[#ff3b3b]/35">
                    <BellRing className="w-4 h-4 text-[#ff3b3b]" />
                    <span className="text-xs font-semibold text-[#ff3b3b]">Under dispute review</span>
                  </div>
                )}
              </div>

              {/* Stepper card */}
              <div className="bg-[#171717] border border-[#262626] rounded-xl p-4">
                <div className="relative flex items-start justify-between">
                  <div className="absolute top-3.5 left-[16%] right-[16%] h-[2px] bg-[#262626]">
                    <div
                      className={`h-full bg-[#F0B90B]/70 transition-all ${
                        stepIndex >= 3 ? 'w-full' : stepIndex >= 2 ? 'w-1/2' : 'w-0'
                      }`}
                    />
                  </div>
                  {[
                    { step: 1, label: 'Order Created' },
                    {
                      step: 2,
                      label:
                        order.status === 'PAID' || stepIndex >= 3 ? 'Payment Completed' : 'Payment Pending',
                    },
                    { step: 3, label: 'Crypto Released' },
                  ].map((item) => {
                    const done =
                      stepIndex > item.step ||
                      (item.step === 2 && stepIndex >= 2) ||
                      (item.step === 3 && stepIndex >= 3);
                    const active =
                      !done && (stepIndex === item.step || (order.status === 'PAID' && item.step === 3));
                    return (
                      <div key={item.step} className="relative z-10 flex flex-col items-center text-center w-1/3">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center mb-2 text-[11px] font-bold ${
                            done
                              ? 'bg-[#F0B90B] text-black'
                              : active
                              ? 'bg-[#171717] border border-[#F0B90B] text-[#F0B90B]'
                              : 'bg-[#1f1f1f] border border-[#333] text-[#9B8F79]'
                          }`}
                        >
                          {done ? <Check className="w-4 h-4" /> : item.step}
                        </div>
                        <span
                          className={`text-[10px] leading-tight ${
                            done ? 'text-[#F0B90B] font-semibold' : active ? 'text-[#E2E2EA] font-semibold' : 'text-[#9B8F79]'
                          }`}
                        >
                          {item.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Order summary */}
              <div className="bg-[#171717] border border-[#262626] rounded-xl p-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#262626]">
                  <h4 className="text-sm font-semibold text-[#E2E2EA]">Order Summary</h4>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                      amBuyer ? 'bg-[#3FE397]/15 text-[#3FE397]' : 'bg-[#ff3b3b]/15 text-[#ff3b3b]'
                    }`}
                  >
                    {amBuyer ? 'Buy USDT' : 'Sell USDT'}
                  </span>
                </div>

                <div className="mt-3 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Order ID</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('order-id', order.id)}
                      className="inline-flex items-center gap-1.5 text-[#E2E2EA] hover:text-[#F0B90B] transition-colors font-mono-tabular"
                    >
                      <span>#{order.id}</span>
                      {copiedKey === 'order-id' ? (
                        <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                      )}
                    </button>
                  </div>


                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Fiat Amount</span>
                    <span className="text-sm font-bold text-[#F0B90B] font-mono-tabular">
                      {formatFiatAmount(order.fiat_total, cur)} {cur}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Price</span>
                    <span className="text-[#E2E2EA] font-mono-tabular">
                      {formatFiatAmount(
                        Number(order.fiat_total) / Math.max(Number(order.amount_vusd), 0.0001),
                        cur,
                      )}{' '}
                      <span className="text-[10px] text-[#9B8F79]">{cur}</span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Crypto Amount</span>
                    <span className="text-sm font-bold text-[#3FE397] font-mono-tabular">
                      {formatUsd(order.amount_vusd)} USDT
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Payment Method</span>
                    <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
                      <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
                      {order.payment_method}
                    </span>
                  </div>
                </div>

                {!amBuyer && networkingFee > 0 && (
                  <div className="mt-3 pt-3 border-t border-[#262626] flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#9B8F79]">Escrow fee</span>
                    <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(networkingFee)} USDT</span>
                  </div>
                )}

                {/* Payment details inside the summary (buyer pays into the seller's account) */}
                {amBuyer && (
                  <div className="mt-3 pt-3 border-t border-[#262626]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#E2E2EA]">
                        <span className="w-1 h-3.5 rounded-full bg-[#F0B90B]" />
                        {order.payment_method} details
                      </span>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F0B90B]/12 border border-[#F0B90B]/40 whitespace-nowrap">
                        <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
                        {!order.expires_at ? (
                          <span className="text-[11px] font-semibold text-[#F0B90B]">Starts after acceptance</span>
                        ) : countdown.expired ? (
                          <span className="text-[11px] font-semibold text-[#F0B90B]">Window expired</span>
                        ) : (
                          <span className="text-[11px] text-[#D9B45B]">
                            Pay within{' '}
                            <span className="font-bold font-mono-tabular text-[#F0B90B]">{countdown.label}</span>
                          </span>
                        )}
                      </span>
                    </div>

                    {sellerSnapshot ? (
                      <div className="mt-2.5 space-y-2.5">
                        {paymentRows.map((row) => (
                          <div key={row.key} className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11px] text-[#9B8F79]">{row.label}</p>
                              <p
                                className={`truncate ${
                                  row.mono ? 'font-mono-tabular font-semibold' : 'font-medium'
                                } text-[#E2E2EA]`}
                              >
                                {row.value}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => copyToClipboard(row.key, row.value)}
                              aria-label={`Copy ${row.label}`}
                              className="-mr-1.5 inline-flex h-11 w-11 shrink-0 items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#262626] rounded-lg transition-colors"
                            >
                              {copiedKey === row.key ? (
                                <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-[11px] leading-relaxed text-[#D3C5AC]">
                        {order.seller_name} has not saved a {order.payment_method} account yet. Ask for the
                        number in chat before sending money.
                      </p>
                    )}

                    {order.offer_terms && (
                      <p className="mt-2.5 text-[11px] leading-relaxed text-[#9B8F79] whitespace-pre-wrap break-words">
                        <span className="font-semibold text-[#D3C5AC]">Terms:</span> {order.offer_terms}
                      </p>
                    )}
                  </div>
                )}
              </div>

                </>
              )}

              {/* Payment safety note */}
              {amBuyer && (
                <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl border border-[#F0B90B]/25 bg-[#F0B90B]/10">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0 mt-0.5" />
                  <span className="text-[11px] leading-snug text-[#D3C5AC]">
                    Send exactly{' '}
                    <span className="font-bold text-[#3FE397]">
                      {formatFiatAmount(order.fiat_total, cur)} {cur}
                    </span>{' '}
                    from your own account. Never write USDT or crypto in the transfer note.
                  </span>
                </div>
              )}

              {/* Seller Accepted banner (buyer-facing, persistent until paid) */}
              {showSellerAcceptedBanner && (
                <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl border border-[#3FE397]/35 bg-[#3FE397]/10">
                  <CheckCircle2 className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
                  <span className="text-[11px] leading-snug text-[#D3C5AC]">
                    <span className="font-bold text-[#3FE397]">Order Accepted</span> — {order.seller_name} accepted
                    your order. Send{' '}
                    <span className="font-bold text-[#E2E2EA]">
                      {formatFiatAmount(order.fiat_total, cur)} {cur}
                    </span>{' '}
                    via {order.payment_method} and tap Payment Sent below.
                  </span>
                </div>
              )}

              {/* ROLE-SPECIFIC ESCROW CONTROLS */}
              {amBuyer && order.status === 'ESCROW_LOCKED' && (
                <div className="rounded-xl border border-[#262626] bg-[#171717] p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-stretch gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setShowPayView(true)}
                      className="flex-[2.2] h-11 bg-[#00C77E] hover:bg-[#00A96B] disabled:opacity-60 text-white font-semibold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Payment Sent</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={handleCancelOrder}
                      className="flex-1 h-11 bg-[#0d0d0d] border border-[#262626] hover:bg-[#262626] disabled:opacity-60 text-[#9B8F79] hover:text-[#E2E2EA] text-[11px] font-medium rounded-lg transition-colors"
                    >
                      {busyAction ? 'Cancelling...' : 'Cancel Order'}
                    </button>
                  </div>
                </div>
              )}

              {amBuyer && order.status === 'PAID' && (
                <div className="rounded-xl border border-[#262626] bg-[#171717] px-3.5 py-2.5 text-xs space-y-2">
                  <p className="flex items-start gap-2 text-[#D3C5AC]">
                    <BellRing className="w-3.5 h-3.5 text-[#F0B90B] shrink-0 mt-0.5" />
                    <span>
                      <span className="font-semibold text-[#E2E2EA]">Release requested.</span>{' '}
                      {formatUsd(order.amount_vusd)} USDT credits to your balance once {order.seller_name} confirms receipt.
                    </span>
                  </p>
                  {!showDisputeBox && (
                    <button
                      type="button"
                      onClick={() => setShowDisputeView(true)}
                      className="text-[#ff3b3b] font-semibold hover:underline"
                    >
                      Seller not releasing? Open dispute
                    </button>
                  )}
                </div>
              )}

              {amSeller && order.status === 'ESCROW_LOCKED' && (
                <div className="space-y-2.5">
                  {!sellerHasAccepted ? (
                    <button
                      type="button"
                      disabled={acceptingOrder}
                      onClick={handleAcceptOrder}
                      className="w-full h-12 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] font-bold flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{acceptingOrder ? 'Accepting...' : 'Accept Order'}</span>
                    </button>
                  ) : (
                    <p className="flex items-start gap-2 text-[11px] leading-snug text-[#3FE397]">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        <span className="font-semibold">Order accepted.</span> Waiting for {order.buyer_name} to send
                        payment.
                      </span>
                    </p>
                  )}
                  <button
                    type="button"
                    disabled
                    className="w-full h-12 rounded-lg bg-[#262626] text-[#9B8F79]/60 font-semibold flex items-center justify-center gap-2 cursor-not-allowed"
                  >
                    <Lock className="w-4 h-4" />
                    Confirm &amp; Release Crypto
                  </button>
                  {!sellerHasAccepted && (
                    <button
                      type="button"
                      disabled={decliningOrder}
                      onClick={handleDeclineOrder}
                      className="w-full py-1 text-center text-[11px] font-medium text-[#ff3b3b] hover:text-[#ff6b6b] transition-colors disabled:opacity-60"
                    >
                      {decliningOrder ? 'Declining...' : 'Decline Order'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowDisputeView(true)}
                    className="w-full py-1 text-center text-[11px] font-medium text-[#9B8F79] hover:text-[#F0B90B] transition-colors"
                  >
                    Appeal / Report Issue
                  </button>
                </div>
              )}

              {amSeller && order.status === 'PAID' && (
                <div className="border border-[#3FE397]/30 bg-[#3FE397]/10 rounded-xl p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start gap-2.5">
                    <BellRing className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#E2E2EA]">Payment has been completed</div>
                      <p className="text-[#D3C5AC] mt-1 leading-relaxed">
                        {order.buyer_name} sent Ref:{' '}
                        <span className="font-mono-tabular font-bold text-[#F0B90B]">{order.payment_reference}</span>. Verify{' '}
                        <span className="font-bold text-[#E2E2EA]">{formatFiatAmount(order.fiat_total, cur)} {cur}</span> in your {order.payment_method} before releasing.
                      </p>
                    </div>
                  </div>

                  {/* Buyer payment proof: TrxID + receipt (seller verification) */}
                  <div className="rounded-lg bg-[#171717] border border-[#3FE397]/30 p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9B8F79]">Buyer TrxID / Reference</span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard('payment-reference', order.payment_reference)}
                        className="inline-flex items-center gap-1.5 text-[#E2E2EA] hover:text-[#F0B90B] transition-colors"
                      >
                        <span className="text-xs font-mono-tabular font-bold text-[#F0B90B]">
                          {order.payment_reference || '—'}
                        </span>
                        {copiedKey === 'payment-reference' ? (
                          <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                        )}
                      </button>
                    </div>
                    {buyerReceipt ? (
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => setPreviewImg(buyerReceipt)}
                          aria-label="View buyer receipt full screen"
                          className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-[#262626] bg-black"
                        >
                          <img
                            src={buyerReceipt}
                            alt="Buyer payment receipt"
                            className="h-full w-full object-cover"
                          />
                          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-gradient-to-t from-black/90 to-transparent pb-1 pt-3 text-[10px] font-semibold text-white">
                            <Maximize2 className="h-3 w-3" />
                            View
                          </span>
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-[#E2E2EA]">Payment screenshot</p>
                          <p className="mt-0.5 text-[10px] leading-relaxed text-[#9B8F79]">
                            Tap the thumbnail to open it full screen and verify the transfer details.
                          </p>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] leading-relaxed text-[#9B8F79]">
                        No receipt uploaded by buyer. Match the TrxID above in your {order.payment_method}{' '}
                        account before releasing.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setShowReleaseSecurity(true)}
                      className="w-full h-10 px-4 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-50 text-[#111319] font-bold rounded-lg transition-colors whitespace-nowrap"
                    >
                      Confirm &amp; Release {formatUsd(order.amount_vusd)} USDT
                    </button>
                    {!showDisputeBox && (
                      <button
                        type="button"
                        onClick={() => setShowDisputeView(true)}
                        className="w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#ff3b3b] hover:bg-[#e22f2f] active:scale-[0.99] text-white text-xs font-bold transition-colors"
                      >
                        Not Received (Dispute)
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Dispute Form */}
              {showDisputeBox && (order.status === 'ESCROW_LOCKED' || order.status === 'PAID') && (
                <form onSubmit={handleOpenDispute} className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 rounded-xl p-3.5 space-y-2.5 text-xs">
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
                <div className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/12 rounded-xl p-3.5 space-y-1.5 text-xs">
                  <div className="font-semibold text-[#ff3b3b]">Order Under Dispute Review</div>
                  <p className="text-[#D3C5AC]">
                    Reason: {order.dispute_reason || 'Payment verification dispute'}. Escrowed {formatUsd(order.amount_vusd)} USDT is frozen while Master Admin inspects this order&apos;s chat &amp; receipts.
                  </p>
                </div>
              )}

              {(order.status === 'COMPLETED' || order.status === 'RESOLVED_BUYER') && (
                <div className="border border-[#3FE397]/30 bg-[#3FE397]/12 rounded-xl p-3.5 flex items-start gap-2.5 text-xs">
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
                <div className="border border-[#262626] bg-[#171717] rounded-xl p-3.5 text-xs text-[#D3C5AC]">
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

            {/* Mobile chat entry (opens the full-screen chat sheet) */}
            <div className="lg:hidden shrink-0 border-t border-[#262626] bg-[#0d0d0d] px-2.5 py-2">
              <button
                type="button"
                onClick={openChat}
                className="w-full h-11 rounded-lg bg-[#171717] border border-[#262626] hover:bg-[#262626] text-[#E2E2EA] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MessageSquare className="w-4 h-4 text-[#F0B90B]" />
                <span>Chat with {counterpartyName}</span>
                {messages.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[#F0B90B] text-[10px] font-bold text-black font-mono-tabular leading-none">
                    {messages.length}
                  </span>
                )}
              </button>
            </div>

            {/* RIGHT COLUMN: LIVE USER-TO-USER CHAT BOX (desktop split view) */}
            <div className="hidden lg:flex lg:col-span-7 flex-col flex-1 min-h-0 bg-[#0a0a0a]">
              {chatBody}
            </div>
          </div>
            </>
          )}
        </div>
      </div>

      {/* Full-screen chat (mobile) — Back returns to the screen underneath */}
      {showChatView && (
        <div className="fixed inset-0 z-[65] bg-[#0a0a0a] flex flex-col lg:hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
          <div className="flex-1 min-h-0 flex flex-col">{chatBody}</div>
        </div>
      )}

      {/* Success popup removed — replaced by the full Order Completed screen */}

      {/* Receipt Lightbox */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-[120] bg-black/95 flex flex-col p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        >
          <div className="flex items-center justify-between gap-2 px-1 pb-2 shrink-0">
            <span className="text-xs font-semibold text-[#E2E2EA]">Payment screenshot</span>
            <button
              type="button"
              onClick={() => setPreviewImg(null)}
              aria-label="Close full screen receipt"
              className="inline-flex h-11 w-11 -mr-1 items-center justify-center rounded-lg bg-[#171717] border border-[#262626] text-[#E2E2EA] hover:bg-[#262626] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex-1 min-h-0 flex items-center justify-center overflow-auto"
          >
            <img
              src={previewImg}
              alt="Receipt full view"
              className="max-h-full max-w-full object-contain rounded-lg"
            />
          </div>
          <p className="shrink-0 pt-2 text-center text-[10px] text-[#9B8F79]">
            Tap anywhere outside the image to close
          </p>
        </div>
      )}

      {/* Buyer-facing "Order Accepted" popup — shown the moment the seller accepts */}
      {showBuyerAcceptedModal && amBuyer && order.status === 'ESCROW_LOCKED' && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShowBuyerAcceptedModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Order accepted"
            onClick={(e) => e.stopPropagation()}
            className="nepefy-animate-modal-enter relative w-full max-w-sm bg-[#171717] border border-[#262626] rounded-xl p-5 shadow-2xl max-h-[92dvh] overflow-y-auto"
          >
            <button
              type="button"
              aria-label="Close"
              onClick={() => setShowBuyerAcceptedModal(false)}
              className="absolute top-1.5 right-1.5 inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#262626] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex flex-col items-center text-center mb-4">
              <div className="w-14 h-14 rounded-full bg-[#3FE397]/15 border border-[#3FE397]/35 flex items-center justify-center mb-3.5">
                <CheckCircle2 className="w-7 h-7 text-[#3FE397]" />
              </div>
              <h2 className="text-base font-bold text-[#E2E2EA] mb-1.5">Order Accepted</h2>
              <p className="text-xs leading-relaxed text-[#9B8F79]">
                Seller <span className="text-[#E2E2EA] font-medium">{order.seller_name}</span> accepted your order.
                Send{' '}
                <span className="text-[#E2E2EA] font-medium font-mono-tabular">
                  {formatFiatAmount(order.fiat_total, cur)} {cur}
                </span>{' '}
                via <span className="text-[#E2E2EA] font-medium">{order.payment_method}</span> and tap Payment Sent.
              </p>
            </div>

            <div className="bg-[#0d0d0d] border border-[#262626] rounded-lg p-3.5 space-y-2.5 text-xs mb-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9B8F79]">Crypto Amount</span>
                <span className="text-sm font-bold text-[#3FE397] font-mono-tabular">
                  {formatUsd(order.amount_vusd)} USDT
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9B8F79]">You Send</span>
                <span className="text-sm font-bold text-[#F0B90B] font-mono-tabular">
                  {formatFiatAmount(order.fiat_total, cur)} {cur}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9B8F79]">Payment Method</span>
                <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
                  <span className="w-1.5 h-3.5 rounded-full bg-[#F0B90B]" />
                  {order.payment_method}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9B8F79]">Time Left</span>
                <span className="inline-flex items-center gap-1.5 text-[#E2E2EA] font-medium">
                  <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
                  <span className="font-semibold font-mono-tabular">
                    {order.expires_at ? formatCountdown(order.expires_at, nowMs).label : '--:--'}
                  </span>
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setShowBuyerAcceptedModal(false);
                  setShowChatView(false);
                  setShowCreatedView(false);
                  setShowReleasingView(false);
                  setShowPayView(true);
                }}
                className="w-full h-12 rounded-lg bg-[#00C77E] hover:bg-[#00A96B] text-white text-sm font-bold transition-all active:scale-[0.98]"
              >
                Proceed to Pay
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowBuyerAcceptedModal(false);
                  openChat();
                }}
                className="w-full h-12 rounded-lg bg-[#262626] hover:bg-[#333] border border-[#262626] text-[#E2E2EA] text-sm font-semibold transition-all active:scale-[0.98] flex items-center justify-center gap-2"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Chat with Seller</span>
              </button>
              <button
                type="button"
                onClick={() => setShowBuyerAcceptedModal(false)}
                className="w-full py-2 font-medium text-sm text-[#D3C5AC] hover:text-[#E2E2EA] transition-colors"
              >
                Later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Celebration fireworks on a successful P2P completion */}
      <FireworksOverlay active={celebrate && showCompletedView} />

      {/* Confirm & Release Crypto sheet with verification + 2FA */}
      <P2PReleaseConfirmModal
        open={showReleaseSecurity}
        order={order}
        cur={cur}
        authenticatorEnabled={Boolean(user.two_fa_enabled)}
        buyerReceipt={buyerReceipt}
        onClose={() => setShowReleaseSecurity(false)}
        onConfirm={handleAuthorizeRelease}
      />
    </>
  );
};
