import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import {
  ArrowLeft,
  ArrowLeftRight,
  BadgeCheck,
  BellRing,
  BookOpen,
  Check,
  ChevronDown,
  CircleEllipsis,
  FileText,
  Filter,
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
  onBackToApp?: () => void;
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

const CURRENCY_HEADER_OPTIONS = CURRENCY_FILTER_OPTIONS.map((option) => ({
  ...option,
  label: option.value === 'ALL' ? 'All' : option.value,
}));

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
  'Binance Pay': '#F0B90B',
  'Bybit Pay': '#F0B90B',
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
  onBackToApp,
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
  const [mobileMoreMenuOpen, setMobileMoreMenuOpen] = useState(false);
  const [showMobileAdvancedFilters, setShowMobileAdvancedFilters] = useState(false);
  const [fastWindowOnly, setFastWindowOnly] = useState(false);
  const [p2pAssetMenuOpen, setP2pAssetMenuOpen] = useState(false);
  const helpMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const mobileMoreMenuRef = useRef<HTMLDivElement>(null);
  const p2pAssetMenuRef = useRef<HTMLDivElement>(null);
  useClickOutside(helpMenuRef, helpMenuOpen, () => setHelpMenuOpen(false));
  useClickOutside(moreMenuRef, moreMenuOpen, () => setMoreMenuOpen(false));
  useClickOutside(mobileMoreMenuRef, mobileMoreMenuOpen, () => setMobileMoreMenuOpen(false));
  useClickOutside(p2pAssetMenuRef, p2pAssetMenuOpen, () => setP2pAssetMenuOpen(false));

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
    <div
      className={`space-y-4 ${
        activeSection === 'MARKET'
          ? 'max-lg:-mx-3.5 sm:max-lg:-mx-6 max-lg:-mt-3.5 max-lg:min-h-[100svh] max-lg:bg-[#000000] max-lg:pb-5'
          : ''
      }`}
    >
      <header className="hidden lg:flex flex-col gap-3 border-b border-[#262626] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-tight text-[#E2E2EA]">P2P Market</h1>
          <p className="mt-0.5 text-xs text-[#9B8F79]">Buy or sell USDT with escrow-protected local payments.</p>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-3 sm:justify-end">
          <span className="min-w-0 truncate text-xs text-[#9B8F79] font-mono-tabular">
            <span className="sm:hidden">Balance </span>
            <span className="hidden sm:inline">Main Balance </span>
            <strong className="text-[#E2E2EA] font-semibold">${formatUsd(user.main_balance)}</strong>
            <span className="hidden sm:inline">
              <span className="mx-2 text-[#262626]" aria-hidden="true">|</span>
              UID: <span className="text-[#D3C5AC]">{user.uid || user.id}</span>
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              setShowPostOffer((v) => !v);
              setNotice(null);
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-[#F0B90B] px-3 text-xs font-bold text-[#000000] transition-colors hover:bg-[#FFD87F]"
          >
            {showPostOffer ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            <span>{showPostOffer ? 'Close Form' : 'Post Offer'}</span>
          </button>
        </div>
      </header>

      {activeSection === 'MARKET' ? (
        <div className="lg:hidden bg-surface px-4 pt-1 text-on-surface space-y-3">
          {/* Top AppBar */}
          <div className="h-14 flex items-center justify-between">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onBackToApp}
                aria-label="Go back"
                className="w-10 h-10 -ml-2 flex items-center justify-center text-on-surface hover:text-primary rounded-full"
              >
                <span className="material-symbols-outlined">arrow_back</span>
              </button>
              <h1 className="text-[18px] leading-[24px] font-semibold text-on-surface">P2P Trading</h1>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setActiveSection('ORDERS')}
                aria-label={`Orders${activeOrdersCount ? `, ${activeOrdersCount} active` : ''}`}
                className="relative w-10 h-10 flex items-center justify-center text-on-surface-variant hover:text-on-surface rounded-full"
              >
                <span className="material-symbols-outlined text-[20px]">receipt_long</span>
                {activeOrdersCount > 0 && (
                  <span className="absolute right-1 top-1 min-w-4 rounded-full bg-primary-container px-1 text-[10px] font-bold leading-4 text-on-primary">
                    {activeOrdersCount > 99 ? '99+' : activeOrdersCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => loadP2P(true)}
                aria-label="Refresh P2P market"
                className="w-10 h-10 flex items-center justify-center text-on-surface-variant hover:text-on-surface rounded-full"
              >
                <RotateCw className={`h-[18px] w-[18px] ${refreshing ? 'animate-spin' : ''}`} />
              </button>
              <div className="relative" ref={mobileMoreMenuRef}>
                <button
                  type="button"
                  onClick={() => setMobileMoreMenuOpen((open) => !open)}
                  aria-label="More P2P actions"
                  aria-expanded={mobileMoreMenuOpen}
                  className="w-9 h-9 rounded-full bg-primary flex items-center justify-center text-on-primary"
                >
                  <span className="material-symbols-outlined text-[18px]">person</span>
                </button>
                {mobileMoreMenuOpen && (
                  <div className="absolute right-0 top-full z-40 mt-2 w-52 overflow-hidden rounded-xl border border-[#262626] bg-[#171717] py-1 shadow-xl">
                    {[
                      { label: 'Post New Offer', action: () => { setShowPostOffer(true); setActiveSection('MARKET'); } },
                      { label: 'My P2P Ads', action: () => setActiveSection('USER_CENTER') },
                      { label: "Beginner's Guide", action: () => setActiveSection('HELP_USER_GUIDE') },
                      { label: 'Escrow Rules', action: () => setActiveSection('HELP_ESCROW_RULES') },
                      { label: 'Appeals & Support', action: () => setActiveSection('HELP_APPEALS_SUPPORT') },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          item.action();
                          setMobileMoreMenuOpen(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-sm text-[#D3C5AC] hover:bg-[#262626] hover:text-[#E2E2EA]"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Mode & Currency Switcher Header Bar */}
          <div className="flex items-center justify-between">
            <div className="flex items-center p-1 bg-surface-container rounded-full">
              <button
                type="button"
                onClick={() => setTradeIntent('BUY')}
                className={`px-5 py-1.5 rounded-full text-[14px] leading-[20px] font-semibold transition-all duration-200 ${
                  tradeIntent === 'BUY'
                    ? 'bg-secondary text-on-secondary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Buy
              </button>
              <button
                type="button"
                onClick={() => setTradeIntent('SELL')}
                className={`px-5 py-1.5 rounded-full text-[14px] leading-[20px] font-semibold transition-all duration-200 ${
                  tradeIntent === 'SELL'
                    ? 'bg-error text-on-error shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Sell
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <SelectDropdown
                value={filterCurrency}
                onChange={(value) => setFilterCurrency(value)}
                options={CURRENCY_HEADER_OPTIONS}
                searchable
                searchPlaceholder="Search currency..."
                buttonClassName="h-8 rounded-full bg-surface-high hover:bg-surface-variant px-3 text-[13px] font-semibold text-on-surface border-0"
                menuClassName="max-h-72 overflow-y-auto w-72"
              />
              <button
                type="button"
                onClick={() => setShowMobileAdvancedFilters((open) => !open)}
                aria-label="Filter"
                aria-expanded={showMobileAdvancedFilters}
                className={`w-8 h-8 rounded-full bg-surface-high flex items-center justify-center transition-colors ${
                  showMobileAdvancedFilters || sortBy !== 'PRICE_ASC' || Boolean(filterAmount)
                    ? 'text-primary'
                    : 'text-on-surface-variant hover:text-primary'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">tune</span>
              </button>
            </div>
          </div>

          {/* Crypto Token Horizontal Carousel */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
            <button
              type="button"
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-highest text-primary text-[14px] leading-[20px] font-semibold shrink-0 shadow-sm"
            >
              <span className="w-5 h-5 rounded-full bg-secondary-container flex items-center justify-center text-on-secondary-container text-[10px] font-bold">
                ₮
              </span>
              <span>USDT</span>
            </button>
          </div>

          {/* Escrow Safety Announcement Banner */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setActiveSection('HELP_ESCROW_RULES')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setActiveSection('HELP_ESCROW_RULES');
              }
            }}
            className="relative overflow-hidden rounded-xl bg-gradient-to-r from-surface-container to-surface-low p-3 shadow-sm cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-primary-container/15 flex items-center justify-center shrink-0 text-primary">
                  <span className="material-symbols-outlined text-[18px]">verified_user</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] leading-[16px] font-semibold text-on-surface">
                      Escrow 100% Protected
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-secondary/15 text-secondary">
                      {p2pFeeUsd <= 0 ? '0 FEE' : `$${formatUsd(p2pFeeUsd)} FEE`}
                    </span>
                  </div>
                  <p className="text-[12px] leading-[16px] text-on-surface-variant truncate">
                    Crypto locked in escrow until payment release verified
                  </p>
                </div>
              </div>
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant shrink-0">
                arrow_forward
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="lg:hidden flex items-center justify-between border-b border-[#262626] pb-2">
          <button
            type="button"
            onClick={() => setActiveSection('MARKET')}
            className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[#D3C5AC]"
          >
            <ArrowLeft className="h-4 w-4" />
            P2P Market
          </button>
          <span className="text-sm font-semibold text-[#E2E2EA]">
            {activeSection === 'ORDERS'
              ? 'Orders'
              : activeSection === 'USER_CENTER'
                ? 'User Center'
                : activeSection === 'HELP_USER_GUIDE'
                  ? "Beginner's Guide"
                  : activeSection === 'HELP_ESCROW_RULES'
                    ? 'Escrow Rules'
                    : 'Appeals & Support'}
          </span>
        </div>
      )}

      {/* Error popup (project-wide): wrong message উপরে banner নয়, popup box-এ */}
      <ErrorPopupModal
        open={notice?.type === 'err'}
        message={notice?.text || ''}
        onClose={() => setNotice(null)}
      />
      {notice && notice.type === 'ok' && (
        <div
          className={`mx-4 lg:mx-0 border text-xs px-4 py-3 rounded-lg flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#3FE397]/30 bg-[#3FE397]/12 text-[#3FE397]'
              : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/12 text-[#ff3b3b]'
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
          className="mx-4 lg:mx-0 border border-[#262626] rounded-lg bg-[#0a0a0a] p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-[#262626] pb-3">
            <div>
              <h2 className="text-base font-semibold text-[#E2E2EA]">Post New P2P Offer</h2>
              <p className="text-xs text-[#9B8F79]">
                Publish a Buy or Sell USDT offer to the live marketplace · Escrow fee ${formatUsd(p2pFeeUsd)} per filled order
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPostOffer(false)}
              className="text-xs font-medium text-[#9B8F79] hover:text-[#E2E2EA] whitespace-nowrap"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-3 xl:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Offer Side</label>
              <SelectDropdown
                value={offerSide}
                onChange={(val) => setOfferSide(val)}
                options={[
                  { value: 'SELL' as const, label: 'SELL USDT (Advertiser sells)' },
                  { value: 'BUY' as const, label: 'BUY USDT (Advertiser buys)' },
                ]}
                buttonClassName="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] text-[#E2E2EA]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Fiat Currency</label>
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
                buttonClassName="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] text-[#E2E2EA]"
                menuClassName="max-h-64 overflow-y-auto"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">
                Rate ({offerCurrency} per USDT)
              </label>
              <input
                type="number"
                step="0.001"
                value={offerRate}
                onChange={(e) => setOfferRate(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Total Available (USDT)</label>
              <input
                type="number"
                min="10"
                step="1"
                value={offerTotal}
                onChange={(e) => setOfferTotal(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Min Limit (USDT)</label>
              <input
                type="number"
                min="1"
                value={offerMin}
                onChange={(e) => setOfferMin(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Max Limit (USDT)</label>
              <input
                type="number"
                min="1"
                value={offerMax}
                onChange={(e) => setOfferMax(e.target.value)}
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Payment Window</label>
              <SelectDropdown
                value={offerWindowMin}
                onChange={(val) => setOfferWindowMin(val)}
                options={WINDOW_OPTIONS}
                buttonClassName="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] text-[#E2E2EA]"
              />
            </div>

            <div className="relative" ref={offerMethodsRef}>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Payment Methods</label>
              <button
                type="button"
                onClick={() => setOfferMethodsOpen((prev) => !prev)}
                aria-expanded={offerMethodsOpen}
                className="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] text-[#E2E2EA] flex items-center justify-between gap-2 text-left transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0 truncate">
                  <span
                    className="w-[3px] h-3 rounded-full shrink-0"
                    style={{ backgroundColor: PAYMENT_ACCENT_COLOR[offerMethods[0]] || '#9B8F79' }}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    {offerMethods.length === 1
                      ? offerMethods[0]
                      : `${offerMethods.join(', ')} (${offerMethods.length})`}
                  </span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#9B8F79] shrink-0 transition-transform ${
                    offerMethodsOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {offerMethodsOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-full bg-[#171717] border border-[#262626] rounded-lg shadow-xl z-50 py-1">
                  {AVAILABLE_PAYMENT_METHODS.map((method) => {
                    const selected = offerMethods.includes(method);
                    const dotColor = PAYMENT_ACCENT_COLOR[method] || '#9B8F79';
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
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[#262626] transition-colors whitespace-nowrap ${
                          selected ? 'bg-[#F0B90B]/12 text-[#F0B90B] font-semibold' : 'text-[#E2E2EA]'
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
                        {selected && <Check className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="col-span-2 xl:col-span-1">
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Settlement Terms</label>
              <input
                type="text"
                value={offerTerms}
                onChange={(e) => setOfferTerms(e.target.value)}
                className="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>

            <div className="col-span-2 xl:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[#9B8F79]">
                Selected channels: <strong className="text-[#E2E2EA]">{offerMethods.join(', ')}</strong>
              </span>
              <button
                type="submit"
                disabled={postingOffer}
                className="px-6 h-9 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
              >
                {postingOffer ? 'Publishing...' : 'Publish Offer'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Sub-Navigation Bar (P2P Market | Right Utility Controls) */}
      <div
        className={`${
          activeSection === 'MARKET' ? 'hidden lg:flex' : 'flex'
        } min-w-0 items-center justify-between gap-3 border-b border-[#262626]`}
      >
        <div className="flex min-w-0 items-center gap-5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveSection('MARKET')}
            className={`min-h-[40px] px-1 pb-2 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${
              activeSection === 'MARKET'
                ? 'border-[#F0B90B] text-[#E2E2EA]'
                : 'border-transparent text-[#9B8F79] hover:text-[#E2E2EA]'
            }`}
          >
            P2P Market
          </button>
        </div>

        {/* Right Utility Nav: P2P Help Center v · Orders · User Center · More v */}
        <div className="flex shrink-0 flex-nowrap items-center gap-3 pb-2 text-xs font-medium text-[#D3C5AC] sm:gap-5 sm:text-sm">
          {/* P2P Help Center Dropdown */}
          <div className="relative" ref={helpMenuRef}>
            <button
              type="button"
              onClick={() => {
                setHelpMenuOpen((v) => !v);
                setMoreMenuOpen(false);
              }}
              aria-label="P2P Help Center"
              aria-expanded={helpMenuOpen}
              className={`inline-flex min-h-[40px] items-center gap-1.5 transition-colors whitespace-nowrap ${
                activeSection === 'HELP_USER_GUIDE' ||
                activeSection === 'HELP_ESCROW_RULES' ||
                activeSection === 'HELP_APPEALS_SUPPORT'
                  ? 'text-[#F0B90B] font-semibold'
                  : 'text-[#D3C5AC] hover:text-[#E2E2EA]'
              }`}
            >
              <HelpCircle className="w-4 h-4 text-[#9B8F79] shrink-0" />
              <span className="hidden sm:inline">P2P Help Center</span>
              <ChevronDown
                className={`hidden h-3.5 w-3.5 text-[#9B8F79] transition-transform sm:block ${helpMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {helpMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-56 bg-[#171717] border border-[#262626] rounded-xl shadow-xl py-1.5 z-40">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('HELP_USER_GUIDE');
                    setHelpMenuOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 text-left text-xs flex items-center gap-2 transition-colors ${
                    activeSection === 'HELP_USER_GUIDE'
                      ? 'bg-[#F0B90B]/12 text-[#F0B90B] font-semibold'
                      : 'text-[#D3C5AC] hover:bg-[#262626] hover:text-[#E2E2EA]'
                  }`}
                >
                  <BookOpen
                    className={`w-3.5 h-3.5 ${
                      activeSection === 'HELP_USER_GUIDE' ? 'text-[#F0B90B]' : 'text-[#9B8F79]'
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
                      ? 'bg-[#F0B90B]/12 text-[#F0B90B] font-semibold'
                      : 'text-[#D3C5AC] hover:bg-[#262626] hover:text-[#E2E2EA]'
                  }`}
                >
                  <ShieldCheck
                    className={`w-3.5 h-3.5 ${
                      activeSection === 'HELP_ESCROW_RULES' ? 'text-[#F0B90B]' : 'text-[#9B8F79]'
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
                      ? 'bg-[#F0B90B]/12 text-[#F0B90B] font-semibold'
                      : 'text-[#D3C5AC] hover:bg-[#262626] hover:text-[#E2E2EA]'
                  }`}
                >
                  <MessageSquare
                    className={`w-3.5 h-3.5 ${
                      activeSection === 'HELP_APPEALS_SUPPORT' ? 'text-[#F0B90B]' : 'text-[#9B8F79]'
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
            aria-label="Orders"
            className={`inline-flex min-h-[40px] items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeSection === 'ORDERS' ? 'text-[#F0B90B] font-semibold' : 'text-[#D3C5AC] hover:text-[#E2E2EA]'
            }`}
          >
            <FileText className="w-4 h-4 text-[#9B8F79] shrink-0" />
            <span>Orders</span>
            {activeOrdersCount > 0 && (
              <span className="font-mono-tabular text-xs font-semibold text-[#F0B90B]">
                ({activeOrdersCount})
              </span>
            )}
          </button>

          {/* User Center */}
          <button
            type="button"
            onClick={() => setActiveSection('USER_CENTER')}
            aria-label="User Center"
            className={`inline-flex min-h-[40px] items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeSection === 'USER_CENTER' ? 'text-[#F0B90B] font-semibold' : 'text-[#D3C5AC] hover:text-[#E2E2EA]'
            }`}
          >
            <UserCheck className="w-4 h-4 text-[#9B8F79] shrink-0" />
            <span className="hidden sm:inline">User Center</span>
          </button>

          {/* More Dropdown */}
          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen((v) => !v);
                setHelpMenuOpen(false);
              }}
              aria-label="More P2P actions"
              aria-expanded={moreMenuOpen}
              className="inline-flex min-h-[40px] items-center gap-1.5 text-[#D3C5AC] hover:text-[#E2E2EA] transition-colors whitespace-nowrap"
            >
              <CircleEllipsis className="w-4 h-4 text-[#9B8F79] shrink-0" />
              <span className="hidden sm:inline">More</span>
              <ChevronDown
                className={`hidden h-3.5 w-3.5 text-[#9B8F79] transition-transform sm:block ${moreMenuOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {moreMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-48 bg-[#171717] border border-[#262626] rounded-xl shadow-xl py-1.5 z-40">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('MARKET');
                    setShowPostOffer(true);
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-[#D3C5AC] hover:bg-[#262626] hover:text-[#E2E2EA] flex items-center gap-2"
                >
                  <Plus className="w-3.5 h-3.5 text-[#F0B90B]" />
                  <span>Post New Ad</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('USER_CENTER');
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-[#D3C5AC] hover:bg-[#262626] hover:text-[#E2E2EA] flex items-center gap-2"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#9B8F79]" />
                  <span>My P2P Ads</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveSection('MARKET');
                    setMoreMenuOpen(false);
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-[#D3C5AC] hover:bg-[#262626] hover:text-[#E2E2EA] flex items-center gap-2"
                >
                  <Search className="w-3.5 h-3.5 text-[#9B8F79]" />
                  <span>Browse Marketplace</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {activeSection === 'MARKET' ? (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
          {/* LEFT 9 COLS: MARKET TOGGLE, FILTERS & OFFER TABLE */}
          <div className="min-w-0 space-y-4 xl:col-span-9">
          {/* Buy / Sell Segmented Toggle & Asset Indicator */}
          <div className="hidden flex-wrap items-center gap-3 lg:flex">
            <div className="inline-flex items-center rounded-md border border-[#262626] bg-[#0d0d0d] p-1">
              <button
                type="button"
                onClick={() => setTradeIntent('BUY')}
                className={`min-h-[36px] px-5 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap ${
                  tradeIntent === 'BUY'
                    ? 'bg-[#00C77E] text-white'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Buy
              </button>
              <button
                type="button"
                onClick={() => setTradeIntent('SELL')}
                className={`min-h-[36px] px-5 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap ${
                  tradeIntent === 'SELL'
                    ? 'bg-[#ff3b3b] text-white'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Sell
              </button>
            </div>

            <span className="text-xs text-[#9B8F79] font-normal">
              {tradeIntent === 'BUY'
                ? 'Showing advertisers selling USDT'
                : 'Showing advertisers buying USDT'}
            </span>
          </div>

          {/* Payment Filter Chips Slider (Mobile) */}
          <div className="lg:hidden flex items-center gap-2 overflow-x-auto no-scrollbar px-4 pt-1">
            {[
              { value: 'ALL', label: 'All Payments' },
              { value: 'bKash', label: 'bKash' },
              { value: 'Nagad', label: 'Nagad' },
              { value: 'Binance Pay', label: 'Binance Pay' },
              { value: 'Bank Wire', label: 'Bank Wire' },
            ].map((chip) => {
              const active = filterPayment === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  onClick={() => setFilterPayment(chip.value)}
                  className={`px-3 py-1.5 rounded-lg text-[11px] leading-[14px] font-medium shrink-0 transition-colors ${
                    active
                      ? 'bg-surface-high text-on-surface'
                      : 'bg-surface-low hover:bg-surface-container text-on-surface-variant'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setFastWindowOnly((v) => !v)}
              className={`px-3 py-1.5 rounded-lg text-[11px] leading-[14px] font-medium shrink-0 flex items-center gap-1 transition-colors ${
                fastWindowOnly
                  ? 'bg-surface-high text-primary'
                  : 'bg-surface-low hover:bg-surface-container text-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[13px] text-primary">bolt</span>
              <span>Fast (≤15m)</span>
            </button>
          </div>

          {showMobileAdvancedFilters && (
            <div className="lg:hidden mx-4 mb-1 flex flex-wrap items-center gap-2">
              <input
                type="number"
                min="0"
                step="any"
                value={filterAmount}
                onChange={(e) => setFilterAmount(e.target.value)}
                placeholder="Amount"
                className="h-9 w-28 rounded-md border border-[#262626] bg-[#0d0d0d] px-3 text-sm text-[#E2E2EA] placeholder:text-[#9B8F79] focus:outline-none focus:border-[#F0B90B]"
              />
              <SelectDropdown
                value={sortBy}
                onChange={(value) => setSortBy(value)}
                options={[...SORT_OPTIONS]}
                className="min-w-0 flex-1"
                buttonClassName="h-9 w-full rounded-md border border-[#262626] bg-[#0d0d0d] px-3 text-sm text-[#E2E2EA] hover:border-[#4A4D55]"
              />
              <button
                type="button"
                onClick={() => {
                  setFilterAmount('');
                  setFilterCurrency('ALL');
                  setFilterPayment('ALL');
                  setSortBy('PRICE_ASC');
                  setShowMobileAdvancedFilters(false);
                }}
                className="h-9 shrink-0 rounded-md border border-[#262626] bg-[#0a0a0a] px-3 text-xs font-medium text-[#D3C5AC]"
              >
                Reset
              </button>
            </div>
          )}

          {/* Filter Bar */}
          <div className="hidden flex-wrap items-center justify-between gap-2.5 lg:flex">
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2.5">
              <div className="relative col-span-2 flex min-w-0 items-center sm:col-auto sm:w-auto">
                <Search className="w-3.5 h-3.5 text-[#9B8F79] absolute left-3 pointer-events-none" />
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={filterAmount}
                  onChange={(e) => setFilterAmount(e.target.value)}
                  placeholder="Enter amount"
                  className="h-9 w-full sm:w-44 pl-8 pr-12 text-xs font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
                <span className="absolute right-3 text-xs font-semibold text-[#9B8F79]">
                  {filterCurrency === 'ALL' ? 'USDT' : filterCurrency}
                </span>
              </div>

              <SelectDropdown
                value={filterCurrency}
                onChange={(val) => setFilterCurrency(val)}
                options={CURRENCY_FILTER_OPTIONS}
                searchable
                searchPlaceholder="Search currency or country..."
                className="col-span-1 min-w-0 sm:col-auto"
                buttonClassName="h-9 w-full min-w-0 px-2.5 text-xs bg-[#171717] border border-[#262626] rounded-md hover:border-[#4A4D55] text-[#E2E2EA] sm:w-auto sm:min-w-[175px] sm:px-3"
                menuClassName="max-h-72 overflow-y-auto w-72"
              />

              <SelectDropdown
                value={filterPayment}
                onChange={(val) => setFilterPayment(val)}
                options={PAYMENT_FILTER_OPTIONS}
                className="col-span-1 min-w-0 sm:col-auto"
                buttonClassName="h-9 w-full min-w-0 px-2.5 text-xs bg-[#171717] border border-[#262626] rounded-md hover:border-[#4A4D55] text-[#E2E2EA] sm:w-auto sm:min-w-[155px] sm:px-3"
              />

              <SelectDropdown
                value={sortBy}
                onChange={(val) => setSortBy(val)}
                options={[...SORT_OPTIONS]}
                className="col-span-2 min-w-0 sm:col-auto"
                buttonClassName="h-9 w-full min-w-0 px-2.5 text-xs bg-[#171717] border border-[#262626] rounded-md hover:border-[#4A4D55] text-[#E2E2EA] sm:w-auto sm:min-w-[190px] sm:px-3"
              />

              {(filterAmount || filterCurrency !== 'ALL' || filterPayment !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterAmount('');
                    setFilterCurrency('ALL');
                    setFilterPayment('ALL');
                  }}
                  className="col-span-2 h-9 justify-self-start rounded-md border border-[#262626] bg-[#0a0a0a] px-3 text-xs font-medium text-[#D3C5AC] hover:text-[#E2E2EA] whitespace-nowrap sm:col-auto"
                >
                  Reset
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => loadP2P(true)}
              disabled={refreshing}
              className="ml-auto h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium bg-[#171717] hover:bg-[#262626] border border-[#262626] text-[#E2E2EA] rounded-md transition-colors whitespace-nowrap"
            >
              <RotateCw className={`w-3.5 h-3.5 text-[#F0B90B] ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
            </button>
          </div>

          {/* Merchant Ad Cards List (< 1024px) */}
          <div className="lg:hidden flex flex-col space-y-3 px-4 pb-6">
            {loading ? (
              <div className="rounded-xl bg-surface-container p-8 text-center text-sm text-on-surface-variant">
                Loading live P2P marketplace offers...
              </div>
            ) : (
              (() => {
                const mobileFiltered = fastWindowOnly
                  ? filteredOffers.filter((o) => Number(o.payment_window_min || 15) <= 15)
                  : filteredOffers;

                if (mobileFiltered.length === 0) {
                  return (
                    <div className="rounded-xl bg-surface-container p-8 text-center space-y-2">
                      <div className="text-sm font-medium text-on-surface">
                        No matching {tradeIntent === 'BUY' ? 'Sell' : 'Buy'} offers found
                      </div>
                      <p className="text-xs text-on-surface-variant">
                        Adjust your amount or payment filter, switch Buy/Sell, or post a new P2P offer.
                      </p>
                    </div>
                  );
                }

                return mobileFiltered.map((offer) => {
                  const isMine = offer.creator_id === user.id;
                  const totalOrders = Number(offer.creator_orders_count || 0);
                  const completedOrders = Number(offer.creator_completed_count || 0);
                  const completionPct =
                    totalOrders > 0 ? ((completedOrders / totalOrders) * 100).toFixed(1) : '100.0';
                  const paymentWindowMin = Number(offer.payment_window_min || 15);
                  const effectiveMax = Math.min(offer.max_limit, offer.available_amount);
                  const initial = (offer.creator_name || 'U').trim().charAt(0).toUpperCase();
                  const cur = String(offer.fiat_currency || 'USD').toUpperCase();
                  const curSymbol = cur === 'BDT' ? '৳' : getCurrencyMeta(cur).symbol.trim() || cur;
                  const methods = parseOfferMethods(offer.payment_method);

                  return (
                    <div
                      key={`mob-offer-${offer.id}`}
                      className="rounded-xl bg-surface-container p-4 shadow-sm hover:bg-surface-high transition-colors"
                    >
                      {/* Merchant Header Row */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="relative shrink-0">
                            <div className="w-9 h-9 rounded-full bg-primary/20 flex items-center justify-center text-[18px] text-primary font-bold">
                              {initial}
                            </div>
                            <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-secondary flex items-center justify-center">
                              <span className="material-symbols-outlined text-surface-lowest text-[10px] font-bold">
                                check
                              </span>
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[16px] leading-[22px] text-on-surface font-semibold truncate">
                                {offer.creator_name}
                              </span>
                              {offer.creator_kyc_status === 'VERIFIED' && (
                                <span
                                  className="material-symbols-outlined text-[16px] text-primary shrink-0"
                                  style={{ fontVariationSettings: "'FILL' 1" }}
                                >
                                  verified
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] leading-[14px] text-on-surface-variant">
                              <span>{totalOrders.toLocaleString('en-US')} orders</span>
                              <span>•</span>
                              <span className="text-secondary font-medium">{completionPct}% completion</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 text-[11px] font-medium text-secondary bg-secondary/10 px-2 py-0.5 rounded shrink-0">
                          <span className="material-symbols-outlined text-[13px]">schedule</span>
                          <span>{paymentWindowMin} min</span>
                        </div>
                      </div>

                      {/* Price & Quantity Specs */}
                      <div className="mt-3.5 flex items-baseline justify-between gap-2">
                        <div>
                          <span className="text-[12px] leading-[16px] text-on-surface-variant">Price</span>
                          <div className="flex items-baseline gap-1 mt-0.5">
                            <span className="text-[24px] leading-[32px] font-bold text-on-surface font-mono-tabular">
                              {curSymbol}
                              {formatFiatRate(offer.rate_usd, cur)}
                            </span>
                            <span className="text-[11px] leading-[14px] text-on-surface-variant">/ USDT</span>
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[12px] leading-[16px] text-on-surface-variant">Available</span>
                          <p className="text-[14px] leading-[20px] font-semibold text-on-surface mt-0.5 font-mono-tabular">
                            {formatUsd(offer.available_amount)} USDT
                          </p>
                        </div>
                      </div>

                      {/* Limit Range */}
                      <div className="mt-2.5 flex items-center justify-between text-[12px] leading-[16px] text-on-surface-variant bg-surface-lowest/50 px-2.5 py-1.5 rounded-lg">
                        <span className="flex items-center gap-1">
                          <span className="material-symbols-outlined text-[15px]">swap_horiz</span>
                          <span>Limit</span>
                        </span>
                        <span className="text-on-surface font-medium font-mono-tabular">
                          {curSymbol}
                          {formatLimitNumber(offer.min_limit * offer.rate_usd, cur)} - {curSymbol}
                          {formatLimitNumber(effectiveMax * offer.rate_usd, cur)}
                        </span>
                      </div>

                      {/* Card Footer: Payment Tags & CTA Button */}
                      <div className="mt-3.5 flex items-center justify-between gap-3 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {methods.slice(0, 3).map((method) => {
                            const tagClass =
                              method === 'bKash'
                                ? 'bg-primary/10 text-primary'
                                : method === 'Nagad'
                                  ? 'bg-tertiary-container/20 text-tertiary'
                                  : method === 'Binance Pay' || method === 'Bybit Pay' || method === 'Wise'
                                    ? 'bg-secondary/10 text-secondary'
                                    : 'bg-surface-highest text-on-surface';
                            return (
                              <span
                                key={method}
                                className={`px-2 py-0.5 rounded text-[11px] font-medium ${tagClass}`}
                              >
                                {method}
                              </span>
                            );
                          })}
                        </div>

                        {isMine ? (
                          <button
                            type="button"
                            disabled={closingOfferId === offer.id}
                            onClick={() => handleCloseOffer(offer.id)}
                            className="px-4 py-2 rounded-lg bg-surface-high text-on-surface text-[14px] font-semibold shrink-0 active:scale-95 transition-transform"
                          >
                            {closingOfferId === offer.id ? 'Closing...' : 'Close'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openTradeModal(offer)}
                            className={`px-5 py-2 rounded-lg text-[14px] leading-[20px] font-bold shadow-md transition-transform active:scale-95 shrink-0 ${
                              tradeIntent === 'BUY'
                                ? 'bg-secondary text-on-secondary hover:bg-secondary/90'
                                : 'bg-error text-on-error hover:bg-error/90'
                            }`}
                          >
                            {tradeIntent === 'BUY' ? 'Buy USDT' : 'Sell USDT'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                });
              })()
            )}

            {/* Bottom Educational / Trust Banner */}
            <div className="rounded-xl bg-surface-low p-3.5 flex items-center justify-between gap-3 shadow-sm">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-full bg-surface-high flex items-center justify-center text-primary shrink-0">
                  <span className="material-symbols-outlined text-[18px]">contact_support</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-[12px] leading-[16px] font-semibold text-on-surface">
                    Need help with P2P order?
                  </span>
                  <span className="text-[12px] leading-[16px] text-on-surface-variant truncate">
                    User Safety Guide &amp; 24/7 Escrow Appeal
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection('HELP_USER_GUIDE')}
                className="px-3 py-1.5 rounded-lg bg-surface-high hover:bg-surface-variant text-on-surface text-[11px] leading-[14px] font-semibold shrink-0 transition-colors"
              >
                FAQ
              </button>
            </div>
          </div>

          {/* 5-Column P2P Offer Table (Desktop >= 1024px) */}
          <div className="hidden lg:block border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#262626] bg-[#171717] text-xs font-medium text-[#9B8F79]">
                  <th className="py-3.5 px-5">Advertiser</th>
                  <th className="py-3.5 px-4">
                    Price{' '}
                    <span className="text-xs font-normal text-[#9B8F79]">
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
              <tbody className="divide-y divide-[#262626] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-5 text-center text-[#9B8F79]">
                      Loading live P2P marketplace offers...
                    </td>
                  </tr>
                ) : filteredOffers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-12 px-5 text-center space-y-2">
                      <div className="text-sm font-medium text-[#E2E2EA]">
                        No matching {tradeIntent === 'BUY' ? 'Sell' : 'Buy'} offers found
                      </div>
                      <p className="text-xs text-[#9B8F79]">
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
                      <tr key={offer.id} className="hover:bg-[#262626]/60 transition-colors">
                        {/* Advertiser: Avatar + Name + Badge / orders | completion / rating | min */}
                        <td className="py-4 px-5 align-middle">
                          <div className="flex items-start gap-3">
                            <div className="relative w-8 h-8 rounded-full bg-[#171717] border border-[#262626] text-[#F0B90B] text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                              {initial}
                              <span
                                className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#3FE397] ring-2 ring-[#0a0a0a]"
                                aria-label="Online"
                              />
                            </div>
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm font-semibold text-[#E2E2EA] truncate">
                                  {offer.creator_name}
                                </span>
                                {offer.creator_kyc_status === 'VERIFIED' && (
                                  <BadgeCheck
                                    className="w-4 h-4 text-[#F0B90B] shrink-0"
                                    aria-label="Verified Advertiser"
                                  />
                                )}
                              </div>

                              <div className="flex items-center gap-2 text-xs text-[#9B8F79] font-mono-tabular whitespace-nowrap">
                                <span>{totalOrders.toLocaleString('en-US')} orders</span>
                                <span className="text-[#262626]" aria-hidden="true">|</span>
                                <span>{completionPct}% completion</span>
                              </div>

                              <div className="flex items-center gap-2 text-xs text-[#9B8F79] font-mono-tabular whitespace-nowrap">
                                <span className="inline-flex items-center gap-1">
                                  <ThumbsUp className="w-3.5 h-3.5 text-[#9B8F79]" />
                                  <span>{ratingPct}%</span>
                                </span>
                                <span className="text-[#262626]" aria-hidden="true">|</span>
                                <span className="inline-flex items-center gap-1">
                                  <Timer className="w-3.5 h-3.5 text-[#9B8F79]" />
                                  <span>{paymentWindowMin} min</span>
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Price */}
                        <td className="py-4 px-4 align-middle whitespace-nowrap">
                          <div className="flex items-baseline gap-1 font-mono-tabular">
                            <span className="text-sm font-semibold text-[#D3C5AC]">
                              {cur === 'BDT' ? 'Tk.' : getCurrencyMeta(cur).symbol.trim() || cur}
                            </span>
                            <span className="text-xl font-bold text-[#E2E2EA]">
                              {formatFiatRate(offer.rate_usd, cur)}
                            </span>
                            {cur !== 'BDT' && getCurrencyMeta(cur).symbol.trim() !== '' && (
                              <span className="text-xs font-medium text-[#9B8F79] ml-0.5">{cur}</span>
                            )}
                          </div>
                        </td>

                        {/* Available / Order Limit */}
                        <td className="py-4 px-4 align-middle whitespace-nowrap">
                          <div className="space-y-1.5">
                            <div className="text-sm font-semibold font-mono-tabular text-[#E2E2EA]">
                              {formatUsd(offer.available_amount)} USDT
                            </div>
                            <div className="text-sm font-mono-tabular text-[#9B8F79]">
                              {formatLimitNumber(offer.min_limit * offer.rate_usd, cur)} {cur} -{' '}
                              {formatLimitNumber(effectiveMax * offer.rate_usd, cur)} {cur}
                            </div>
                          </div>
                        </td>

                        {/* Payment */}
                        <td className="py-4 px-4 align-middle">
                          <div className="space-y-1.5">
                            {methods.map((method) => {
                              const barColor = PAYMENT_ACCENT_COLOR[method] || '#9B8F79';
                              return (
                                <div
                                  key={method}
                                  className="flex items-center gap-2 text-xs font-medium text-[#E2E2EA] whitespace-nowrap"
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
                        <td className="py-4 px-5 align-middle text-right whitespace-nowrap">
                          {isMine ? (
                            <button
                              type="button"
                              disabled={closingOfferId === offer.id}
                              onClick={() => handleCloseOffer(offer.id)}
                              className="px-4 py-2 text-xs font-medium border border-[#262626] bg-[#171717] rounded-lg text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#262626] disabled:opacity-60 transition-colors whitespace-nowrap"
                            >
                              {closingOfferId === offer.id ? 'Closing...' : 'Close Offer'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openTradeModal(offer)}
                              className={`px-5 py-2 text-sm font-semibold text-white rounded-md transition-colors whitespace-nowrap ${
                                tradeIntent === 'BUY'
                                  ? 'bg-[#00C77E] hover:bg-[#00A96B]'
                                  : 'bg-[#ff3b3b] hover:bg-[#d92d2d]'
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
          <aside className="hidden space-y-4 xl:sticky xl:top-20 xl:col-span-3 xl:block">
            <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-[#E2E2EA]">My Active Escrow</h2>
                <button
                  type="button"
                  onClick={() => setActiveSection('ORDERS')}
                  className="text-xs font-semibold text-[#F0B90B] hover:underline whitespace-nowrap"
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
                      <div className="text-xs font-medium text-[#E2E2EA]">No active escrow trades</div>
                      <p className="text-xs text-[#9B8F79]">
                        Select Buy or Sell on any offer to start a protected escrow trade room.
                      </p>
                    </div>
                  );
                }
                return (
                  <div className="divide-y divide-[#262626]">
                    {activeEscrowOrders.slice(0, 5).map((ord) => {
                      const amBuyer = ord.buyer_id === user.id;
                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => setActiveOrderRoom(ord)}
                          className="w-full px-4 py-3 text-left hover:bg-[#171717] transition-colors space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[#E2E2EA]">
                              {amBuyer ? 'Buy' : 'Sell'} {formatUsd(ord.amount_vusd)} USDT
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                ord.status === 'DISPUTED' ? 'text-[#ff3b3b]' : 'text-[#F0B90B]'
                              }`}
                            >
                              {ord.status.replace('_', ' ')}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs text-[#9B8F79]">
                            <span className="truncate">{amBuyer ? ord.seller_name : ord.buyer_name}</span>
                            <span className="font-mono-tabular shrink-0 text-[#F0B90B]">Open Chat →</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </section>

            <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#E2E2EA]">
                <ShieldCheck className="w-4 h-4 text-[#3FE397] shrink-0" />
                <span>Escrow Guardrails</span>
              </div>
              <div className="space-y-2 text-xs text-[#9B8F79] leading-relaxed">
                <p>Seller USDT is locked automatically in platform escrow before any fiat transfer begins.</p>
                <p>Only mark orders as paid after completing payment inside your matched banking or wallet app.</p>
                <p>Disputed orders remain frozen until resolved by compliance support.</p>
              </div>
              <div className="pt-2 border-t border-[#262626] flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveSection('HELP_ESCROW_RULES')}
                  className="font-semibold text-[#F0B90B] hover:underline"
                >
                  Escrow Rules
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('HELP_APPEALS_SUPPORT')}
                  className="font-semibold text-[#D3C5AC] hover:text-[#E2E2EA]"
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
          <div className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden">
            {/* Mobile Escrow Order Cards (< 768px) */}
            <div className="lg:hidden divide-y divide-[#1f1f1f]">
              {(orders ?? []).length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                  No active or historical P2P escrow orders yet.
                </div>
              ) : (
                (orders ?? []).map((ord) => {
                  const amBuyer = ord.buyer_id === user.id;
                  const needsRelease = !amBuyer && ord.status === 'PAID';
                  const needsPayment = amBuyer && ord.status === 'ESCROW_LOCKED';
                  return (
                    <div
                      key={`mob-ord-${ord.id}`}
                      onClick={() => setActiveOrderRoom(ord)}
                      className="p-4 space-y-2.5 active:bg-[#171717]/60 cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#E2E2EA]">
                            {amBuyer ? 'Buying USDT' : 'Selling USDT'} ·{' '}
                            <span className="font-mono-tabular">{formatUsd(ord.amount_vusd)} USDT</span>
                          </div>
                          <div className="text-xs text-[#9B8F79] truncate">
                            {amBuyer ? ord.seller_name : ord.buyer_name} · {ord.payment_method}
                          </div>
                          <div className="text-xs font-mono-tabular text-[#9B8F79]">{ord.id}</div>
                        </div>
                        <span
                          className={`text-xs font-bold shrink-0 ${
                            ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER'
                              ? 'text-[#3FE397]'
                              : ord.status === 'DISPUTED'
                              ? 'text-[#ff3b3b]'
                              : ord.status === 'CANCELLED' || ord.status === 'RESOLVED_SELLER'
                              ? 'text-[#9B8F79]'
                              : 'text-[#F0B90B]'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <div className="text-xs font-mono-tabular text-[#D3C5AC]">
                          {formatFiatAmount(ord.fiat_total, ord.fiat_currency || 'USD')}{' '}
                          {String(ord.fiat_currency || 'USD').toUpperCase()}
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveOrderRoom(ord);
                          }}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap ${
                            needsRelease
                              ? 'bg-[#00C77E] text-white'
                              : needsPayment
                              ? 'bg-[#F0B90B] text-[#000000] font-bold'
                              : 'border border-[#262626] bg-[#171717] text-[#E2E2EA]'
                          }`}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>
                            {needsRelease ? 'Verify & Release' : needsPayment ? 'Pay & Chat' : 'Open Chat'}
                            {ord.message_count ? ` (${ord.message_count})` : ''}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Role · Counterparty</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status &amp; Last Chat</th>
                  <th className="py-3 px-4 text-right">Order Room &amp; Chat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262626] text-xs">
                {(orders ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-[#9B8F79]">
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
                        className="hover:bg-[#262626]/60 cursor-pointer transition-colors"
                      >
                        <td className="py-3.5 px-4 font-mono-tabular text-[#D3C5AC] whitespace-nowrap">
                          <div className="font-semibold text-[#E2E2EA]">{ord.id}</div>
                          <div className="text-[#9B8F79]">{formatDateTime(ord.created_at)}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#E2E2EA]">
                            {amBuyer ? 'Buying USDT' : 'Selling USDT'}
                          </div>
                          <div className="text-[#9B8F79]">
                            {amBuyer ? ord.seller_name : ord.buyer_name}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <GatewayLogo gateway={ord.payment_method} size="sm" />
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                          <div className="font-semibold text-[#E2E2EA]">{formatUsd(ord.amount_vusd)} USDT</div>
                          <div className="text-[#9B8F79]">
                            {formatFiatAmount(ord.fiat_total, ord.fiat_currency || 'USD')}{' '}
                            {String(ord.fiat_currency || 'USD').toUpperCase()}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 max-w-[260px]">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <span
                              className={
                                ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER'
                                  ? 'text-[#3FE397]'
                                  : ord.status === 'DISPUTED'
                                  ? 'text-[#ff3b3b]'
                                  : ord.status === 'CANCELLED' || ord.status === 'RESOLVED_SELLER'
                                  ? 'text-[#9B8F79]'
                                  : 'text-[#F0B90B]'
                              }
                            >
                              {ord.status}
                            </span>
                            {needsRelease && (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#3FE397]">
                                · <BellRing className="w-3 h-3" /> Release USDT
                              </span>
                            )}
                            {needsPayment && (
                              <span className="text-xs font-medium text-[#F0B90B]">· Pay Now</span>
                            )}
                          </div>
                          {ord.last_message && (
                            <div className="text-xs text-[#9B8F79] truncate mt-0.5">
                              {ord.last_message}
                            </div>
                          )}
                          {ord.admin_resolution_note && (
                            <div className="text-xs text-[#D3C5AC] mt-0.5">{ord.admin_resolution_note}</div>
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
                                ? 'bg-[#00C77E] hover:bg-[#00A96B] text-white'
                                : needsPayment
                                ? 'bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] font-bold'
                                : 'border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA]'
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
          </div>
        </section>
      ) : activeSection === 'USER_CENTER' ? (
        /* P2P USER CENTER TAB */
        <section className="space-y-4">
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
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="bg-[#0a0a0a] border border-[#262626] rounded-lg p-3.5">
                    <div className="text-xs font-medium text-[#9B8F79]">30d / All P2P Orders</div>
                    <div className="mt-1.5 text-xl font-bold font-mono-tabular text-[#E2E2EA]">
                      {totalUserOrders}
                    </div>
                  </div>
                  <div className="bg-[#0a0a0a] border border-[#262626] rounded-lg p-3.5">
                    <div className="text-xs font-medium text-[#9B8F79]">Completion Rate</div>
                    <div className="mt-1.5 text-xl font-bold font-mono-tabular text-[#3FE397]">
                      {userCompletionPct}%
                    </div>
                  </div>
                  <div className="bg-[#0a0a0a] border border-[#262626] rounded-lg p-3.5">
                    <div className="text-xs font-medium text-[#9B8F79]">My Active P2P Ads</div>
                    <div className="mt-1.5 text-xl font-bold font-mono-tabular text-[#E2E2EA]">
                      {myOffers.length}
                    </div>
                  </div>
                  <div className="bg-[#0a0a0a] border border-[#262626] rounded-lg p-3.5">
                    <div className="text-xs font-medium text-[#9B8F79]">Saved Payment Methods</div>
                    <div className="mt-1.5 text-xl font-bold font-mono-tabular text-[#E2E2EA]">
                      {savedPaymentMethods.length}
                    </div>
                  </div>
                </div>

                {/* My Active Ads */}
                <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#262626] flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[#E2E2EA]">My Published P2P Ads</h3>
                      <p className="text-xs text-[#9B8F79]">Manage your live Buy and Sell USDT advertisements</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowPostOffer(true);
                        setActiveSection('MARKET');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Post New Ad</span>
                    </button>
                  </div>

                  {myOffers.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#9B8F79]">
                      You have no active P2P advertisements. Click &ldquo;Post New Ad&rdquo; to publish one.
                    </div>
                  ) : (
                    <>
                      <div className="lg:hidden divide-y divide-[#1f1f1f]">
                        {myOffers.map((myAd) => {
                          const cur = String(myAd.fiat_currency || 'USD').toUpperCase();
                          return (
                            <div key={`mob-ad-${myAd.id}`} className="p-4 flex items-center justify-between gap-3">
                              <div className="min-w-0 space-y-0.5">
                                <div className="text-xs font-bold">
                                  <span className={myAd.side === 'SELL' ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}>
                                    {myAd.side} USDT
                                  </span>{' '}
                                  <span className="font-mono-tabular text-[#E2E2EA]">
                                    @ {formatFiatRate(myAd.rate_usd, cur)} {cur}
                                  </span>
                                </div>
                                <div className="text-xs font-mono-tabular text-[#D3C5AC]">
                                  Avail {formatUsd(myAd.available_amount)} USDT · {Number(myAd.payment_window_min || 15)}m
                                </div>
                                <div className="text-xs text-[#9B8F79] truncate">{myAd.payment_method}</div>
                              </div>
                              <button
                                type="button"
                                disabled={closingOfferId === myAd.id}
                                onClick={() => handleCloseOffer(myAd.id)}
                                className="px-3 py-2 text-xs font-medium border border-[#262626] bg-[#171717] rounded-lg text-[#D3C5AC] shrink-0"
                              >
                                {closingOfferId === myAd.id ? 'Closing...' : 'Close Ad'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                      <div className="hidden lg:block overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#262626] bg-[#171717] text-xs font-medium text-[#9B8F79]">
                            <th className="py-3 px-5">Side</th>
                            <th className="py-3 px-4">Price</th>
                            <th className="py-3 px-4">Available</th>
                            <th className="py-3 px-4">Payment Methods</th>
                            <th className="py-3 px-4">Window</th>
                            <th className="py-3 px-5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#262626] text-xs">
                          {myOffers.map((myAd) => {
                            const cur = String(myAd.fiat_currency || 'USD').toUpperCase();
                            return (
                              <tr key={myAd.id} className="hover:bg-[#262626]/60">
                                <td className="py-3.5 px-5 font-semibold">
                                  <span className={myAd.side === 'SELL' ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}>
                                    {myAd.side} USDT
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 font-mono-tabular font-semibold text-[#E2E2EA]">
                                  {formatFiatRate(myAd.rate_usd, cur)} {cur}
                                </td>
                                <td className="py-3.5 px-4 font-mono-tabular text-[#D3C5AC]">
                                  {formatUsd(myAd.available_amount)} USDT
                                </td>
                                <td className="py-3.5 px-4 text-[#D3C5AC]">{myAd.payment_method}</td>
                                <td className="py-3.5 px-4 font-mono-tabular text-[#9B8F79]">
                                  {Number(myAd.payment_window_min || 15)} min
                                </td>
                                <td className="py-3.5 px-5 text-right">
                                  <button
                                    type="button"
                                    disabled={closingOfferId === myAd.id}
                                    onClick={() => handleCloseOffer(myAd.id)}
                                    className="px-3 py-1.5 text-xs font-medium border border-[#262626] bg-[#171717] rounded-lg text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#262626] disabled:opacity-60"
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
                    </>
                  )}
                </div>

                {/* Saved Payment Methods */}
                <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-semibold text-[#E2E2EA]">P2P Payment Accounts</h3>
                      <p className="text-xs text-[#9B8F79]">
                        Receiving accounts automatically attached to your P2P sell orders
                      </p>
                    </div>
                    <span className="text-xs font-mono-tabular text-[#F0B90B]">
                      {user.kyc_status === 'VERIFIED' ? 'KYC Verified Merchant' : 'Standard Account'}
                    </span>
                  </div>

                  {savedPaymentMethods.length === 0 ? (
                    <div className="text-xs text-[#9B8F79] py-3">
                      No saved payment methods found. Add bKash, Nagad, Rocket, or Bank Wire under Profile &amp;
                      Security → Payment Methods.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {savedPaymentMethods.map((pm) => (
                        <div key={pm.id} className="border border-[#262626] bg-[#0d0d0d] rounded-lg p-3.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <GatewayLogo gateway={pm.method} size="sm" />
                            {pm.is_default === 1 && (
                              <span className="text-xs font-semibold text-[#F0B90B]">Default</span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-[#E2E2EA]">{pm.account_label}</div>
                          <div className="text-xs font-mono-tabular text-[#9B8F79]">{pm.account_number}</div>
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
            className="bg-[#0a0a0a] border border-[#262626] rounded-xl max-w-2xl w-full overflow-hidden shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-[#F0B90B]" />
                <h3 className="text-base font-semibold text-[#E2E2EA]">
                  {selectedOffer.side === 'SELL' ? 'Buy USDT' : 'Sell USDT'} from {selectedOffer.creator_name}
                </h3>
              </div>
              <button
                type="button"
                disabled={placingOrder}
                onClick={() => setSelectedOffer(null)}
                className="p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded-md"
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
                    <div className="md:col-span-6 p-6 bg-[#0d0d0d] border-b md:border-b-0 md:border-r border-[#262626] space-y-4 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Price</span>
                        <span className="text-base font-bold font-mono-tabular text-[#E2E2EA]">
                          {formatFiatRate(selectedOffer.rate_usd, cur)} {cur}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Available</span>
                        <span className="font-semibold font-mono-tabular text-[#E2E2EA]">
                          {formatUsd(selectedOffer.available_amount)} USDT
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Order Limit (USDT)</span>
                        <span className="font-mono-tabular text-[#E2E2EA]">
                          {formatUsd(selectedOffer.min_limit, 2)} – {formatUsd(effectiveMax, 2)} USDT
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Fiat Equivalent</span>
                        <span className="font-mono-tabular text-[#E2E2EA]">
                          {formatFiatAmount(selectedOffer.min_limit * selectedOffer.rate_usd, cur)} –{' '}
                          {formatFiatAmount(effectiveMax * selectedOffer.rate_usd, cur)}
                          {!getCurrencyMeta(cur).symbol ? ` ${cur}` : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Payment Window</span>
                        <span className="font-mono-tabular text-[#E2E2EA]">
                          {Number(selectedOffer.payment_window_min || 15)} min
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Payment Method</span>
                        <GatewayLogo gateway={selectedTradeMethod} size="sm" />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">Escrow Fee</span>
                        <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(p2pFeeUsd)} USDT</span>
                      </div>

                      <div className="pt-3 border-t border-[#262626] space-y-1">
                        <div className="font-semibold text-[#E2E2EA]">Advertiser Terms</div>
                        <p className="text-[#9B8F79] leading-relaxed">
                          {selectedOffer.terms || `Fast settlement within ${Number(selectedOffer.payment_window_min || 15)} minutes.`}
                        </p>
                      </div>
                    </div>

                    {/* Right: Order Amount Input */}
                    <div className="md:col-span-6 p-6 flex flex-col justify-between space-y-5">
                      <div className="space-y-4">
                        {parseOfferMethods(selectedOffer.payment_method).length > 1 && (
                          <div>
                            <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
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
                                      ? 'bg-[#F0B90B]/15 border-[#F0B90B] text-[#F0B90B] font-semibold'
                                      : 'bg-[#171717] border-[#262626] text-[#D3C5AC] hover:bg-[#262626]'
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
                            <label className="text-xs font-medium text-[#D3C5AC]">
                              {selectedOffer.side === 'SELL' ? 'Amount to Buy (USDT)' : 'Amount to Sell (USDT)'}
                            </label>
                            <button
                              type="button"
                              onClick={() => setTradeAmount(String(effectiveMax))}
                              className="text-xs font-semibold text-[#F0B90B] hover:underline"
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
                              className="w-full h-11 pl-3 pr-14 text-sm font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#9B8F79]">
                              USDT
                            </span>
                          </div>
                        </div>

                        <div className="border border-[#262626] rounded-lg bg-[#0d0d0d] px-3.5 py-3 space-y-1.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[#9B8F79]">
                              {selectedOffer.side === 'SELL' ? `You Pay (${cur})` : `You Receive (${cur})`}
                            </span>
                            <span className="font-bold font-mono-tabular text-[#E2E2EA]">
                              {formatFiatAmount(Number(tradeAmount || 0) * selectedOffer.rate_usd, cur)} {cur}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#9B8F79]">
                              {selectedOffer.side === 'SELL' ? 'You Receive' : 'Escrow Locked'}
                            </span>
                            <span className="font-semibold font-mono-tabular text-[#E2E2EA]">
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
                          className="px-4 py-2.5 text-xs font-medium border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] hover:text-[#E2E2EA] rounded-lg whitespace-nowrap"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={placingOrder || !tradeAmount || Number(tradeAmount) <= 0}
                          className={`flex-1 py-2.5 text-xs font-semibold text-white rounded-lg disabled:opacity-50 transition-colors whitespace-nowrap ${
                            selectedOffer.side === 'SELL'
                              ? 'bg-[#00C77E] hover:bg-[#00A96B]'
                              : 'bg-[#ff3b3b] hover:bg-[#d92d2d]'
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
