import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  BellRing,
  BookOpen,
  Check,
  ChevronDown,
  CircleEllipsis,
  FileText,
  HelpCircle,
  MessageSquare,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  ThumbsUp,
  Timer,
  UserCheck,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import {
  SUPPORTED_FIAT_CURRENCIES,
  formatFiatAmount,
  formatFiatRate,
  getCurrencyCountries,
  getCurrencyMeta,
} from '../lib/currencies';
import type { P2POffer, P2POrder, UserPaymentMethod, UserProfile } from '../types';
import { GatewayLogo } from './CryptoIcon';
import { P2PAppealsSupportPage, P2PEscrowRulesPage, P2PUserGuidePage } from './P2PHelpPages';
import { P2POrderRoomModal, type P2PLiveSignal } from './P2POrderRoomModal';
import { SelectDropdown, useClickOutside } from './SelectDropdown';

interface P2PSendViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
  liveSignal?: P2PLiveSignal | null;
  focusOrderId?: string | null;
  onClearFocusOrder?: () => void;
  onOpenSupportChat?: () => void;
}

const PAYMENT_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All payments' },
  { value: 'Binance Pay', label: 'Binance Pay' },
  { value: 'Bybit Pay', label: 'Bybit Pay' },
  { value: 'Nagad', label: 'Nagad' },
  { value: 'bKash', label: 'bKash' },
  { value: 'Rocket', label: 'Rocket' },
  { value: 'Bank Wire', label: 'Bank Wire' },
];

const CURRENCY_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Currencies', searchText: 'all global' },
  ...SUPPORTED_FIAT_CURRENCIES.map((c) => ({
    value: c.code,
    label: `${c.code} · ${c.name}`,
    searchText: `${c.code} ${c.name} ${c.region} ${getCurrencyCountries(c.code).join(' ')}`,
  })),
];

const CURRENCY_POST_OPTIONS = SUPPORTED_FIAT_CURRENCIES.map((c) => ({
  value: c.code,
  label: c.symbol.trim() ? `${c.code} (${c.symbol.trim()}) · ${c.region}` : `${c.code} · ${c.region}`,
  searchText: `${c.code} ${c.name} ${c.region} ${getCurrencyCountries(c.code).join(' ')}`,
}));

const SORT_OPTIONS = [
  { value: 'PRICE_ASC', label: 'Price: Lowest to Highest' },
  { value: 'PRICE_DESC', label: 'Price: Highest to Lowest' },
  { value: 'AVAILABLE_DESC', label: 'Available: High to Low' },
] as const;

type SortMode = (typeof SORT_OPTIONS)[number]['value'];

const AVAILABLE_PAYMENT_METHODS = [
  'bKash',
  'Nagad',
  'Rocket',
  'Binance Pay',
  'Bybit Pay',
  'Bank Wire',
] as const;

const PAYMENT_ACCENT_COLOR: Record<string, string> = {
  bKash: '#E2136E',
  Nagad: '#F97316',
  Rocket: '#16A34A',
  'Binance Pay': '#F7A600',
  'Bybit Pay': '#F7A600',
  'Bank Wire': '#3B82F6',
};

const WINDOW_OPTIONS = [
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '60 min' },
];

function parseOfferMethods(rawMethod?: string | null): string[] {
  const parts = String(rawMethod || 'Binance Pay')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : ['Binance Pay'];
}

function formatLimitNumber(amount: number, code?: string | null): string {
  const cur = String(code || 'USD').toUpperCase();
  const isWholeFiat = cur === 'BDT' || getCurrencyMeta(cur).decimals === 0;
  return Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: isWholeFiat ? 0 : 2,
    maximumFractionDigits: isWholeFiat ? 0 : 2,
  });
}

export const P2PSendView: React.FC<P2PSendViewProps> = ({
  user,
  onRefresh,
  liveSignal = null,
  focusOrderId = null,
  onClearFocusOrder,
  onOpenSupportChat,
}) => {
  const [offers, setOffers] = useState<P2POffer[]>([]);
  const [orders, setOrders] = useState<P2POrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Market navigation & filters (Binance-style: Buy tab shows SELL offers, Sell tab shows BUY offers)
  const [activeSection, setActiveSection] = useState<
    'MARKET' | 'ORDERS' | 'USER_CENTER' | 'HELP_USER_GUIDE' | 'HELP_ESCROW_RULES' | 'HELP_APPEALS_SUPPORT'
  >('MARKET');
  const [helpMenuOpen, setHelpMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const helpMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(helpMenuRef, helpMenuOpen, () => setHelpMenuOpen(false));
  useClickOutside(moreMenuRef, moreMenuOpen, () => setMoreMenuOpen(false));

  const [savedPaymentMethods, setSavedPaymentMethods] = useState<UserPaymentMethod[]>([]);
  const [tradeIntent, setTradeIntent] = useState<'BUY' | 'SELL'>('BUY');
  const [filterAmount, setFilterAmount] = useState('');
  const [filterCurrency, setFilterCurrency] = useState('ALL');
  const [filterPayment, setFilterPayment] = useState('ALL');
  const [sortBy, setSortBy] = useState<SortMode>('PRICE_ASC');

  // Post Offer panel
  const [showPostOffer, setShowPostOffer] = useState(false);
  const [offerSide, setOfferSide] = useState<'BUY' | 'SELL'>('SELL');
  const [offerCurrency, setOfferCurrency] = useState('BDT');
  const [offerTotal, setOfferTotal] = useState('500');
  const [offerMin, setOfferMin] = useState('50');
  const [offerMax, setOfferMax] = useState('500');
  const [offerRate, setOfferRate] = useState('122.50');
  const [offerMethods, setOfferMethods] = useState<string[]>(['bKash']);
  const [offerMethodsOpen, setOfferMethodsOpen] = useState(false);
  const offerMethodsRef = useRef<HTMLDivElement>(null);
  useClickOutside(offerMethodsRef, offerMethodsOpen, () => setOfferMethodsOpen(false));
  const [offerWindowMin, setOfferWindowMin] = useState<number>(15);
  const [offerTerms, setOfferTerms] = useState('Instant release upon confirmation.');
  const [postingOffer, setPostingOffer] = useState(false);

  // Selected offer for Trade Drawer/Modal
  const [selectedOffer, setSelectedOffer] = useState<P2POffer | null>(null);
  const [selectedTradeMethod, setSelectedTradeMethod] = useState<string>('bKash');
  const [tradeAmount, setTradeAmount] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [closingOfferId, setClosingOfferId] = useState<string | null>(null);

  // Active Order Room & Live Chat modal
  const [activeOrderRoom, setActiveOrderRoom] = useState<P2POrder | null>(null);
  const [p2pFeeUsd, setP2pFeeUsd] = useState<number>(0.1);

  const loadP2P = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    try {
      const [offRes, ordRes] = await Promise.all([
        apiFetch<{ offers?: P2POffer[] }>('/api/p2p/offers'),
        apiFetch<{ orders?: P2POrder[] }>('/api/p2p/orders'),
      ]);
      const nextOffers = Array.isArray(offRes?.offers) ? offRes.offers : [];
      const nextOrders = Array.isArray(ordRes?.orders) ? ordRes.orders : [];
      setOffers(nextOffers);
      setOrders(nextOrders);
      return nextOrders;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadP2P().catch((err: any) => {
      setNotice({ type: 'err', text: err?.message || 'Unable to load P2P marketplace data.' });
      setLoading(false);
    });
    apiFetch<{ paymentMethods?: UserPaymentMethod[] }>('/api/profile/payment-methods')
      .then((res) => {
        if (Array.isArray(res?.paymentMethods)) {
          setSavedPaymentMethods(res.paymentMethods);
        }
      })
      .catch(() => {});
    apiFetch<{ settings?: { p2pFeeUsd?: number } }>('/api/public/settings')
      .then((res) => {
        if (typeof res?.settings?.p2pFeeUsd === 'number') {
          setP2pFeeUsd(res.settings.p2pFeeUsd);
        }
      })
      .catch(() => {});
  }, []);

  // Open specific order room when navigated from top-level live notification
  useEffect(() => {
    if (!focusOrderId) return;
    setActiveSection('ORDERS');
    const existing = orders.find((o) => o.id === focusOrderId);
    if (existing) {
      setActiveOrderRoom(existing);
      onClearFocusOrder?.();
    } else {
      loadP2P()
        .then((fresh) => {
          const found = fresh?.find((o) => o.id === focusOrderId);
          if (found) setActiveOrderRoom(found);
          onClearFocusOrder?.();
        })
        .catch(() => {});
    }
  }, [focusOrderId, orders]);

  // Real-time WebSocket updates for orders list & active order room
  useEffect(() => {
    if (!liveSignal) return;
    if (
      liveSignal.type === 'P2P_ORDER_CREATED' ||
      liveSignal.type === 'P2P_RELEASE_REQUEST' ||
      liveSignal.type === 'P2P_ORDER_UPDATED'
    ) {
      const incoming = liveSignal.order;
      if (incoming) {
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === incoming.id);
          return exists ? prev.map((o) => (o.id === incoming.id ? incoming : o)) : [incoming, ...prev];
        });
        setActiveOrderRoom((prev) => (prev && prev.id === incoming.id ? incoming : prev));
      }
      loadP2P().catch(() => {});
    } else if (liveSignal.type === 'P2P_CHAT_MESSAGE' && liveSignal.orderId && liveSignal.message) {
      setOrders((prev) =>
        prev.map((o) =>
          o.id === liveSignal.orderId
            ? {
                ...o,
                last_message: liveSignal.message!.body,
                last_message_at: liveSignal.message!.created_at,
                message_count: Number(o.message_count || 0) + 1,
              }
            : o
        )
      );
    }
  }, [liveSignal]);

  const activeOrdersCount = useMemo(
    () => (orders ?? []).filter((o) => o.status === 'ESCROW_LOCKED' || o.status === 'PAID' || o.status === 'DISPUTED').length,
    [orders]
  );

  // Buy tab = makers SELLING USDT; Sell tab = makers BUYING USDT
  const targetMakerSide = tradeIntent === 'BUY' ? 'SELL' : 'BUY';

  const filteredOffers = useMemo(() => {
    const amtNum = filterAmount.trim() ? Number(filterAmount) : null;
    const list = (offers ?? []).filter((offer) => {
      if (offer.side !== targetMakerSide) return false;
      const offerCur = String(offer.fiat_currency || 'USD').toUpperCase();
      if (filterCurrency !== 'ALL' && offerCur !== filterCurrency) return false;
      const methods = parseOfferMethods(offer.payment_method);
      if (filterPayment !== 'ALL' && !methods.includes(filterPayment)) return false;
      if (amtNum !== null && Number.isFinite(amtNum) && amtNum > 0) {
        const effectiveMax = Math.min(offer.max_limit, offer.available_amount);
        if (filterCurrency === 'ALL') {
          if (amtNum < offer.min_limit || amtNum > effectiveMax) return false;
        } else {
          const minFiat = offer.min_limit * offer.rate_usd;
          const maxFiat = effectiveMax * offer.rate_usd;
          if (amtNum < minFiat || amtNum > maxFiat) return false;
        }
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'PRICE_ASC') {
      sorted.sort((a, b) => a.rate_usd - b.rate_usd || Date.parse(b.created_at) - Date.parse(a.created_at));
    } else if (sortBy === 'PRICE_DESC') {
      sorted.sort((a, b) => b.rate_usd - a.rate_usd || Date.parse(b.created_at) - Date.parse(a.created_at));
    } else {
      sorted.sort((a, b) => b.available_amount - a.available_amount);
    }
    return sorted;
  }, [offers, targetMakerSide, filterCurrency, filterPayment, filterAmount, sortBy]);

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setPostingOffer(true);
    try {
      await apiFetch('/api/p2p/offers', {
        method: 'POST',
        body: JSON.stringify({
          side: offerSide,
          total_amount: Number(offerTotal),
          min_limit: Number(offerMin),
          max_limit: Number(offerMax),
          rate_usd: Number(offerRate),
          fiat_currency: offerCurrency,
          payment_method: offerMethods.length > 0 ? offerMethods.join(', ') : 'bKash',
          payment_window_min: offerWindowMin,
          terms: offerTerms,
        }),
      });
      setShowPostOffer(false);
      // Switch view to the tab where the newly created offer appears
      setTradeIntent(offerSide === 'SELL' ? 'BUY' : 'SELL');
      setFilterCurrency(offerCurrency);
      setActiveSection('MARKET');
      setNotice({ type: 'ok', text: `Published P2P ${offerSide} (${offerCurrency}) offer.` });
      await loadP2P();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setPostingOffer(false);
    }
  };

  const openTradeModal = (offer: P2POffer) => {
    setNotice(null);
    setSelectedOffer(offer);
    const methods = parseOfferMethods(offer.payment_method);
    setSelectedTradeMethod(methods[0] || 'bKash');
    const effectiveMax = Math.min(offer.max_limit, offer.available_amount);
    let defaultAmt = Math.min(offer.min_limit, offer.available_amount);
    if (filterAmount.trim() && Number(filterAmount) > 0) {
      const convertedUsdt =
        filterCurrency === 'ALL'
          ? Number(filterAmount)
          : Number(filterAmount) / Math.max(offer.rate_usd, 0.0001);
      if (convertedUsdt >= offer.min_limit) {
        defaultAmt = Math.min(convertedUsdt, effectiveMax);
      }
    }
    setTradeAmount(String(Number(defaultAmt.toFixed(2))));
  };

  const handleConfirmTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOffer) return;
    setNotice(null);
    const amt = Number(tradeAmount);
    setPlacingOrder(true);
    try {
      const res = await apiFetch<{ order: P2POrder }>('/api/p2p/orders', {
        method: 'POST',
        body: JSON.stringify({
          offer_id: selectedOffer.id,
          amount_vusd: amt,
          payment_method: selectedTradeMethod,
        }),
      });
      setSelectedOffer(null);
      setTradeAmount('');
      setActiveSection('ORDERS');
      if (res?.order) {
        setActiveOrderRoom(res.order);
      }
      setNotice({
        type: 'ok',
        text: `Escrow order ${res?.order?.id || ''} opened for $${formatUsd(amt)} USDT. Seller notified automatically.`,
      });
      await Promise.all([loadP2P(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleCloseOffer = async (offerId: string) => {
    setNotice(null);
    setClosingOfferId(offerId);
    try {
      await apiFetch(`/api/p2p/offers/${offerId}`, { method: 'DELETE' });
      setNotice({ type: 'ok', text: 'Your P2P offer has been closed and removed from active listings.' });
      await loadP2P();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Unable to close offer.' });
    } finally {
      setClosingOfferId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact P2P Command Toolbar */}
      <header className="rounded-xl bg-[#12161C] border border-[#2B3139] px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-tight text-[#EAECEF]">P2P Escrow Marketplace</h1>
          <p className="text-xs text-[#848E9C] mt-0.5">
            Buy and sell USDT directly with verified counterparties using escrow-backed payment methods.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span className="text-xs text-[#848E9C] font-mono-tabular">
            Main Balance: <strong className="text-[#EAECEF] font-semibold">${formatUsd(user.main_balance)}</strong>
            <span className="mx-2 text-[#2B3139]" aria-hidden="true">|</span>
            UID: <span className="text-[#B7BDC6]">{user.uid || user.id}</span>
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSection('HELP_USER_GUIDE')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#EAECEF] hover:text-white bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] rounded-lg transition-colors whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#F7A600]" />
              <span>User Guide</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPostOffer((v) => !v);
                setNotice(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showPostOffer ? 'Hide Post Offer' : 'Post P2P Offer'}</span>
            </button>
          </div>
        </div>
      </header>

      {notice && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#0ECB81]/30 bg-[#0ECB81]/12 text-[#0ECB81]'
              : 'border-[#F6465D]/30 bg-[#F6465D]/12 text-[#F6465D]'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Post Offer Form */}
      {showPostOffer && (
        <form
          onSubmit={handleCreateOffer}
          className="border border-[#2B3139] rounded-xl bg-[#161A1E] p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#2B3139] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#EAECEF]">Post New P2P Offer</h2>
              <p className="text-xs text-[#848E9C]">
                Publish a Buy or Sell USDT offer to the live marketplace · Escrow fee ${formatUsd(p2pFeeUsd)} per filled order
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPostOffer(false)}
              className="text-xs font-medium text-[#848E9C] hover:text-[#EAECEF] whitespace-nowrap"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Offer Side</label>
              <SelectDropdown
                value={offerSide}
                onChange={(val) => setOfferSide(val)}
                options={[
                  { value: 'SELL' as const, label: 'SELL USDT (Advertiser sells)' },
                  { value: 'BUY' as const, label: 'BUY USDT (Advertiser buys)' },
                ]}
                buttonClassName="w-full h-9 px-3 text-xs bg-[#1E2329] border border-[#2B3139] rounded-lg hover:border-[#474D57] text-[#EAECEF]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Fiat Currency</label>
              <SelectDropdown
                value={offerCurrency}
                onChange={(val) => {
                  setOfferCurrency(val);
                  const meta = getCurrencyMeta(val);
                  setOfferRate(String(meta.referenceRatePerUsdt));
                }}
                options={CURRENCY_POST_OPTIONS}
                searchable
                searchPlaceholder="Search currency or country..."
                buttonClassName="w-full h-9 px-3 text-xs bg-[#1E2329] border border-[#2B3139] rounded-lg hover:border-[#474D57] text-[#EAECEF]"
                menuClassName="max-h-64 overflow-y-auto"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">
                Rate ({offerCurrency} per USDT)
              </label>
              <input
                type="number"
                step="0.001"
                value={offerRate}
                onChange={(e) => setOfferRate(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] rounded-lg focus:outline-none focus:border-[#F7A600]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Total Available (USDT)</label>
              <input
                type="number"
                min="10"
                step="1"
                value={offerTotal}
                onChange={(e) => setOfferTotal(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] rounded-lg focus:outline-none focus:border-[#F7A600]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Min Limit (USDT)</label>
              <input
                type="number"
                min="1"
                value={offerMin}
                onChange={(e) => setOfferMin(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] rounded-lg focus:outline-none focus:border-[#F7A600]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Max Limit (USDT)</label>
              <input
                type="number"
                min="1"
                value={offerMax}
                onChange={(e) => setOfferMax(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] rounded-lg focus:outline-none focus:border-[#F7A600]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Payment Window</label>
              <SelectDropdown
                value={offerWindowMin}
                onChange={(val) => setOfferWindowMin(val)}
                options={WINDOW_OPTIONS}
                buttonClassName="w-full h-9 px-3 text-xs bg-[#1E2329] border border-[#2B3139] rounded-lg hover:border-[#474D57] text-[#EAECEF]"
              />
            </div>

            <div className="relative" ref={offerMethodsRef}>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Payment Methods</label>
              <button
                type="button"
                onClick={() => setOfferMethodsOpen((prev) => !prev)}
                aria-expanded={offerMethodsOpen}
                className="w-full h-9 px-3 text-xs bg-[#1E2329] border border-[#2B3139] rounded-lg hover:border-[#474D57] text-[#EAECEF] flex items-center justify-between gap-2 text-left transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  <span
                    className="w-[3px] h-3 rounded-full shrink-0"
                    style={{ backgroundColor: PAYMENT_ACCENT_COLOR[offerMethods[0]] || '#848E9C' }}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {offerMethods.length === 1
                      ? offerMethods[0]
                      : `${offerMethods.join(', ')} (${offerMethods.length})`}
                  </span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#848E9C] shrink-0 transition-transform ${
                    offerMethodsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {offerMethodsOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-full bg-[#1E2329] border border-[#2B3139] rounded-lg shadow-xl z-50 py-1">
                  {AVAILABLE_PAYMENT_METHODS.map((method) => {
                    const selected = offerMethods.includes(method);
                    const dotColor = PAYMENT_ACCENT_COLOR[method] || '#848E9C';
                    return (
                      <button
                        key={method}
                        type="button"
                        onClick={() => {
                          setOfferMethods((prev) => {
                            if (prev.includes(method)) {
                              return prev.length > 1 ? prev.filter((m) => m !== method) : prev;
                            }
                            return [...prev, method];
                          });
                        }}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[#252A32] transition-colors whitespace-nowrap ${
                          selected ? 'bg-[#F7A600]/12 text-[#F7A600] font-semibold' : 'text-[#EAECEF]'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-[3px] h-3 rounded-full shrink-0"
                            style={{ backgroundColor: dotColor }}
                            aria-hidden="true"
                          />
                          <span className="truncate">{method}</span>
                        </span>
                        {selected && <Check className="w-3.5 h-3.5 text-[#F7A600] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Settlement Terms</label>
              <input
                type="text"
                value={offerTerms}
                onChange={(e) => setOfferTerms(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] rounded-lg focus:outline-none focus:border-[#F7A600]"
              />
            </div>

            <div className="md:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[#848E9C]">
                Selected channels: <strong className="text-[#EAECEF]">{offerMethods.join(', ')}</strong>
              </span>
              <button
                type="submit"
                disabled={postingOffer}
                className="px-6 h-9 bg-[#F7A600] hover:bg-[#FFB82E] disabled:opacity-60 text-[#0B0E11] text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
              >
                {postingOffer ? 'Publishing...' : 'Publish Offer'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Sub-Navigation Bar (P2P Market | Right Utility Controls) */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#2B3139]">
        <div className="flex items-center gap-6">
          <button
            type="button"
            onClick={() => setActiveSection('MARKET')}
            className={`pb-3 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeSection === 'MARKET'
                ? 'border-[#F7A600] text-[#EAECEF]'
                : 'border-transparent text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            P2P Market
          </button>
        </div>

        {/* Right Utility Nav: P2P Help Center v · Orders · User Center · More v */}
        <div className="flex flex-wrap items-center gap-5 pb-2.5 text-[13px] font-medium text-[#B7BDC6]">
          {/* P2P Help Center Dropdown */}
          <div className="relative" ref={helpMenuRef}>
            <button
              type="button"
              onClick={() => {
                setHelpMenuOpen((v) => !v);
                setMoreMenuOpen(false);
              }}
              aria-expanded={helpMenuOpen}
              className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeSection === 'HELP_USER_GUIDE' ||
                activeSection === 'HELP_ESCROW_RULES' ||
                activeSection === 'HELP_APPEALS_SUPPORT'
                  ? 'text-[#F7A600] font-semibold'
                  : 'text-[#B7BDC6] hover:text-[#EAECEF]'
              }`}
            >
              <HelpCircle className="w-4 h-4 text-[#848E9C] shrink-0" />
              <span>P2P Help Center</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#848E9C] transition-transform ${helpMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {helpMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-[#1E2329] border border-[#2B3139] rounded-xl shadow-xl py-1.5 z-40">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('HELP_USER_GUIDE');
                    setHelpMenuOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 text-left text-xs flex items-center gap-2 transition-colors ${
                    activeSection === 'HELP_USER_GUIDE'
                      ? 'bg-[#F7A600]/12 text-[#F7A600] font-semibold'
                      : 'text-[#B7BDC6] hover:bg-[#252A32] hover:text-[#EAECEF]'
                  }`}
                >
                  <BookOpen
                    className={`w-3.5 h-3.5 ${
                      activeSection === 'HELP_USER_GUIDE' ? 'text-[#F7A600]' : 'text-[#848E9C]'
                    }`}
                  />
                  <span>Beginner&apos;s P2P User Guide</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('HELP_ESCROW_RULES');
                    setHelpMenuOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 text-left text-xs flex items-center gap-2 transition-colors ${
                    activeSection === 'HELP_ESCROW_RULES'
                      ? 'bg-[#F7A600]/12 text-[#F7A600] font-semibold'
                      : 'text-[#B7BDC6] hover:bg-[#252A32] hover:text-[#EAECEF]'
                  }`}
                >
                  <ShieldCheck
                    className={`w-3.5 h-3.5 ${
                      activeSection === 'HELP_ESCROW_RULES' ? 'text-[#F7A600]' : 'text-[#848E9C]'
                    }`}
                  />
                  <span>Escrow Protection Rules</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('HELP_APPEALS_SUPPORT');
                    setHelpMenuOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 text-left text-xs flex items-center gap-2 transition-colors ${
                    activeSection === 'HELP_APPEALS_SUPPORT'
                      ? 'bg-[#F7A600]/12 text-[#F7A600] font-semibold'
                      : 'text-[#B7BDC6] hover:bg-[#252A32] hover:text-[#EAECEF]'
                  }`}
                >
                  <MessageSquare
                    className={`w-3.5 h-3.5 ${
                      activeSection === 'HELP_APPEALS_SUPPORT' ? 'text-[#F7A600]' : 'text-[#848E9C]'
                    }`}
                  />
                  <span>Order Appeals &amp; Support</span>
                </button>
              </div>
            )}
          </div>

          {/* Orders Shortcut */}
          <button
            type="button"
            onClick={() => setActiveSection('ORDERS')}
            className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeSection === 'ORDERS' ? 'text-[#F7A600] font-semibold' : 'text-[#B7BDC6] hover:text-[#EAECEF]'
            }`}
          >
            <FileText className="w-4 h-4 text-[#848E9C] shrink-0" />
            <span>Orders</span>
            {activeOrdersCount > 0 && (
              <span className="font-mono-tabular text-[11px] font-semibold text-[#F7A600]">
                ({activeOrdersCount})
              </span>
            )}
          </button>

          {/* User Center */}
          <button
            type="button"
            onClick={() => setActiveSection('USER_CENTER')}
            className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeSection === 'USER_CENTER' ? 'text-[#F7A600] font-semibold' : 'text-[#B7BDC6] hover:text-[#EAECEF]'
            }`}
          >
            <UserCheck className="w-4 h-4 text-[#848E9C] shrink-0" />
            <span>User Center</span>
          </button>

          {/* More Dropdown */}
          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen((v) => !v);
                setHelpMenuOpen(false);
              }}
              aria-expanded={moreMenuOpen}
              className="inline-flex items-center gap-1.5 text-[#B7BDC6] hover:text-[#EAECEF] transition-colors whitespace-nowrap"
            >
              <CircleEllipsis className="w-4 h-4 text-[#848E9C] shrink-0" />
              <span>More</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#848E9C] transition-transform ${moreMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {moreMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-48 bg-[#1E2329] border border-[#2B3139] rounded-xl shadow-xl py-1.5 z-40">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('MARKET');
                    setShowPostOffer(true);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-[#B7BDC6] hover:bg-[#252A32] hover:text-[#EAECEF] flex items-center gap-2"
                >
                  <Plus className="w-3.5 h-3.5 text-[#F7A600]" />
                  <span>Post New Ad</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('USER_CENTER');
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-[#B7BDC6] hover:bg-[#252A32] hover:text-[#EAECEF] flex items-center gap-2"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#848E9C]" />
                  <span>My P2P Ads</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('MARKET');
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-[#B7BDC6] hover:bg-[#252A32] hover:text-[#EAECEF] flex items-center gap-2"
                >
                  <Search className="w-3.5 h-3.5 text-[#848E9C]" />
                  <span>Browse Marketplace</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {activeSection === 'MARKET' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT 9 COLS: MARKET TOGGLE, FILTERS & OFFER TABLE */}
          <div className="xl:col-span-9 space-y-4 min-w-0">
          {/* Buy / Sell Segmented Toggle & Asset Indicator */}
          <div className="flex flex-wrap items-center gap-5">
            <div className="inline-flex items-center p-1 border border-[#2B3139] rounded-lg bg-[#12161C]">
              <button
                type="button"
                onClick={() => setTradeIntent('BUY')}
                className={`px-6 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  tradeIntent === 'BUY'
                    ? 'bg-[#20B26C] text-white'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Buy
              </button>
              <button
                type="button"
                onClick={() => setTradeIntent('SELL')}
                className={`px-6 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  tradeIntent === 'SELL'
                    ? 'bg-[#EF454A] text-white'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Sell
              </button>
            </div>

            <span className="text-xs text-[#848E9C] font-normal">
              {tradeIntent === 'BUY'
                ? 'Showing advertisers selling USDT'
                : 'Showing advertisers buying USDT'}
            </span>
          </div>

          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <div className="relative flex items-center w-full sm:w-auto">
                <Search className="w-3.5 h-3.5 text-[#848E9C] absolute left-3 pointer-events-none" />
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={filterAmount}
                  onChange={(e) => setFilterAmount(e.target.value)}
                  placeholder="Enter amount"
                  className="h-9 w-full sm:w-44 pl-8 pr-12 text-xs font-mono-tabular bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] placeholder-[#707A8A] rounded-lg focus:outline-none focus:border-[#F7A600]"
                />
                <span className="absolute right-3 text-[11px] font-semibold text-[#848E9C]">
                  {filterCurrency === 'ALL' ? 'USDT' : filterCurrency}
                </span>
              </div>

              <SelectDropdown
                value={filterCurrency}
                onChange={(val) => setFilterCurrency(val)}
                options={CURRENCY_FILTER_OPTIONS}
                searchable
                searchPlaceholder="Search currency or country..."
                buttonClassName="h-9 w-full sm:w-auto sm:min-w-[175px] px-3 text-xs bg-[#1E2329] border border-[#2B3139] rounded-lg hover:border-[#474D57] text-[#EAECEF]"
                menuClassName="max-h-72 overflow-y-auto w-72"
              />

              <SelectDropdown
                value={filterPayment}
                onChange={(val) => setFilterPayment(val)}
                options={PAYMENT_FILTER_OPTIONS}
                buttonClassName="h-9 flex-1 sm:flex-none sm:min-w-[155px] px-3 text-xs bg-[#1E2329] border border-[#2B3139] rounded-lg hover:border-[#474D57] text-[#EAECEF]"
              />

              <SelectDropdown
                value={sortBy}
                onChange={(val) => setSortBy(val)}
                options={[...SORT_OPTIONS]}
                buttonClassName="h-9 flex-1 sm:flex-none sm:min-w-[190px] px-3 text-xs bg-[#1E2329] border border-[#2B3139] rounded-lg hover:border-[#474D57] text-[#EAECEF]"
              />

              {(filterAmount || filterCurrency !== 'ALL' || filterPayment !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterAmount('');
                    setFilterCurrency('ALL');
                    setFilterPayment('ALL');
                  }}
                  className="h-9 px-3 text-xs font-medium text-[#B7BDC6] hover:text-[#EAECEF] border border-[#2B3139] bg-[#161A1E] rounded-lg whitespace-nowrap"
                >
                  Reset
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => loadP2P(true)}
              disabled={refreshing}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] text-[#EAECEF] rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCw className={`w-3.5 h-3.5 text-[#F7A600] ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>

          {/* 5-Column P2P Offer Table (Bybit Obsidian Theme) */}
          <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#2B3139] bg-[#1E2329] text-xs font-medium text-[#848E9C]">
                  <th className="py-3.5 px-5">Advertiser</th>
                  <th className="py-3.5 px-4">
                    Price{' '}
                    <span className="text-[11px] font-normal text-[#707A8A]">
                      {sortBy === 'PRICE_ASC'
                        ? '· lowest to highest'
                        : sortBy === 'PRICE_DESC'
                        ? '· highest to lowest'
                        : ''}
                    </span>
                  </th>
                  <th className="py-3.5 px-4">Available / Order Limit</th>
                  <th className="py-3.5 px-4">Payment</th>
                  <th className="py-3.5 px-5 text-right">Trade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-5 text-center text-[#848E9C]">
                      Loading live P2P marketplace offers...
                    </td>
                  </tr>
                ) : filteredOffers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 px-5 text-center space-y-2">
                      <div className="text-sm font-medium text-[#EAECEF]">
                        No matching {tradeIntent === 'BUY' ? 'Sell' : 'Buy'} offers found
                      </div>
                      <p className="text-xs text-[#848E9C]">
                        Adjust your amount or payment filter, switch Buy/Sell, or post a new P2P offer.
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredOffers.map((offer) => {
                    const isMine = offer.creator_id === user.id;
                    const totalOrders = Number(offer.creator_orders_count || 0);
                    const completedOrders = Number(offer.creator_completed_count || 0);
                    const disputedOrders = Number(offer.creator_disputed_count || 0);
                    const completionPct =
                      totalOrders > 0 ? ((completedOrders / totalOrders) * 100).toFixed(2) : '100.00';
                    const ratingPct =
                      totalOrders > 0
                        ? Math.max(0, ((totalOrders - disputedOrders) / totalOrders) * 100).toFixed(2)
                        : '100.00';
                    const paymentWindowMin = Number(offer.payment_window_min || 15);
                    const effectiveMax = Math.min(offer.max_limit, offer.available_amount);
                    const initial = (offer.creator_name || 'U').trim().charAt(0).toUpperCase();
                    const cur = String(offer.fiat_currency || 'USD').toUpperCase();
                    const methods = parseOfferMethods(offer.payment_method);

                    return (
                      <tr key={offer.id} className="hover:bg-[#252A32]/60 transition-colors">
                        {/* Advertiser: Avatar + Name + Badge / orders | completion / rating | min */}
                        <td className="py-5 px-5 align-middle">
                          <div className="flex items-start gap-3">
                            <div className="relative w-8 h-8 rounded-full bg-[#1E2329] border border-[#2B3139] text-[#F7A600] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                              {initial}
                              <span
                                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#0ECB81] ring-2 ring-[#161A1E]"
                                aria-label="Online"
                              />
                            </div>
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-semibold text-[#EAECEF] truncate">
                                  {offer.creator_name}
                                </span>
                                {offer.creator_kyc_status === 'VERIFIED' && (
                                  <BadgeCheck
                                    className="w-4 h-4 text-[#F7A600] shrink-0"
                                    aria-label="Verified Advertiser"
                                  />
                                )}
                              </div>

                              <div className="flex items-center gap-2 text-[13px] text-[#848E9C] font-mono-tabular whitespace-nowrap">
                                <span>{totalOrders.toLocaleString('en-US')} orders</span>
                                <span className="text-[#2B3139]" aria-hidden="true">|</span>
                                <span>{completionPct}% completion</span>
                              </div>

                              <div className="flex items-center gap-2 text-[13px] text-[#848E9C] font-mono-tabular whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <ThumbsUp className="w-3.5 h-3.5 text-[#848E9C]" />
                                  <span>{ratingPct}%</span>
                                </span>
                                <span className="text-[#2B3139]" aria-hidden="true">|</span>
                                <span className="inline-flex items-center gap-1">
                                  <Timer className="w-3.5 h-3.5 text-[#848E9C]" />
                                  <span>{paymentWindowMin} min</span>
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Price */}
                        <td className="py-5 px-4 align-middle whitespace-nowrap">
                          <div className="flex items-baseline gap-1 font-mono-tabular">
                            <span className="text-sm font-semibold text-[#B7BDC6]">
                              {cur === 'BDT' ? 'Tk.' : getCurrencyMeta(cur).symbol.trim() || cur}
                            </span>
                            <span className="text-xl font-bold text-[#EAECEF]">
                              {formatFiatRate(offer.rate_usd, cur)}
                            </span>
                            {cur !== 'BDT' && getCurrencyMeta(cur).symbol.trim() !== '' && (
                              <span className="text-xs font-medium text-[#848E9C] ml-0.5">{cur}</span>
                            )}
                          </div>
                        </td>

                        {/* Available / Order Limit */}
                        <td className="py-5 px-4 align-middle whitespace-nowrap">
                          <div className="space-y-1.5">
                            <div className="text-sm font-semibold font-mono-tabular text-[#EAECEF]">
                              {formatUsd(offer.available_amount)} USDT
                            </div>
                            <div className="text-[13px] font-mono-tabular text-[#848E9C]">
                              {formatLimitNumber(offer.min_limit * offer.rate_usd, cur)} {cur} -{' '}
                              {formatLimitNumber(effectiveMax * offer.rate_usd, cur)} {cur}
                            </div>
                          </div>
                        </td>

                        {/* Payment */}
                        <td className="py-5 px-4 align-middle">
                          <div className="space-y-1.5">
                            {methods.map((method) => {
                              const barColor = PAYMENT_ACCENT_COLOR[method] || '#848E9C';
                              return (
                                <div
                                  key={method}
                                  className="flex items-center gap-2 text-[13px] font-medium text-[#EAECEF] whitespace-nowrap"
                                >
                                  <span
                                    className="w-[3px] h-3.5 rounded-full shrink-0"
                                    style={{ backgroundColor: barColor }}
                                    aria-hidden="true"
                                  />
                                  <span>{method}</span>
                                </div>
                              );
                            })}
                          </div>
                        </td>

                        {/* Trade Action */}
                        <td className="py-5 px-5 align-middle text-right whitespace-nowrap">
                          {isMine ? (
                            <button
                              type="button"
                              disabled={closingOfferId === offer.id}
                              onClick={() => handleCloseOffer(offer.id)}
                              className="px-4 py-2 text-xs font-medium border border-[#2B3139] bg-[#1E2329] rounded-lg text-[#B7BDC6] hover:text-[#EAECEF] hover:bg-[#252A32] disabled:opacity-60 transition-colors whitespace-nowrap"
                            >
                              {closingOfferId === offer.id ? 'Closing...' : 'Close Offer'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openTradeModal(offer)}
                              className={`px-6 py-2.5 text-sm font-semibold text-white rounded-lg transition-colors whitespace-nowrap ${
                                tradeIntent === 'BUY'
                                  ? 'bg-[#20B26C] hover:bg-[#1A9E5F]'
                                  : 'bg-[#EF454A] hover:bg-[#D9363B]'
                              }`}
                            >
                              {tradeIntent === 'BUY' ? 'Buy USDT' : 'Sell USDT'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          </div>

          {/* RIGHT 3 COLS: STICKY ACTIVE ESCROW ORDERS & GUARDRAILS SIDEBAR */}
          <aside className="xl:col-span-3 space-y-4 xl:sticky xl:top-20">
            <section className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-[#EAECEF]">My Active Escrow</h2>
                <button
                  type="button"
                  onClick={() => setActiveSection('ORDERS')}
                  className="text-[11px] font-semibold text-[#F7A600] hover:underline whitespace-nowrap"
                >
                  All Orders ({(orders ?? []).length}) →
                </button>
              </div>

              {(() => {
                const activeEscrowOrders = (orders ?? []).filter(
                  (o) => !['COMPLETED', 'CANCELLED', 'RESOLVED_BUYER', 'RESOLVED_SELLER'].includes(o.status)
                );
                if (activeEscrowOrders.length === 0) {
                  return (
                    <div className="p-4 text-center space-y-2">
                      <div className="text-xs font-medium text-[#EAECEF]">No active escrow trades</div>
                      <p className="text-[11px] text-[#848E9C]">
                        Select Buy or Sell on any offer to start a protected escrow trade room.
                      </p>
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-[#2B3139]">
                    {activeEscrowOrders.slice(0, 5).map((ord) => {
                      const amBuyer = ord.buyer_id === user.id;
                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => setActiveOrderRoom(ord)}
                          className="w-full px-4 py-3 text-left hover:bg-[#1E2329] transition-colors space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[#EAECEF]">
                              {amBuyer ? 'Buy' : 'Sell'} {formatUsd(ord.amount_vusd)} USDT
                            </span>
                            <span
                              className={`text-[11px] font-semibold ${
                                ord.status === 'DISPUTED' ? 'text-[#F6465D]' : 'text-[#F7A600]'
                              }`}
                            >
                              {ord.status.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#848E9C]">
                            <span className="truncate">{amBuyer ? ord.seller_name : ord.buyer_name}</span>
                            <span className="font-mono-tabular shrink-0 text-[#F7A600]">Open Chat →</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </section>

            <section className="border border-[#2B3139] rounded-xl bg-[#161A1E] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#EAECEF]">
                <ShieldCheck className="w-4 h-4 text-[#0ECB81] shrink-0" />
                <span>Escrow Guardrails</span>
              </div>
              <div className="space-y-2 text-[11px] text-[#848E9C] leading-relaxed">
                <p>Seller USDT is locked automatically in platform escrow before any fiat transfer begins.</p>
                <p>Only mark orders as paid after completing payment inside your matched banking or wallet app.</p>
                <p>Disputed orders remain frozen until resolved by compliance support.</p>
              </div>
              <div className="pt-2 border-t border-[#2B3139] flex items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveSection('HELP_ESCROW_RULES')}
                  className="font-semibold text-[#F7A600] hover:underline"
                >
                  Escrow Rules
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('HELP_APPEALS_SUPPORT')}
                  className="font-semibold text-[#B7BDC6] hover:text-[#EAECEF]"
                >
                  Appeals Desk
                </button>
              </div>
            </section>
          </aside>
        </div>
      ) : activeSection === 'ORDERS' ? (
        /* MY P2P ESCROW ORDERS TAB */
        <section className="space-y-3">
          <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Role · Counterparty</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status &amp; Last Chat</th>
                  <th className="py-3 px-4 text-right">Order Room &amp; Chat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139] text-xs">
                {(orders ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-[#848E9C]">
                      No active or historical P2P escrow orders yet.
                    </td>
                  </tr>
                ) : (
                  (orders ?? []).map((ord) => {
                    const amBuyer = ord.buyer_id === user.id;
                    const needsRelease = !amBuyer && ord.status === 'PAID';
                    const needsPayment = amBuyer && ord.status === 'ESCROW_LOCKED';
                    return (
                      <tr
                        key={ord.id}
                        onClick={() => setActiveOrderRoom(ord)}
                        className="hover:bg-[#252A32]/60 cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-4 font-mono-tabular text-[#B7BDC6] whitespace-nowrap">
                          <div className="font-semibold text-[#EAECEF]">{ord.id}</div>
                          <div className="text-[#707A8A]">{formatDateTime(ord.created_at)}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#EAECEF]">
                            {amBuyer ? 'Buying USDT' : 'Selling USDT'}
                          </div>
                          <div className="text-[#848E9C]">
                            {amBuyer ? ord.seller_name : ord.buyer_name}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <GatewayLogo gateway={ord.payment_method} size="sm" />
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                          <div className="font-semibold text-[#EAECEF]">{formatUsd(ord.amount_vusd)} USDT</div>
                          <div className="text-[#848E9C]">
                            {formatFiatAmount(ord.fiat_total, ord.fiat_currency || 'USD')}{' '}
                            {String(ord.fiat_currency || 'USD').toUpperCase()}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 max-w-[260px]">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <span
                              className={
                                ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER'
                                  ? 'text-[#0ECB81]'
                                  : ord.status === 'DISPUTED'
                                  ? 'text-[#F6465D]'
                                  : ord.status === 'CANCELLED' || ord.status === 'RESOLVED_SELLER'
                                  ? 'text-[#848E9C]'
                                  : 'text-[#F7A600]'
                              }
                            >
                              {ord.status}
                            </span>
                            {needsRelease && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0ECB81]">
                                · <BellRing className="w-3 h-3" /> Release USDT
                              </span>
                            )}
                            {needsPayment && (
                              <span className="text-[11px] font-medium text-[#F7A600]">· Pay Now</span>
                            )}
                          </div>
                          {ord.last_message && (
                            <div className="text-[11px] text-[#848E9C] truncate mt-0.5">
                              {ord.last_message}
                            </div>
                          )}
                          {ord.admin_resolution_note && (
                            <div className="text-[11px] text-[#B7BDC6] mt-0.5">{ord.admin_resolution_note}</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveOrderRoom(ord);
                            }}
                            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                              needsRelease
                                ? 'bg-[#20B26C] hover:bg-[#1A9E5F] text-white'
                                : needsPayment
                                ? 'bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] font-bold'
                                : 'border border-[#2B3139] bg-[#1E2329] hover:bg-[#252A32] text-[#EAECEF]'
                            }`}
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>
                              {needsRelease
                                ? 'Verify & Release'
                                : needsPayment
                                ? 'Pay & Chat'
                                : 'Open Chat'}
                              {ord.message_count ? ` (${ord.message_count})` : ''}
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : activeSection === 'USER_CENTER' ? (
        /* P2P USER CENTER TAB */
        <section className="space-y-5">
          {(() => {
            const myOffers = (offers ?? []).filter((o) => o.creator_id === user.id);
            const completedCount = (orders ?? []).filter(
              (o) => o.status === 'COMPLETED' || o.status === 'RESOLVED_BUYER' || o.status === 'RESOLVED_SELLER'
            ).length;
            const totalUserOrders = (orders ?? []).length;
            const userCompletionPct =
              totalUserOrders > 0 ? ((completedCount / totalUserOrders) * 100).toFixed(2) : '100.00';

            return (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-4">
                    <div className="text-xs font-medium text-[#848E9C]">30d / All P2P Orders</div>
                    <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#EAECEF]">
                      {totalUserOrders}
                    </div>
                  </div>
                  <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-4">
                    <div className="text-xs font-medium text-[#848E9C]">Completion Rate</div>
                    <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#0ECB81]">
                      {userCompletionPct}%
                    </div>
                  </div>
                  <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-4">
                    <div className="text-xs font-medium text-[#848E9C]">My Active P2P Ads</div>
                    <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#EAECEF]">
                      {myOffers.length}
                    </div>
                  </div>
                  <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-4">
                    <div className="text-xs font-medium text-[#848E9C]">Saved Payment Methods</div>
                    <div className="mt-1.5 text-2xl font-bold font-mono-tabular text-[#EAECEF]">
                      {savedPaymentMethods.length}
                    </div>
                  </div>
                </div>

                {/* My Active Ads */}
                <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#2B3139] flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#EAECEF]">My Published P2P Ads</h3>
                      <p className="text-xs text-[#848E9C]">Manage your live Buy and Sell USDT advertisements</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPostOffer(true);
                        setActiveSection('MARKET');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Post New Ad</span>
                    </button>
                  </div>

                  {myOffers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#848E9C]">
                      You have no active P2P advertisements. Click &ldquo;Post New Ad&rdquo; to publish one.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#2B3139] bg-[#1E2329] text-xs font-medium text-[#848E9C]">
                            <th className="py-3 px-5">Side</th>
                            <th className="py-3 px-4">Price</th>
                            <th className="py-3 px-4">Available</th>
                            <th className="py-3 px-4">Payment Methods</th>
                            <th className="py-3 px-4">Window</th>
                            <th className="py-3 px-5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#2B3139] text-xs">
                          {myOffers.map((myAd) => {
                            const cur = String(myAd.fiat_currency || 'USD').toUpperCase();
                            return (
                              <tr key={myAd.id} className="hover:bg-[#252A32]/60">
                                <td className="py-3.5 px-5 font-semibold">
                                  <span className={myAd.side === 'SELL' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                                    {myAd.side} USDT
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 font-mono-tabular font-semibold text-[#EAECEF]">
                                  {formatFiatRate(myAd.rate_usd, cur)} {cur}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tabular text-[#B7BDC6]">
                                  {formatUsd(myAd.available_amount)} USDT
                                </td>
                                <td className="py-3.5 px-4 text-[#B7BDC6]">{myAd.payment_method}</td>
                                <td className="py-3.5 px-4 font-mono-tabular text-[#848E9C]">
                                  {Number(myAd.payment_window_min || 15)} min
                                </td>
                                <td className="py-3.5 px-5 text-right">
                                  <button
                                    type="button"
                                    disabled={closingOfferId === myAd.id}
                                    onClick={() => handleCloseOffer(myAd.id)}
                                    className="px-3 py-1.5 text-xs font-medium border border-[#2B3139] bg-[#1E2329] rounded-lg text-[#B7BDC6] hover:text-[#EAECEF] hover:bg-[#252A32] disabled:opacity-60"
                                  >
                                    {closingOfferId === myAd.id ? 'Closing...' : 'Close Ad'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* Saved Payment Methods */}
                <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-[#EAECEF]">P2P Payment Accounts</h3>
                      <p className="text-xs text-[#848E9C]">
                        Receiving accounts automatically attached to your P2P sell orders
                      </p>
                    </div>
                    <span className="text-xs font-mono-tabular text-[#F7A600]">
                      {user.kyc_status === 'VERIFIED' ? 'KYC Verified Merchant' : 'Standard Account'}
                    </span>
                  </div>

                  {savedPaymentMethods.length === 0 ? (
                    <div className="text-xs text-[#848E9C] py-3">
                      No saved payment methods found. Add bKash, Nagad, Rocket, or Bank Wire under Profile &amp;
                      Security → Payment Methods.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {savedPaymentMethods.map((pm) => (
                        <div key={pm.id} className="border border-[#2B3139] bg-[#12161C] rounded-lg p-3.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <GatewayLogo gateway={pm.method} size="sm" />
                            {pm.is_default === 1 && (
                              <span className="text-[11px] font-semibold text-[#F7A600]">Default</span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-[#EAECEF]">{pm.account_label}</div>
                          <div className="text-xs font-mono-tabular text-[#848E9C]">{pm.account_number}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </section>
      ) : activeSection === 'HELP_USER_GUIDE' ? (
        <P2PUserGuidePage onBackToMarket={() => setActiveSection('MARKET')} p2pFeeUsd={p2pFeeUsd} />
      ) : activeSection === 'HELP_ESCROW_RULES' ? (
        <P2PEscrowRulesPage onBackToMarket={() => setActiveSection('MARKET')} p2pFeeUsd={p2pFeeUsd} />
      ) : (
        <P2PAppealsSupportPage
          orders={orders}
          currentUserId={user.id}
          onBackToMarket={() => setActiveSection('MARKET')}
          onOpenOrderRoom={(ord) => setActiveOrderRoom(ord)}
          onGoToOrders={() => setActiveSection('ORDERS')}
          onOpenSupportChat={onOpenSupportChat}
        />
      )}

      {/* Split P2P Trade Order Modal */}
      {selectedOffer && (
        <div
          onClick={() => !placingOrder && setSelectedOffer(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#161A1E] border border-[#2B3139] rounded-xl max-w-2xl w-full overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-[#2B3139] bg-[#12161C] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#F7A600]" />
                <h3 className="text-base font-semibold text-[#EAECEF]">
                  {selectedOffer.side === 'SELL' ? 'Buy USDT' : 'Sell USDT'} from {selectedOffer.creator_name}
                </h3>
              </div>
              <button
                type="button"
                disabled={placingOrder}
                onClick={() => setSelectedOffer(null)}
                className="p-1 text-[#848E9C] hover:text-[#EAECEF] rounded-md"
                aria-label="Close order modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmTrade} className="grid grid-cols-1 md:grid-cols-12">
              {(() => {
                const cur = String(selectedOffer.fiat_currency || 'USD').toUpperCase();
                const effectiveMax = Math.min(selectedOffer.max_limit, selectedOffer.available_amount);
                return (
                  <>
                    {/* Left: Offer Details & Terms */}
                    <div className="md:col-span-6 p-6 bg-[#12161C] border-b md:border-b-0 md:border-r border-[#2B3139] space-y-4 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#848E9C]">Price</span>
                        <span className="text-base font-bold font-mono-tabular text-[#EAECEF]">
                          {formatFiatRate(selectedOffer.rate_usd, cur)} {cur}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#848E9C]">Available</span>
                        <span className="font-semibold font-mono-tabular text-[#EAECEF]">
                          {formatUsd(selectedOffer.available_amount)} USDT
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#848E9C]">Order Limit (USDT)</span>
                        <span className="font-mono-tabular text-[#EAECEF]">
                          {formatUsd(selectedOffer.min_limit, 2)} – {formatUsd(effectiveMax, 2)} USDT
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#848E9C]">Fiat Equivalent</span>
                        <span className="font-mono-tabular text-[#EAECEF]">
                          {formatFiatAmount(selectedOffer.min_limit * selectedOffer.rate_usd, cur)} –{' '}
                          {formatFiatAmount(effectiveMax * selectedOffer.rate_usd, cur)}
                          {!getCurrencyMeta(cur).symbol ? ` ${cur}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#848E9C]">Payment Window</span>
                        <span className="font-mono-tabular text-[#EAECEF]">
                          {Number(selectedOffer.payment_window_min || 15)} min
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#848E9C]">Payment Method</span>
                        <GatewayLogo gateway={selectedTradeMethod} size="sm" />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#848E9C]">Escrow Fee</span>
                        <span className="font-mono-tabular text-[#EAECEF]">${formatUsd(p2pFeeUsd)} USDT</span>
                      </div>

                      <div className="pt-3 border-t border-[#2B3139] space-y-1">
                        <div className="font-semibold text-[#EAECEF]">Advertiser Terms</div>
                        <p className="text-[#848E9C] leading-relaxed">
                          {selectedOffer.terms || `Fast settlement within ${Number(selectedOffer.payment_window_min || 15)} minutes.`}
                        </p>
                      </div>
                    </div>

                    {/* Right: Order Amount Input */}
                    <div className="md:col-span-6 p-6 flex flex-col justify-between space-y-5">
                      <div className="space-y-4">
                        {parseOfferMethods(selectedOffer.payment_method).length > 1 && (
                          <div>
                            <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">
                              Select Payment Method
                            </label>
                            <div className="flex flex-wrap gap-1.5">
                              {parseOfferMethods(selectedOffer.payment_method).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => setSelectedTradeMethod(m)}
                                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                                    selectedTradeMethod === m
                                      ? 'bg-[#F7A600]/15 border-[#F7A600] text-[#F7A600] font-semibold'
                                      : 'bg-[#1E2329] border-[#2B3139] text-[#B7BDC6] hover:bg-[#252A32]'
                                  }`}
                                >
                                  {m}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-xs font-medium text-[#B7BDC6]">
                              {selectedOffer.side === 'SELL' ? 'Amount to Buy (USDT)' : 'Amount to Sell (USDT)'}
                            </label>
                            <button
                              type="button"
                              onClick={() => setTradeAmount(String(effectiveMax))}
                              className="text-xs font-semibold text-[#F7A600] hover:underline"
                            >
                              All
                            </button>
                          </div>
                          <div className="relative">
                            <input
                              type="number"
                              required
                              min={selectedOffer.min_limit}
                              max={effectiveMax}
                              step="0.01"
                              autoFocus
                              value={tradeAmount}
                              onChange={(e) => setTradeAmount(e.target.value)}
                              placeholder={String(selectedOffer.min_limit)}
                              className="w-full h-11 pl-3 pr-14 text-sm font-mono-tabular bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] placeholder-[#707A8A] rounded-lg focus:outline-none focus:border-[#F7A600]"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#848E9C]">
                              USDT
                            </span>
                          </div>
                        </div>

                        <div className="border border-[#2B3139] rounded-lg bg-[#12161C] px-3.5 py-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[#848E9C]">
                              {selectedOffer.side === 'SELL' ? `You Pay (${cur})` : `You Receive (${cur})`}
                            </span>
                            <span className="font-bold font-mono-tabular text-[#EAECEF]">
                              {formatFiatAmount(Number(tradeAmount || 0) * selectedOffer.rate_usd, cur)} {cur}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#848E9C]">
                              {selectedOffer.side === 'SELL' ? 'You Receive' : 'Escrow Locked'}
                            </span>
                            <span className="font-semibold font-mono-tabular text-[#EAECEF]">
                              {formatUsd(Number(tradeAmount || 0))} USDT
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          disabled={placingOrder}
                          onClick={() => setSelectedOffer(null)}
                          className="px-4 py-2.5 text-xs font-medium border border-[#2B3139] bg-[#1E2329] hover:bg-[#252A32] text-[#B7BDC6] hover:text-[#EAECEF] rounded-lg whitespace-nowrap"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={placingOrder || !tradeAmount || Number(tradeAmount) <= 0}
                          className={`flex-1 py-2.5 text-xs font-semibold text-white rounded-lg disabled:opacity-50 transition-colors whitespace-nowrap ${
                            selectedOffer.side === 'SELL'
                              ? 'bg-[#20B26C] hover:bg-[#1A9E5F]'
                              : 'bg-[#EF454A] hover:bg-[#D9363B]'
                          }`}
                        >
                          {placingOrder
                            ? 'Opening Escrow...'
                            : selectedOffer.side === 'SELL'
                            ? 'Buy USDT'
                            : 'Sell USDT'}
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()}
            </form>
          </div>
        </div>
      )}

      {/* Live Binance-Style Escrow Order Room & User-to-User Chat */}
      {activeOrderRoom && (
        <P2POrderRoomModal
          order={activeOrderRoom}
          user={user}
          liveSignal={liveSignal}
          onClose={() => setActiveOrderRoom(null)}
          onOrderUpdated={async (updated) => {
            setActiveOrderRoom(updated);
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            await Promise.all([loadP2P(), onRefresh()]);
          }}
        />
      )}

    </div>
  );
};
