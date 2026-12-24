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
  Gavel,
  HelpCircle,
  MessageSquare,
  Plus,
  RotateCw,
  Search,
  ShieldCheck,
  Star,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { getCountryShortCode } from '../lib/countries';
import {
  SUPPORTED_FIAT_CURRENCIES,
  formatFiatAmount,
  formatFiatRate,
  getCurrencyCountries,
  getCurrencyMeta,
} from '../lib/currencies';
import type { P2POffer, P2POrder, UserPaymentMethod, UserProfile } from '../types';
import { CryptoIcon, GatewayLogo } from './CryptoIcon';
import { LoadingBars } from './LoadingBars';
import { P2PAppealsSupportPage, P2PEscrowRulesPage, P2PUserGuidePage } from './P2PHelpPages';
import { P2PExpressModal } from './P2PExpressModal';
import { P2POrderRoomModal, type P2PLiveSignal } from './P2POrderRoomModal';
import { SelectDropdown, useClickOutside } from './SelectDropdown';

interface P2PSendViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
  onBackToApp?: () => void;
  onOpenWallet?: () => void;
  liveSignal?: P2PLiveSignal | null;
  focusOrderId?: string | null;
  /** Freshly known order (e.g. right after accepting) — opens the room instantly. */
  focusOrderSeed?: P2POrder | null;
  onClearFocusOrder?: () => void;
  focusChat?: boolean;
  onClearFocusChat?: () => void;
  onOpenSupportChat?: () => void;
}

type P2PSection =
  | 'MARKET'
  | 'ORDERS'
  | 'USER_CENTER'
  | 'HELP_USER_GUIDE'
  | 'HELP_ESCROW_RULES'
  | 'HELP_APPEALS_SUPPORT';

/** Snapshot of the whole P2P flow, mirrored into one browser history entry. */
type P2PHistorySnapshot = {
  section: P2PSection;
  post: boolean;
  tradeId: string | null;
  roomId: string | null;
  createdRoomId: string | null;
};

const P2P_BASE_SNAPSHOT: P2PHistorySnapshot = {
  section: 'MARKET',
  post: false,
  tradeId: null,
  roomId: null,
  createdRoomId: null,
};

function p2pSnapshotKey(s: P2PHistorySnapshot): string {
  return `${s.section}|${s.post ? 1 : 0}|${s.tradeId || ''}|${s.roomId || ''}|${s.createdRoomId || ''}`;
}

/** Number of stacked P2P layers; used to decide push vs. pop in history. */
function p2pSnapshotDepth(s: P2PHistorySnapshot): number {
  return (s.section !== 'MARKET' ? 1 : 0) + (s.post ? 1 : 0) + (s.tradeId ? 1 : 0) + (s.roomId ? 1 : 0);
}

type PaymentFilterItem = {
  value: string;
  label: string;
  popular?: boolean;
  searchText?: string;
};

/** Binance-style payment methods: local wallets first, then global pay methods. */
const PAYMENT_FILTER_ITEMS: PaymentFilterItem[] = [
  { value: 'bKash', label: 'bKash', popular: true },
  { value: 'Nagad', label: 'Nagad', popular: true },
  { value: 'Bank Wire', label: 'Bank Transfer', popular: true, searchText: 'Bank Transfer Bank Wire bank' },
  { value: 'Rocket', label: 'Rocket', popular: true },
  { value: 'uPay', label: 'uPay', popular: true },
  { value: 'Binance Pay', label: 'Binance Pay' },
  { value: 'Bybit Pay', label: 'Bybit Pay' },
];

/** Internal sentinel for "all currencies" (the code ALL itself is the Albanian Lek). */
const ALL_CURRENCIES_VALUE = '__ALL__';

type MarketCurrencyItem = {
  code: string;
  label: string;
  name: string;
  searchText: string;
};

/** Every currency supported by the project, plus the all-currencies option. */
const MARKET_CURRENCY_ITEMS: MarketCurrencyItem[] = [
  ...SUPPORTED_FIAT_CURRENCIES.map((c) => ({
    code: c.code,
    label: c.code,
    name: c.name,
    searchText: `${c.code} ${c.name} ${c.region} ${getCurrencyCountries(c.code).join(' ')}`,
  })),
  { code: ALL_CURRENCIES_VALUE, label: 'ALL', name: 'All currencies', searchText: 'ALL all currencies global' },
];

/** P2P default fiat is the user's account country currency (USD when no country is set). */
function getAccountCurrency(country?: string | null): string {
  const code = getCountryShortCode(country || '');
  if (code && SUPPORTED_FIAT_CURRENCIES.some((c) => c.code === code)) return code;
  return 'USD';
}

const CURRENCY_POST_OPTIONS = [...SUPPORTED_FIAT_CURRENCIES]
  .sort((a, b) => a.code.localeCompare(b.code))
  .map((c) => ({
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

/** Platform-wide minimum P2P order size (USD). The maximum is never displayed. */
const P2P_MIN_ORDER_USDT = 10;

const AVAILABLE_PAYMENT_METHODS = [
  'bKash',
  'Nagad',
  'Rocket',
  'uPay',
  'Binance Pay',
  'Bybit Pay',
  'Bank Wire',
] as const;

const PAYMENT_ACCENT_COLOR: Record<string, string> = {
  bKash: '#E2136E',
  Nagad: '#F97316',
  Rocket: '#16A34A',
  uPay: '#22C55E',
  'Binance Pay': '#F0B90B',
  'Bybit Pay': '#F0B90B',
  'Bank Wire': '#3B82F6',
};

const OFFER_TERMS_MAX_WORDS = 1000;

function countOfferTermWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** Keep the settlement terms within the word limit while preserving line breaks. */
function limitOfferTermsWords(text: string, maxWords: number): string {
  if (countOfferTermWords(text) <= maxWords) return text;
  const parts = text.split(/(\s+)/);
  let words = 0;
  let out = '';
  for (const part of parts) {
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      if (words < maxWords) out += part;
      continue;
    }
    if (words >= maxWords) break;
    out += part;
    words += 1;
  }
  return out;
}

const OFFER_ACCOUNT_TYPE_OPTIONS = [
  { value: 'Personal', label: 'Personal' },
  { value: 'Merchant', label: 'Merchant' },
] as const;

type OfferAccountType = (typeof OFFER_ACCOUNT_TYPE_OPTIONS)[number]['value'];

function normalizeOfferAccountType(raw: unknown): OfferAccountType {
  return String(raw || '').trim().toLowerCase() === 'merchant' ? 'Merchant' : 'Personal';
}

interface OfferPaymentAccount {
  method: string;
  account_type: OfferAccountType;
  account_number: string;
  extra_details: string;
}

function getOfferPaymentFieldMeta(method: string) {
  if (method === 'Binance Pay') {
    return {
      numberTitle: 'Binance Pay ID / Email / UID',
      numberPlaceholder: 'e.g. 904182775',
      detailsTitle: 'Account Note (Optional)',
      detailsPlaceholder: 'e.g. Verified personal Binance Pay',
      detailsRequired: false,
      showDetails: false,
    };
  }
  if (method === 'Bybit Pay') {
    return {
      numberTitle: 'Bybit UID / Email',
      numberPlaceholder: 'e.g. 88412095',
      detailsTitle: 'Account Note (Optional)',
      detailsPlaceholder: 'e.g. Personal Bybit UID',
      detailsRequired: false,
      showDetails: false,
    };
  }
  if (method === 'Bank Wire') {
    return {
      numberTitle: 'Bank Account Number / IBAN',
      numberPlaceholder: 'e.g. 1204008921045',
      detailsTitle: 'Bank Name, Branch & Routing Number',
      detailsPlaceholder: 'e.g. Bank Name, Branch, Routing Number',
      detailsRequired: true,
      showDetails: true,
    };
  }
  return {
    numberTitle: `${method} Mobile Number`,
    numberPlaceholder: 'e.g. 017XXXXXXXX',
    detailsTitle: 'Account Type / Note (Optional)',
    detailsPlaceholder: 'e.g. Personal wallet',
    detailsRequired: false,
    showDetails: false,
  };
}

const WINDOW_OPTIONS = [
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 45, label: '45 min' },
  { value: 60, label: '60 min' },
];

/** Convert a positive-feedback percentage into a 5-point rating score. */
function ratingScoreFromPct(pct: string | number): string {
  const value = Math.max(0, Math.min(100, Number(pct) || 0));
  return (value / 20).toFixed(1);
}

function parseOfferMethods(rawMethod?: string | null): string[] {
  const parts = String(rawMethod || 'Binance Pay')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : ['Binance Pay'];
}

/** Parse an offer's saved per-method receiving accounts, keeping one row per selected method. */
function parseOfferPaymentAccounts(offer: P2POffer): OfferPaymentAccount[] {
  const methods = parseOfferMethods(offer.payment_method);
  let list: any[] = [];
  if (typeof offer.payment_accounts === 'string' && offer.payment_accounts.trim()) {
    try {
      const parsed = JSON.parse(offer.payment_accounts);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  } else if (Array.isArray(offer.payment_accounts)) {
    list = offer.payment_accounts as any[];
  }
  return methods.map((method) => {
    const match = list.find((item) => item && String(item.method || '').trim() === method);
    return {
      method,
      account_type: normalizeOfferAccountType(match?.account_type),
      account_number: match ? String(match.account_number || '') : '',
      extra_details: match ? String(match.extra_details || '') : '',
    };
  });
}

function formatLimitNumber(amount: number, code?: string | null): string {
  const cur = String(code || 'USD').toUpperCase();
  const isWholeFiat = cur === 'BDT' || getCurrencyMeta(cur).decimals === 0;
  return Number(amount || 0).toLocaleString('en-US', {
    minimumFractionDigits: isWholeFiat ? 0 : 2,
    maximumFractionDigits: isWholeFiat ? 0 : 2,
  });
}

interface PaymentMethodMultiSelectProps {
  value: string[];
  onChange: (value: string[]) => void;
  className?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
}

/** Binance-style multi-select payment method filter with search and checkboxes. */
const PaymentMethodMultiSelect: React.FC<PaymentMethodMultiSelectProps> = ({
  value,
  onChange,
  className = '',
  buttonClassName = '',
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useClickOutside(containerRef, open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const timer = setTimeout(() => searchInputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredItems = useMemo(
    () =>
      PAYMENT_FILTER_ITEMS.filter((item) => {
        if (!normalizedQuery) return true;
        return `${item.label} ${item.value} ${item.searchText || ''}`.toLowerCase().includes(normalizedQuery);
      }),
    [normalizedQuery]
  );
  const popularItems = filteredItems.filter((item) => item.popular);
  const otherItems = filteredItems.filter((item) => !item.popular);
  const selectedItems = PAYMENT_FILTER_ITEMS.filter((item) => value.includes(item.value));
  const triggerLabel =
    selectedItems.length === 0
      ? 'All payment methods'
      : selectedItems.length === 1
        ? selectedItems[0].label
        : selectedItems.length === 2
          ? selectedItems.map((item) => item.label).join(', ')
          : `${selectedItems[0].label} +${selectedItems.length - 1}`;
  const showAllRow = !normalizedQuery || 'all payment methods'.includes(normalizedQuery);

  const toggleItem = (method: string) => {
    onChange(value.includes(method) ? value.filter((item) => item !== method) : [...value, method]);
  };

  const renderCheckbox = (checked: boolean) => (
    <span
      aria-hidden="true"
      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
        checked ? 'border-white bg-white text-[#111319]' : 'border-[#4A4D55] bg-transparent text-transparent'
      }`}
    >
      <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
    </span>
  );

  const renderItem = (item: PaymentFilterItem) => {
    const checked = value.includes(item.value);
    return (
      <button
        key={item.value}
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={() => toggleItem(item.value)}
        className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[#171717]"
      >
        {renderCheckbox(checked)}
        <span
          aria-hidden="true"
          className="h-4 w-[3px] shrink-0 rounded-full"
          style={{ backgroundColor: PAYMENT_ACCENT_COLOR[item.value] || '#9B8F79' }}
        />
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium leading-[20px] text-on-surface">
          {item.label}
        </span>
        {item.popular && (
          <span
            aria-label="Popular"
            className="material-symbols-outlined shrink-0 text-[18px] leading-none text-primary"
            style={{ fontVariationSettings: "'FILL' 1" }}
          >
            local_fire_department
          </span>
        )}
      </button>
    );
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={selectedItems.length > 0 ? selectedItems.map((item) => item.label).join(', ') : 'All payment methods'}
        className={`flex items-center justify-between gap-2 text-left transition-colors ${buttonClassName}`}
      >
        <span className="min-w-0 truncate">{triggerLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#9B8F79] transition-transform ${open ? 'rotate-180 text-[#F0B90B]' : ''}`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Payment methods"
          className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} top-full z-50 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-[#262626] bg-[#0d0d0d] p-3 shadow-2xl`}
        >
          <div className="flex h-11 items-center gap-2.5 rounded-xl border border-[#262626] bg-[#171717] px-3">
            <Search className="h-4 w-4 shrink-0 text-on-surface-variant" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search payment methods"
              className="min-w-0 flex-1 bg-transparent text-[14px] leading-[20px] text-on-surface placeholder:text-on-surface-variant/70 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="shrink-0 text-on-surface-variant transition-colors hover:text-on-surface"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="max-h-[340px] overflow-y-auto pr-1 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#262626] [&::-webkit-scrollbar-track]:bg-transparent">
            {showAllRow && (
              <button
                type="button"
                role="checkbox"
                aria-checked={value.length === 0}
                onClick={() => onChange([])}
                className="mt-2 flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[#171717]"
              >
                {renderCheckbox(value.length === 0)}
                <span className="text-[15px] font-semibold leading-[20px] text-on-surface">All payment methods</span>
              </button>
            )}

            <div className="mx-2 my-2 border-t border-[#262626]" aria-hidden="true" />

            {filteredItems.length === 0 ? (
              <div className="px-3 py-5 text-center text-[13px] leading-[18px] text-on-surface-variant">
                No payment methods found.
              </div>
            ) : normalizedQuery ? (
              <div className="pb-1">{filteredItems.map(renderItem)}</div>
            ) : (
              <>
                {popularItems.length > 0 && (
                  <>
                    <p className="px-2 pb-1 pt-1 text-[12px] font-medium leading-[16px] text-on-surface-variant">
                      Popular
                    </p>
                    <div className="pb-1">{popularItems.map(renderItem)}</div>
                  </>
                )}
                {otherItems.length > 0 && (
                  <>
                    <p className="px-2 pb-1 pt-2 text-[12px] font-medium leading-[16px] text-on-surface-variant">
                      More methods
                    </p>
                    <div className="pb-1">{otherItems.map(renderItem)}</div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const CURRENCY_ICON_PALETTE = [
  '#16A34A',
  '#F97316',
  '#E11D48',
  '#2563EB',
  '#9333EA',
  '#0891B2',
  '#D97706',
  '#DB2777',
  '#059669',
  '#4F46E5',
  '#DC2626',
  '#0284C7',
  '#7C3AED',
  '#65A30D',
  '#EA580C',
  '#0D9488',
];

function getCurrencyIconColor(code: string): string {
  if (code === ALL_CURRENCIES_VALUE) return '#475569';
  if (code === 'BDT') return '#16A34A';
  if (code === 'ALL') return '#DC2626';
  let hash = 0;
  for (let i = 0; i < code.length; i += 1) hash += code.charCodeAt(i) * (i + 3);
  return CURRENCY_ICON_PALETTE[hash % CURRENCY_ICON_PALETTE.length];
}

function getCurrencyIconGlyph(code: string): string {
  if (code === 'BDT') return '৳';
  if (code === 'ALL') return 'Lek';
  const symbol = getCurrencyMeta(code).symbol.trim();
  return symbol || code.slice(0, 2);
}

/** Colored circular currency badge, like the Binance P2P currency list. */
const CurrencyIcon: React.FC<{ code: string; size?: 'sm' | 'md' }> = ({ code, size = 'md' }) => {
  const boxClass = size === 'sm' ? 'h-5 w-5' : 'h-7 w-7';
  const backgroundColor = getCurrencyIconColor(code);

  if (code === ALL_CURRENCIES_VALUE) {
    return (
      <span
        aria-hidden="true"
        className={`${boxClass} flex shrink-0 items-center justify-center rounded-full text-white`}
        style={{ backgroundColor }}
      >
        <span className={`material-symbols-outlined leading-none ${size === 'sm' ? 'text-[12px]' : 'text-[16px]'}`}>
          public
        </span>
      </span>
    );
  }

  const glyph = getCurrencyIconGlyph(code);
  const glyphClass =
    size === 'sm'
      ? glyph.length <= 2
        ? 'text-[9px]'
        : 'text-[7px]'
      : glyph.length <= 1
        ? 'text-[13px]'
        : glyph.length === 2
          ? 'text-[10px]'
          : glyph.length === 3
            ? 'text-[8px]'
            : 'text-[7px]';

  return (
    <span
      aria-hidden="true"
      className={`${boxClass} flex shrink-0 items-center justify-center rounded-full font-bold leading-none text-white ${glyphClass}`}
      style={{ backgroundColor }}
    >
      {glyph}
    </span>
  );
};

interface MarketCurrencySelectProps {
  value: string;
  onChange: (value: string) => void;
  pinnedCode?: string;
  className?: string;
  buttonClassName?: string;
  align?: 'left' | 'right';
}

/** Binance-style currency picker: search box, colored badges and a full currency list. */
const MarketCurrencySelect: React.FC<MarketCurrencySelectProps> = ({
  value,
  onChange,
  pinnedCode,
  className = '',
  buttonClassName = '',
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState<React.CSSProperties>({});
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useClickOutside(containerRef, open, () => setOpen(false));

  // The trigger sits mid-screen (inside the amount box), so an absolutely
  // positioned panel would spill off the left edge. Position the menu fixed
  // and clamp it inside the viewport instead.
  const updateMenuPosition = () => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 32);
    const preferredLeft = align === 'right' ? rect.right - width : rect.left;
    const left = Math.min(Math.max(preferredLeft, 16), Math.max(16, window.innerWidth - width - 16));
    const approxHeight = 400;
    const top =
      rect.bottom + 8 + approxHeight > window.innerHeight && rect.top > approxHeight
        ? rect.top - approxHeight - 8
        : rect.bottom + 8;
    setMenuStyle({ position: 'fixed', left, top, width });
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    updateMenuPosition();
    const timer = setTimeout(() => searchInputRef.current?.focus(), 0);
    const onViewportChange = () => updateMenuPosition();
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, { capture: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, align]);

  const orderedItems = useMemo(() => {
    const alphabetical = [...MARKET_CURRENCY_ITEMS].sort((a, b) => {
      const aSentinel = a.code === ALL_CURRENCIES_VALUE;
      const bSentinel = b.code === ALL_CURRENCIES_VALUE;
      if (aSentinel) return 1;
      if (bSentinel) return -1;
      return a.label.localeCompare(b.label);
    });
    if (pinnedCode) {
      const pinnedIndex = alphabetical.findIndex((item) => item.code === pinnedCode);
      if (pinnedIndex > 0) {
        const [pinned] = alphabetical.splice(pinnedIndex, 1);
        alphabetical.unshift(pinned);
      }
    }
    return alphabetical;
  }, [pinnedCode]);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredItems = useMemo(
    () =>
      orderedItems.filter((item) => {
        if (!normalizedQuery) return true;
        return `${item.label} ${item.code} ${item.name} ${item.searchText}`.toLowerCase().includes(normalizedQuery);
      }),
    [orderedItems, normalizedQuery]
  );
  const triggerLabel = value === ALL_CURRENCIES_VALUE ? 'ALL' : value;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          if (!open) updateMenuPosition();
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Currency: ${triggerLabel}`}
        className={`flex items-center gap-1.5 text-left transition-colors ${buttonClassName}`}
      >
        <CurrencyIcon code={value} size="sm" />
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#9B8F79] transition-transform ${open ? 'rotate-180 text-[#F0B90B]' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Currencies"
          style={menuStyle}
          className="z-50 rounded-2xl border border-[#262626] bg-[#0d0d0d] p-3 shadow-2xl"
        >
          <div className="flex h-11 items-center gap-2.5 rounded-xl border border-[#262626] bg-[#171717] px-3">
            <Search className="h-4 w-4 shrink-0 text-on-surface-variant" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
              aria-label="Search currencies"
              className="min-w-0 flex-1 bg-transparent text-[14px] leading-[20px] text-on-surface placeholder:text-on-surface-variant/70 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="shrink-0 text-on-surface-variant transition-colors hover:text-on-surface"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-2 max-h-[320px] overflow-y-auto pr-1 [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#262626] [&::-webkit-scrollbar-track]:bg-transparent">
            {filteredItems.length === 0 ? (
              <div className="px-3 py-5 text-center text-[13px] leading-[18px] text-on-surface-variant">
                No currencies found.
              </div>
            ) : (
              filteredItems.map((item) => {
                const selected = item.code === value;
                const showName = item.code === ALL_CURRENCIES_VALUE || item.code === 'ALL';
                return (
                  <button
                    key={item.code}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(item.code);
                      setOpen(false);
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-[#171717]"
                  >
                    <CurrencyIcon code={item.code} size="md" />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-[15px] font-semibold leading-[20px] text-on-surface">{item.label}</span>
                      {showName && (
                        <span className="ml-2 text-[12px] leading-[16px] text-on-surface-variant">{item.name}</span>
                      )}
                    </span>
                    {selected && <Check className="h-4 w-4 shrink-0 text-on-surface" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const P2PSendView: React.FC<P2PSendViewProps> = ({
  user,
  onRefresh,
  onBackToApp,
  onOpenWallet,
  liveSignal = null,
  focusOrderId = null,
  focusOrderSeed = null,
  onClearFocusOrder,
  focusChat = false,
  onClearFocusChat,
  onOpenSupportChat,
}) => {
  const [offers, setOffers] = useState<P2POffer[]>([]);
  const [orders, setOrders] = useState<P2POrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Order history filters (mobile)
  const [orderStatusFilter, setOrderStatusFilter] = useState<'ALL' | 'PENDING' | 'COMPLETED' | 'CANCELLED'>(
    'ALL',
  );
  const [orderTypeFilter, setOrderTypeFilter] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [orderSearchQuery, setOrderSearchQuery] = useState('');

  // Market navigation & filters (Binance-style: Buy tab shows SELL offers, Sell tab shows BUY offers)
  const [activeSection, setActiveSection] = useState<P2PSection>('MARKET');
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
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [filterAmount, setFilterAmount] = useState('');
  const [filterCurrency, setFilterCurrency] = useState(() => getAccountCurrency(user.country));
  const [filterPayments, setFilterPayments] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortMode>('PRICE_ASC');

  // Post Offer panel
  const [showPostOffer, setShowPostOffer] = useState(false);
  const [offerSide, setOfferSide] = useState<'BUY' | 'SELL'>('SELL');
  const [offerCurrency, setOfferCurrency] = useState(() => getAccountCurrency(user.country));
  const walletAvailableUsdt = Number(
    (Number(user.main_balance || 0) + Number(user.bonus_balance || 0)).toFixed(2)
  );
  const [offerTotal, setOfferTotal] = useState(() => String(walletAvailableUsdt));
  const [offerMin, setOfferMin] = useState('10');
  const [offerRate, setOfferRate] = useState('130.00');
  const [offerPaymentAccounts, setOfferPaymentAccounts] = useState<OfferPaymentAccount[]>([
    { method: 'bKash', account_type: 'Personal', account_number: '', extra_details: '' },
  ]);
  const offerMethods = useMemo(() => offerPaymentAccounts.map((account) => account.method), [offerPaymentAccounts]);
  const [offerMethodsOpen, setOfferMethodsOpen] = useState(false);
  const offerMethodsRef = useRef<HTMLDivElement>(null);
  useClickOutside(offerMethodsRef, offerMethodsOpen, () => setOfferMethodsOpen(false));
  const [offerWindowMin, setOfferWindowMin] = useState<number>(15);

  const offerAccountFromSaved = (method: string): OfferPaymentAccount => {
    const saved = savedPaymentMethods.find((pm) => pm.method === method);
    return {
      method,
      account_type: 'Personal',
      account_number: saved?.account_number || '',
      extra_details: saved?.extra_details || '',
    };
  };

  const buildDefaultOfferAccounts = (): OfferPaymentAccount[] => [offerAccountFromSaved('bKash')];

  // Prefill empty account rows from the user's saved profile payment methods.
  useEffect(() => {
    if (savedPaymentMethods.length === 0) return;
    setOfferPaymentAccounts((prev) => {
      let changed = false;
      const next = prev.map((row) => {
        if (row.account_number.trim()) return row;
        const saved = savedPaymentMethods.find((pm) => pm.method === row.method);
        if (!saved) return row;
        changed = true;
        return {
          ...row,
          account_number: saved.account_number || '',
          extra_details: row.extra_details || saved.extra_details || '',
        };
      });
      return changed ? next : prev;
    });
  }, [savedPaymentMethods]);

  const toggleOfferMethod = (method: string) => {
    setOfferPaymentAccounts((prev) => {
      if (prev.some((row) => row.method === method)) {
        return prev.filter((row) => row.method !== method);
      }
      return [...prev, offerAccountFromSaved(method)];
    });
  };

  const updateOfferPaymentAccount = (
    method: string,
    patch: Partial<Pick<OfferPaymentAccount, 'account_type' | 'account_number' | 'extra_details'>>
  ) => {
    setOfferPaymentAccounts((prev) =>
      prev.map((row) => (row.method === method ? { ...row, ...patch } : row))
    );
  };
  const [offerTerms, setOfferTerms] = useState('Instant release upon confirmation.');
  const offerTermsRef = useRef<HTMLTextAreaElement>(null);
  const offerTermsWordCount = countOfferTermWords(offerTerms);
  const [postingOffer, setPostingOffer] = useState(false);

  // Auto-grow the Settlement Terms box as the user types or presses Enter.
  useEffect(() => {
    const el = offerTermsRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight + 2, 80)}px`;
  }, [offerTerms, showPostOffer]);

  // Selected offer for Trade Drawer/Modal
  const [selectedOffer, setSelectedOffer] = useState<P2POffer | null>(null);
  const [expressOpen, setExpressOpen] = useState(false);
  const [selectedTradeMethod, setSelectedTradeMethod] = useState<string>('bKash');
  const [tradeAmount, setTradeAmount] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [closingOfferId, setClosingOfferId] = useState<string | null>(null);
  // When set, the offer form doubles as an editor for this offer id.
  const [editingOfferId, setEditingOfferId] = useState<string | null>(null);

  // Active Order Room & Live Chat modal
  const [activeOrderRoom, setActiveOrderRoom] = useState<P2POrder | null>(null);
  // Freshly created order → show the "Order Created" screen first
  const [createdOrderRoomId, setCreatedOrderRoomId] = useState<string | null>(null);
  const [pendingChatOpen, setPendingChatOpen] = useState(false);
  const [p2pFeeUsd, setP2pFeeUsd] = useState<number>(0.1);
  // Live USDT→BDT rate so P2P prices can be shown in USD the same way as the rest of the app.
  const [usdtBdtRate, setUsdtBdtRate] = useState<number>(() => getCurrencyMeta('BDT').referenceRatePerUsdt);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ rate?: number }>('/api/rates/usdt-bdt')
      .then((res) => {
        const rate = Number(res?.rate);
        if (!cancelled && Number.isFinite(rate) && rate > 0) setUsdtBdtRate(rate);
      })
      .catch(() => {
        /* fall back to the reference rate */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Fiat units per 1 USD for a currency (live BDT rate, reference rate otherwise). */
  const fiatPerUsd = (cur: string) => {
    const code = String(cur || 'USD').toUpperCase();
    const perUsd = code === 'BDT' ? usdtBdtRate : getCurrencyMeta(code).referenceRatePerUsdt;
    return Number.isFinite(perUsd) && Number(perUsd) > 0 ? Number(perUsd) : 1;
  };

  /** Convert an offer's fiat-per-USDT rate into any display currency (Binance-style local price). */
  const offerPriceIn = (offer: P2POffer, displayCur?: string | null) => {
    const offerCur = String(offer.fiat_currency || 'USD').toUpperCase();
    const display = String(displayCur || offerCur).toUpperCase();
    const rate = Number(offer.rate_usd) || 0;
    if (display === offerCur) return rate;
    return (rate / fiatPerUsd(offerCur)) * fiatPerUsd(display);
  };

  /** Currency prefix for a fiat code (BDT is shown as "Tk. " like Binance). */
  const fiatSymbol = (cur: string) => {
    const code = String(cur || 'USD').toUpperCase();
    if (code === 'BDT') return 'Tk. ';
    return getCurrencyMeta(code).symbol.trim() || code;
  };

  // Account country currency is the default market currency, exactly like Binance P2P.
  const accountCurrency = getAccountCurrency(user.country);
  const autoCurrencyFallbackRef = useRef(false);

  useEffect(() => {
    autoCurrencyFallbackRef.current = false;
    setFilterCurrency(getAccountCurrency(user.country));
    setOfferCurrency(getAccountCurrency(user.country));
  }, [user.country]);

  // Helper: effective min/max USDT bounds for an offer (respecting min_limit, max_limit, and remaining available).
  const getOfferBounds = (offer: P2POffer) => {
    const effectiveMax = Math.max(0, Number(offer.available_amount));
    const rawMin = Math.max(P2P_MIN_ORDER_USDT, Number(offer.min_limit || P2P_MIN_ORDER_USDT));
    const effectiveMin = Math.min(rawMin, effectiveMax || rawMin);
    return { effectiveMin, effectiveMax };
  };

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

  // Keep the marketplace + order list fresh even when the WebSocket drops:
  // the seller must see "Releasing" the moment the buyer confirms payment.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      loadP2P().catch(() => {});
    }, 15000);
    return () => window.clearInterval(timer);
  }, []);

  // Open specific order room when navigated from top-level live notification
  useEffect(() => {
    if (!focusOrderId) return;
    setActiveSection('ORDERS');
    // A freshly accepted/created order is already in hand: open the room with
    // it immediately instead of waiting a network round trip, which otherwise
    // showed a blank P2P page (or a stale order) right after "View Order Details".
    if (focusOrderSeed && focusOrderSeed.id === focusOrderId) {
      setActiveOrderRoom(focusOrderSeed);
      setOrders((prev) =>
        prev.some((o) => o.id === focusOrderSeed.id)
          ? prev.map((o) => (o.id === focusOrderSeed.id ? focusOrderSeed : o))
          : [focusOrderSeed, ...prev],
      );
      if (focusChat) setPendingChatOpen(true);
      onClearFocusOrder?.();
      onClearFocusChat?.();
      return;
    }
    const existing = orders.find((o) => o.id === focusOrderId);
    if (existing) {
      setActiveOrderRoom(existing);
      if (focusChat) setPendingChatOpen(true);
      onClearFocusOrder?.();
      onClearFocusChat?.();
    } else {
      loadP2P()
        .then((fresh) => {
          const found = fresh?.find((o) => o.id === focusOrderId);
          if (found) {
            setActiveOrderRoom(found);
            if (focusChat) setPendingChatOpen(true);
          }
          onClearFocusOrder?.();
          onClearFocusChat?.();
        })
        .catch(() => {});
    }
  }, [focusOrderId, focusOrderSeed, orders, focusChat]);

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

  // Mobile order history: status tabs + buy/sell toggle + search
  const filteredOrders = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    return (orders ?? []).filter((ord) => {
      const amBuyer = ord.buyer_id === user.id;
      const statusGroup =
        ord.status === 'ESCROW_LOCKED' || ord.status === 'PAID' || ord.status === 'DISPUTED'
          ? 'PENDING'
          : ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER'
          ? 'COMPLETED'
          : 'CANCELLED';
      if (orderStatusFilter !== 'ALL' && statusGroup !== orderStatusFilter) return false;
      if (orderTypeFilter === 'BUY' && !amBuyer) return false;
      if (orderTypeFilter === 'SELL' && amBuyer) return false;
      if (q) {
        const merchant = (amBuyer ? ord.seller_name : ord.buyer_name) || '';
        const hay = `${ord.id} ${merchant} ${ord.payment_method} usdt`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, user.id, orderStatusFilter, orderTypeFilter, orderSearchQuery]);

  // Buy tab = makers SELLING USDT; Sell tab = makers BUYING USDT
  const targetMakerSide = tradeIntent === 'BUY' ? 'SELL' : 'BUY';

  const filteredOffers = useMemo(() => {
    const amtNum = filterAmount.trim() ? Number(filterAmount) : null;
    const list = (offers ?? []).filter((offer) => {
      if (offer.side !== targetMakerSide) return false;
      // The user's own ads live in "My P2P Ads", never in the public marketplace list.
      if (user?.id && offer.creator_id === user.id) return false;
      const offerCur = String(offer.fiat_currency || 'USD').toUpperCase();
      if (filterCurrency !== ALL_CURRENCIES_VALUE && offerCur !== filterCurrency) return false;
      const methods = parseOfferMethods(offer.payment_method);
      if (filterPayments.length > 0 && !methods.some((method) => filterPayments.includes(method))) return false;
      if (verifiedOnly && offer.creator_kyc_status !== 'VERIFIED') return false;
      if (fastWindowOnly && Number(offer.payment_window_min || 15) > 15) return false;
      if (amtNum !== null && Number.isFinite(amtNum) && amtNum > 0) {
        const { effectiveMin, effectiveMax } = getOfferBounds(offer);
        if (filterCurrency === ALL_CURRENCIES_VALUE) {
          if (amtNum < effectiveMin || amtNum > effectiveMax) return false;
        } else {
          const displayRate = offerPriceIn(offer, filterCurrency) || Number(offer.rate_usd) || 0;
          const minFiat = effectiveMin * displayRate;
          const maxFiat = effectiveMax * displayRate;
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
  }, [offers, targetMakerSide, filterCurrency, filterPayments, filterAmount, sortBy, verifiedOnly, fastWindowOnly, user?.id]);

  // Sanitize the marketplace amount search (digits + a single decimal point).
  const handleFilterAmountChange = (raw: string) => {
    const cleaned = raw.replace(/[^0-9.]/g, '');
    const dotIndex = cleaned.indexOf('.');
    setFilterAmount(
      dotIndex === -1 ? cleaned : cleaned.slice(0, dotIndex + 1) + cleaned.slice(dotIndex + 1).replace(/\./g, '')
    );
  };
  const filterAmountUnit = filterCurrency === ALL_CURRENCIES_VALUE ? 'USDT' : filterCurrency;
  const filterAmountNumber = Number(filterAmount);
  const hasAmountFilter =
    filterAmount.trim() !== '' && Number.isFinite(filterAmountNumber) && filterAmountNumber > 0;

  // Explain why an amount search has no matches and suggest the nearest acceptable amount.
  const amountSearchInsight = useMemo(() => {
    if (!hasAmountFilter) return null;
    const base = (offers ?? []).filter((offer) => {
      if (offer.side !== targetMakerSide) return false;
      if (user?.id && offer.creator_id === user.id) return false;
      if (
        filterCurrency !== ALL_CURRENCIES_VALUE &&
        String(offer.fiat_currency || 'USD').toUpperCase() !== filterCurrency
      ) {
        return false;
      }
      const methods = parseOfferMethods(offer.payment_method);
      if (filterPayments.length > 0 && !methods.some((method) => filterPayments.includes(method))) return false;
      if (verifiedOnly && offer.creator_kyc_status !== 'VERIFIED') return false;
      if (fastWindowOnly && Number(offer.payment_window_min || 15) > 15) return false;
      return true;
    });

    let minAccepted = Infinity;
    let maxAccepted = 0;
    for (const offer of base) {
      const { effectiveMin, effectiveMax } = getOfferBounds(offer);
      const multiplier =
        filterCurrency === ALL_CURRENCIES_VALUE
          ? 1
          : offerPriceIn(offer, filterCurrency) || Number(offer.rate_usd) || 0;
      const low = effectiveMin * multiplier;
      const high = effectiveMax * multiplier;
      if (low < minAccepted) minAccepted = low;
      if (high > maxAccepted) maxAccepted = high;
    }
    if (!Number.isFinite(minAccepted) || maxAccepted <= 0) {
      return {
        minAccepted: null as number | null,
        maxAccepted: null as number | null,
        suggestion: null as number | null,
        direction: null as 'low' | 'high' | null,
      };
    }
    let suggestion: number | null = null;
    let direction: 'low' | 'high' | null = null;
    if (filterAmountNumber < minAccepted) {
      suggestion = minAccepted;
      direction = 'low';
    } else if (filterAmountNumber > maxAccepted) {
      suggestion = maxAccepted;
      direction = 'high';
    }
    return { minAccepted, maxAccepted, suggestion, direction };
  }, [
    hasAmountFilter,
    offers,
    targetMakerSide,
    user?.id,
    filterCurrency,
    filterPayments,
    verifiedOnly,
    fastWindowOnly,
    filterAmountNumber,
  ]);

  const formatSearchAmount = (value: number) => {
    const rounded = Number(value.toFixed(2));
    return `${rounded.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${filterAmountUnit}`;
  };
  const applySuggestedSearchAmount = (value: number) => {
    setFilterAmount(String(Number(value.toFixed(2))));
  };

  const filterAmountRatePerUsdt =
    filterCurrency === ALL_CURRENCIES_VALUE ? 1 : fiatPerUsd(filterCurrency);
  const filterAmountUsdtApprox =
    hasAmountFilter && filterAmountRatePerUsdt > 0
      ? filterCurrency === ALL_CURRENCIES_VALUE
        ? filterAmountNumber
        : filterAmountNumber / filterAmountRatePerUsdt
      : null;
  const formatUsdtApprox = (value: number) =>
    value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // If the account's local currency has no live offers yet, fall back to every currency.
  useEffect(() => {
    if (loading || autoCurrencyFallbackRef.current) return;
    autoCurrencyFallbackRef.current = true;
    // Ignore the user's own ads (they are not shown in the marketplace).
    const list = (offers ?? []).filter((offer) => !(user?.id && offer.creator_id === user.id));
    const hasLocalSide = list.some(
      (offer) =>
        String(offer.fiat_currency || 'USD').toUpperCase() === accountCurrency && offer.side === targetMakerSide
    );
    const hasAnySide = list.some((offer) => offer.side === targetMakerSide);
    if (!hasLocalSide && hasAnySide) {
      setFilterCurrency(ALL_CURRENCIES_VALUE);
      setNotice({
        type: 'ok',
        text: `No live ${accountCurrency} offers right now — showing offers in all currencies.`,
      });
    }
  }, [loading, offers, accountCurrency, targetMakerSide, user?.id]);

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (offerPaymentAccounts.length === 0) {
      setNotice({ type: 'err', text: 'Select at least one payment method.' });
      return;
    }
    if (offerSide === 'SELL') {
      for (const account of offerPaymentAccounts) {
        const meta = getOfferPaymentFieldMeta(account.method);
        if (account.account_number.trim().length < 3) {
          setNotice({ type: 'err', text: `Enter a valid ${meta.numberTitle} for ${account.method}.` });
          return;
        }
        if (meta.detailsRequired && account.extra_details.trim().length < 3) {
          setNotice({ type: 'err', text: `Enter ${meta.detailsTitle.toLowerCase()} for ${account.method}.` });
          return;
        }
      }
    }
    if (offerTermsWordCount > OFFER_TERMS_MAX_WORDS) {
      setNotice({
        type: 'err',
        text: `Settlement terms cannot exceed ${OFFER_TERMS_MAX_WORDS} words.`,
      });
      return;
    }
    setPostingOffer(true);
    const payload = {
      side: offerSide,
      total_amount: editingOfferId ? Number(offerTotal) : walletAvailableUsdt,
      min_limit: Number(offerMin),
      rate_usd: Number(offerRate),
      fiat_currency: offerCurrency,
      payment_method: offerPaymentAccounts.map((account) => account.method).join(', '),
      payment_accounts: offerPaymentAccounts.map((account) => ({
        method: account.method,
        account_type: account.account_type,
        account_number: account.account_number.trim(),
        extra_details: account.extra_details.trim(),
      })),
      payment_window_min: offerWindowMin,
      terms: offerTerms,
    };
    try {
      if (editingOfferId) {
        await apiFetch(`/api/p2p/offers/${editingOfferId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setEditingOfferId(null);
        setShowPostOffer(false);
        setNotice({ type: 'ok', text: `Updated P2P ${offerSide} (${offerCurrency}) offer.` });
        await loadP2P();
        return;
      }
      await apiFetch('/api/p2p/offers', {
        method: 'POST',
        body: JSON.stringify(payload),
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

  // Load an existing offer into the form and switch it into edit mode.
  const startEditOffer = (offer: P2POffer) => {
    setNotice(null);
    setEditingOfferId(offer.id);
    setOfferSide(offer.side);
    setOfferCurrency(String(offer.fiat_currency || 'USD').toUpperCase());
    // Preserve the offer's actual total_amount when editing (especially important for BUY ads or partially filled ads).
    setOfferTotal(String(Number(offer.total_amount || 0)));
    setOfferMin(String(Number(offer.min_limit)));
    setOfferRate(String(Number(offer.rate_usd)));
    const parsedAccounts = parseOfferPaymentAccounts(offer).map((account) => {
      if (account.account_number.trim()) return account;
      const saved = savedPaymentMethods.find((pm) => pm.method === account.method);
      if (!saved) return account;
      return {
        ...account,
        account_number: saved.account_number || '',
        extra_details: account.extra_details || saved.extra_details || '',
      };
    });
    setOfferPaymentAccounts(parsedAccounts);
    setOfferWindowMin(Number(offer.payment_window_min || 15));
    setOfferTerms(offer.terms || '');
    setShowPostOffer(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const cancelOfferForm = () => {
    setShowPostOffer(false);
    setEditingOfferId(null);
  };

  // ── Browser / Android hardware Back & Forward support for the whole P2P flow ──
  // Every P2P step (Orders / User Center / Help sections, the post-offer form, the
  // trade modal and the live escrow order room) is mirrored into a single browser
  // history entry so Back walks the flow backwards and Forward restores it, instead
  // of leaving the P2P tab from a deep step.
  const offersRef = useRef<P2POffer[]>([]);
  const ordersRef = useRef<P2POrder[]>([]);
  offersRef.current = offers;
  ordersRef.current = orders;

  const p2pHistoryKeyRef = useRef<string | null>(null);
  const p2pHistoryDepthRef = useRef(0);
  const isPoppingP2PRef = useRef(false);
  const replaceNextP2PRef = useRef(false);

  const snapshot: P2PHistorySnapshot = {
    section: activeSection,
    post: showPostOffer,
    tradeId: selectedOffer?.id || null,
    roomId: activeOrderRoom?.id || null,
    createdRoomId: createdOrderRoomId,
  };
  const snapshotKey = p2pSnapshotKey(snapshot);
  const snapshotDepth = p2pSnapshotDepth(snapshot);

  const applyP2PSnapshot = (target: P2PHistorySnapshot) => {
    setActiveSection(target.section);
    setShowPostOffer(target.post);
    setSelectedOffer(target.tradeId ? offersRef.current.find((o) => o.id === target.tradeId) || null : null);
    setActiveOrderRoom(target.roomId ? ordersRef.current.find((o) => o.id === target.roomId) || null : null);
    setCreatedOrderRoomId(target.createdRoomId || null);
  };

  // Mirror the current P2P step into history (push when going deeper, pop when closing).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prevKey = p2pHistoryKeyRef.current;
    if (isPoppingP2PRef.current) {
      isPoppingP2PRef.current = false;
      p2pHistoryKeyRef.current = snapshotKey;
      p2pHistoryDepthRef.current = snapshotDepth;
      return;
    }
    if (prevKey === null) {
      // First render inside P2P: the tab entry already exists, so just remember the baseline.
      p2pHistoryKeyRef.current = snapshotKey;
      p2pHistoryDepthRef.current = snapshotDepth;
      return;
    }
    if (prevKey === snapshotKey) return;

    const prevDepth = p2pHistoryDepthRef.current;
    p2pHistoryKeyRef.current = snapshotKey;
    p2pHistoryDepthRef.current = snapshotDepth;
    const nextState = { ...(window.history.state || {}), nepefyP2P: snapshot };

    if (replaceNextP2PRef.current) {
      replaceNextP2PRef.current = false;
      window.history.replaceState(nextState, '', window.location.href);
      return;
    }
    if (snapshotDepth > prevDepth) {
      window.history.pushState(nextState, '', window.location.href);
    } else if (snapshotDepth < prevDepth) {
      window.history.back();
    } else {
      // Same depth but a different step (e.g. trading one offer then another).
      window.history.replaceState(nextState, '', window.location.href);
    }
  }, [snapshotKey]);

  // Restore the P2P step stored in the history entry we landed on (Back / Forward).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = (event: PopStateEvent) => {
      const state = (event.state || {}) as { nepefyP2P?: P2PHistorySnapshot };
      const target = state.nepefyP2P || P2P_BASE_SNAPSHOT;
      const key = p2pSnapshotKey(target);
      if (p2pHistoryKeyRef.current === key) return;
      p2pHistoryKeyRef.current = key;
      p2pHistoryDepthRef.current = p2pSnapshotDepth(target);
      isPoppingP2PRef.current = true;
      applyP2PSnapshot(target);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openTradeModal = (offer: P2POffer) => {
    setNotice(null);
    setSelectedOffer(offer);
    const methods = parseOfferMethods(offer.payment_method);
    setSelectedTradeMethod(methods[0] || 'bKash');
    const { effectiveMin, effectiveMax } = getOfferBounds(offer);
    const maxAffordableSell =
      offer.side === 'BUY'
        ? Math.max(0, Number((Number(user.main_balance || 0) - p2pFeeUsd).toFixed(2)))
        : effectiveMax;
    const capMax = offer.side === 'BUY' ? Math.min(effectiveMax, maxAffordableSell || effectiveMax) : effectiveMax;
    let defaultAmt = Math.min(effectiveMin, capMax || effectiveMax);
    if (filterAmount.trim() && Number(filterAmount) > 0) {
      const displayRate =
        filterCurrency === ALL_CURRENCIES_VALUE ? 1 : offerPriceIn(offer, filterCurrency);
      const convertedUsdt = Number(filterAmount) / Math.max(displayRate, 0.0001);
      if (convertedUsdt >= effectiveMin) {
        defaultAmt = Math.min(convertedUsdt, capMax || effectiveMax);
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
        // Replace the trade-modal history entry with the order-room entry so Back from
        // the live room returns to the marketplace instead of re-opening the buy modal.
        replaceNextP2PRef.current = true;
        setCreatedOrderRoomId(res.order.id);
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
      className={`p2p-dark-theme space-y-4 ${
        activeSection === 'MARKET'
          ? 'max-lg:-mx-3.5 sm:max-lg:-mx-6 max-lg:-mt-3.5 max-lg:min-h-[100svh] max-lg:bg-[#000000] max-lg:pb-5'
          : ''
      }`}
    >
      <header className="hidden lg:flex items-center justify-between gap-4 rounded-xl border border-outline-variant bg-surface-container-low px-5 py-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-[24px] leading-[30px] font-bold tracking-[-0.02em] text-on-surface">
              P2P Trading
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container px-2.5 py-0.5 text-[10px] leading-none font-semibold tracking-[0.02em] text-primary">
              <ShieldCheck className="h-3 w-3" />
              Zero Fees
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-outline-variant bg-surface-container px-2.5 py-0.5 text-[10px] leading-none font-semibold tracking-[0.02em] text-secondary">
              <ShieldCheck className="h-3 w-3" />
              Escrow Protected
            </span>
          </div>
          <p className="max-w-2xl text-xs leading-5 text-on-surface-variant">
            Buy and sell USDT directly with verified local merchants using zero trading fees and automated escrow.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] leading-4 text-outline">
            {['Verified local merchants', 'Automated escrow lock', 'Instant USDT release'].map((item) => (
              <span key={item} className="inline-flex items-center gap-1">
                <Check className="h-3 w-3 text-secondary" />
                {item}
              </span>
            ))}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setExpressOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
          >
            <Zap className="h-4 w-4" />
            <span>P2P Express</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('ORDERS')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
          >
            <FileText className="h-4 w-4 text-primary" />
            <span>P2P Orders ({(orders ?? []).length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('USER_CENTER')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3.5 py-2 text-xs font-semibold text-on-surface transition-colors hover:bg-surface-container-high"
          >
            <UserCheck className="h-4 w-4 text-on-surface-variant" />
            <span>User Center</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (showPostOffer) {
                cancelOfferForm();
              } else {
                setEditingOfferId(null);
                setOfferTotal(String(walletAvailableUsdt));
                setOfferPaymentAccounts(buildDefaultOfferAccounts());
                setShowPostOffer(true);
              }
              setNotice(null);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-container px-4 py-2 text-xs font-semibold text-on-primary-fixed transition-colors hover:bg-primary-fixed-dim"
          >
            {showPostOffer ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>{showPostOffer ? 'Close Form' : 'Post New Ad'}</span>
          </button>
        </div>
      </header>

      {activeSection === 'MARKET' ? (
        <div className="lg:hidden bg-surface px-4 pt-2 text-on-surface space-y-3">
          {/* Buy/Sell pill + quick actions */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 rounded-full border border-outline-variant/60 bg-surface-container-low p-1">
              <button
                type="button"
                onClick={() => setTradeIntent('BUY')}
                className={`h-8 rounded-full px-5 text-[13px] leading-[18px] font-semibold transition-all active:scale-[0.98] ${
                  tradeIntent === 'BUY'
                    ? 'bg-[#00C77E] text-white shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Buy
              </button>
              <button
                type="button"
                onClick={() => setTradeIntent('SELL')}
                className={`h-8 rounded-full px-5 text-[13px] leading-[18px] font-semibold transition-all active:scale-[0.98] ${
                  tradeIntent === 'SELL'
                    ? 'bg-[#FF3B3B] text-white shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                Sell
              </button>
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setActiveSection('USER_CENTER')}
                aria-label="P2P wallet and my ads"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-variant transition-transform active:scale-95 hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[22px] leading-none">account_balance_wallet</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('ORDERS')}
                aria-label={`Order History${activeOrdersCount ? `, ${activeOrdersCount} active` : ''}`}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-variant transition-transform active:scale-95 hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[22px] leading-none">receipt_long</span>
                {activeOrdersCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary-container" />
                )}
              </button>
              <div className="relative" ref={mobileMoreMenuRef}>
                <button
                  type="button"
                  onClick={() => setMobileMoreMenuOpen((open) => !open)}
                  aria-label="More P2P actions"
                  aria-expanded={mobileMoreMenuOpen}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-on-surface-variant transition-transform active:scale-95 hover:text-on-surface"
                >
                  <span className="material-symbols-outlined text-[22px] leading-none">more_horiz</span>
                </button>
                {mobileMoreMenuOpen && (
                  <div className="absolute right-0 top-full z-40 mt-2 w-52 overflow-hidden rounded-xl border border-outline-variant/60 bg-surface-container py-1 shadow-xl">
                    {[
                      { label: 'Post New Offer', action: () => { setEditingOfferId(null); setOfferTotal(String(walletAvailableUsdt)); setOfferPaymentAccounts(buildDefaultOfferAccounts()); setShowPostOffer(true); setActiveSection('MARKET'); } },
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
                        className="w-full px-3.5 py-2.5 text-left text-sm text-on-surface-variant hover:bg-surface-high hover:text-on-surface"
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Transaction amount + currency, payment methods, filters */}
          <div className="flex items-stretch gap-2">
            <div className="flex h-11 min-w-0 flex-1 items-center rounded-lg border border-outline-variant/60 bg-surface-container-low pl-3 pr-1.5">
              <input
                type="text"
                inputMode="decimal"
                value={filterAmount}
                onChange={(event) => handleFilterAmountChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                  if (event.key === 'Escape') setFilterAmount('');
                }}
                placeholder="Search amount"
                aria-label="Search offers by transaction amount"
                className="min-w-0 flex-1 bg-transparent text-[13px] leading-[18px] text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none"
              />
              {hasAmountFilter && (
                <button
                  type="button"
                  onClick={() => setFilterAmount('')}
                  aria-label="Clear amount search"
                  className="ml-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
              <span aria-hidden="true" className="mx-1.5 h-[22px] w-px shrink-0 bg-outline-variant/50" />
              <MarketCurrencySelect
                value={filterCurrency}
                onChange={setFilterCurrency}
                pinnedCode={accountCurrency}
                align="right"
                className="shrink-0"
                buttonClassName="h-9 shrink-0 rounded-md px-1 text-[13px] leading-[18px] font-semibold text-on-surface"
              />
            </div>

            <PaymentMethodMultiSelect
              value={filterPayments}
              onChange={setFilterPayments}
              align="right"
              className="min-w-0 flex-1"
              buttonClassName="h-11 w-full min-w-0 rounded-lg border border-outline-variant/60 bg-surface-container-low px-3 text-[13px] leading-[18px] font-semibold text-on-surface"
            />

          </div>

          <p className="flex items-start gap-1.5 text-[11px] leading-4 text-on-surface-variant">
            <span className="material-symbols-outlined mt-px text-[13px] leading-none text-primary">search</span>
            {hasAmountFilter ? (
              <span>
                Searching offers that accept{' '}
                <span className="font-semibold text-on-surface">
                  {filterAmount} {filterAmountUnit}
                </span>
                {filterCurrency !== ALL_CURRENCIES_VALUE && filterAmountUsdtApprox !== null && (
                  <>
                    {' '}(≈ {formatUsdtApprox(filterAmountUsdtApprox)} USDT at {filterAmountRatePerUsdt.toLocaleString('en-US', { maximumFractionDigits: 2 })} {filterAmountUnit}/USDT)
                  </>
                )}{' '}
                — {filteredOffers.length} match{filteredOffers.length === 1 ? '' : 'es'}
              </span>
            ) : (
              <span>
                Searches the transaction amount in {filterAmountUnit} and matches offers whose Min–Available limit range
                accepts it.
              </span>
            )}
          </p>

          {showMobileAdvancedFilters && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-outline-variant/40 bg-surface-container-low p-2.5">
              <SelectDropdown
                value={sortBy}
                onChange={(value) => setSortBy(value)}
                options={[...SORT_OPTIONS]}
                className="min-w-0 flex-1"
                buttonClassName="h-9 w-full min-w-0 rounded-md border border-outline-variant/50 bg-surface-container px-3 text-sm text-on-surface"
              />
              <button
                type="button"
                onClick={() => setFastWindowOnly((value) => !value)}
                aria-pressed={fastWindowOnly}
                className={`flex h-9 shrink-0 items-center gap-1 rounded-md border px-3 text-[11px] font-medium ${
                  fastWindowOnly
                    ? 'border-primary-container text-primary'
                    : 'border-outline-variant/50 text-on-surface-variant'
                }`}
              >
                <span className="material-symbols-outlined text-[13px] leading-none text-primary">bolt</span>
                <span>Fast (≤15m)</span>
              </button>
              <button
                type="button"
                onClick={() => setVerifiedOnly((value) => !value)}
                aria-pressed={verifiedOnly}
                className={`flex h-9 shrink-0 items-center gap-1 rounded-md border px-3 text-[11px] font-medium ${
                  verifiedOnly
                    ? 'border-primary-container text-primary'
                    : 'border-outline-variant/50 text-on-surface-variant'
                }`}
              >
                <span
                  className="material-symbols-outlined text-[13px] leading-none text-primary-container"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  verified_user
                </span>
                <span>Verified</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterAmount('');
                  setFilterCurrency(accountCurrency);
                  setFilterPayments([]);
                  setSortBy('PRICE_ASC');
                  setFastWindowOnly(false);
                  setVerifiedOnly(false);
                  setShowMobileAdvancedFilters(false);
                }}
                className="h-9 shrink-0 rounded-md border border-outline-variant/50 bg-surface-container px-3 text-xs font-medium text-on-surface-variant"
              >
                Reset
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="lg:hidden flex items-center justify-between border-b border-[#262626] pb-2">
          <button
            type="button"
            onClick={() => setActiveSection('MARKET')}
            className="inline-flex min-h-10 items-center gap-2 text-sm font-medium text-[#D3C5AC]"
          >
            <ArrowLeft className="h-4 w-4" />
            P2P Trading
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
              <h2 className="text-base font-semibold text-[#E2E2EA]">
                {editingOfferId ? 'Edit P2P Offer' : 'Post New P2P Offer'}
              </h2>
              <p className="text-xs text-[#9B8F79]">
                {editingOfferId ? (
                  'Update your live Buy or Sell USDT advertisement · Total Available is synced automatically from your wallet balance'
                ) : (
                  <>Publish a Buy or Sell USDT offer to the live marketplace · Escrow fee ${formatUsd(p2pFeeUsd)} per filled order</>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={cancelOfferForm}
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
                  const liveRate = fiatPerUsd(val);
                  setOfferRate(String(Number(liveRate.toFixed(val === 'BDT' ? 2 : getCurrencyMeta(val).decimals))));
                }}
                options={CURRENCY_POST_OPTIONS}
                searchable
                searchPlaceholder="Search currency or country..."
                align="right"
                wideMenu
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
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-[#D3C5AC]">Total Available (USDT)</label>
                <span className="text-[10px] font-semibold text-[#3FE397]">Wallet Balance</span>
              </div>
              <input
                type="number"
                readOnly
                value={editingOfferId ? offerTotal : walletAvailableUsdt}
                aria-label="Total Available (USDT) synced from wallet balance"
                className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#0f0f0f] border border-[#262626] text-[#E2E2EA] rounded-lg cursor-not-allowed opacity-90 focus:outline-none"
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
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Payment Window</label>
              <SelectDropdown
                value={offerWindowMin}
                onChange={(val) => setOfferWindowMin(val)}
                options={WINDOW_OPTIONS}
                buttonClassName="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] text-[#E2E2EA]"
              />
            </div>

            <div className="col-span-2 xl:col-span-1">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-[#D3C5AC]">Payment Methods</label>
                <span className="text-[11px] font-semibold text-[#F0B90B] whitespace-nowrap">
                  {offerPaymentAccounts.length} selected · add multiple
                </span>
              </div>
              <div className="relative" ref={offerMethodsRef}>
                <button
                  type="button"
                  onClick={() => setOfferMethodsOpen((prev) => !prev)}
                  aria-expanded={offerMethodsOpen}
                  aria-haspopup="listbox"
                  className="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] text-[#E2E2EA] flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {offerPaymentAccounts.length === 0 ? (
                      <span className="text-[#9B8F79]">Select payment methods</span>
                    ) : (
                      <>
                        <span className="flex items-center gap-1 shrink-0">
                          {offerPaymentAccounts.slice(0, 4).map((acc) => (
                            <span
                              key={acc.method}
                              className="w-[3px] h-3 rounded-full"
                              style={{ backgroundColor: PAYMENT_ACCENT_COLOR[acc.method] || '#9B8F79' }}
                              aria-hidden="true"
                            />
                          ))}
                        </span>
                        <span className="truncate font-medium">{offerPaymentAccounts.map((acc) => acc.method).join(', ')}</span>
                      </>
                    )}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-[#9B8F79] shrink-0 transition-transform ${
                      offerMethodsOpen ? 'rotate-180 text-[#F0B90B]' : ''
                    }`}
                  />
                </button>

                {offerMethodsOpen && (
                  <div className="absolute left-0 top-full mt-1.5 w-full bg-[#0a0a0a] border border-[#262626] rounded-lg shadow-2xl z-50 overflow-hidden">
                    <div className="py-1 max-h-64 overflow-y-auto" role="listbox" aria-multiselectable="true">
                      {AVAILABLE_PAYMENT_METHODS.map((method) => {
                        const selected = offerMethods.includes(method);
                        const dotColor = PAYMENT_ACCENT_COLOR[method] || '#9B8F79';
                        return (
                          <button
                            key={method}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => toggleOfferMethod(method)}
                            className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs transition-colors hover:bg-[#171717]"
                          >
                            <span
                              aria-hidden="true"
                              className={`flex h-[16px] w-[16px] shrink-0 items-center justify-center rounded-[4px] border transition-colors ${
                                selected
                                  ? 'border-[#F0B90B] bg-[#F0B90B] text-[#000000]'
                                  : 'border-[#4A4D55] bg-transparent text-transparent'
                              }`}
                            >
                              <Check className="h-3 w-3" strokeWidth={3.5} />
                            </span>
                            <span
                              className="w-[3px] h-3 rounded-full shrink-0"
                              style={{ backgroundColor: dotColor }}
                              aria-hidden="true"
                            />
                            <span
                              className={`flex-1 truncate font-medium ${
                                selected ? 'text-[#F0B90B]' : 'text-[#E2E2EA]'
                              }`}
                            >
                              {method}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="col-span-2 xl:col-span-2">
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-[#D3C5AC]">Settlement Terms</label>
                <span
                  className={`text-[11px] font-mono-tabular ${
                    offerTermsWordCount >= OFFER_TERMS_MAX_WORDS ? 'text-[#F0B90B] font-semibold' : 'text-[#9B8F79]'
                  }`}
                >
                  {offerTermsWordCount} / {OFFER_TERMS_MAX_WORDS} words
                </span>
              </div>
              <textarea
                ref={offerTermsRef}
                rows={3}
                value={offerTerms}
                onChange={(e) =>
                  setOfferTerms(limitOfferTermsWords(e.target.value, OFFER_TERMS_MAX_WORDS))
                }
                placeholder="Write your settlement terms and conditions (up to 1000 words)..."
                className="w-full min-h-[80px] px-3 py-2 text-xs leading-relaxed bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B] resize-none overflow-hidden"
              />
            </div>

            {offerPaymentAccounts.length > 0 && (
              <div className="col-span-2 xl:col-span-3 grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
                {offerPaymentAccounts.map((account) => {
                  const meta = getOfferPaymentFieldMeta(account.method);
                  const dotColor = PAYMENT_ACCENT_COLOR[account.method] || '#9B8F79';
                  return (
                    <div
                      key={account.method}
                      className="rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E2E2EA]">
                          <span
                            className="w-[3px] h-3 rounded-full shrink-0"
                            style={{ backgroundColor: dotColor }}
                            aria-hidden="true"
                          />
                          {account.method}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleOfferMethod(account.method)}
                          aria-label={`Remove ${account.method}`}
                          className="p-1 -mr-1 text-[#9B8F79] hover:text-[#ff3b3b] rounded transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-[#9B8F79] mb-1">
                            Account Type
                          </label>
                          <SelectDropdown
                            value={account.account_type}
                            onChange={(val) =>
                              updateOfferPaymentAccount(account.method, { account_type: val })
                            }
                            options={OFFER_ACCOUNT_TYPE_OPTIONS.map((opt) => ({
                              value: opt.value,
                              label: opt.label,
                            }))}
                            buttonClassName="w-full h-8 px-2.5 text-xs bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] text-[#E2E2EA]"
                            menuClassName="w-full"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#9B8F79] mb-1">
                            {meta.numberTitle}
                          </label>
                          <input
                            type="text"
                            required={offerSide === 'SELL'}
                            value={account.account_number}
                            onChange={(e) =>
                              updateOfferPaymentAccount(account.method, { account_number: e.target.value })
                            }
                            placeholder={meta.numberPlaceholder}
                            className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                          />
                        </div>
                        {meta.showDetails && (
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-medium text-[#9B8F79] mb-1">
                              {meta.detailsTitle}
                            </label>
                            <input
                              type="text"
                              required={offerSide === 'SELL' && meta.detailsRequired}
                              value={account.extra_details}
                              onChange={(e) =>
                                updateOfferPaymentAccount(account.method, { extra_details: e.target.value })
                              }
                              placeholder={meta.detailsPlaceholder}
                              className="w-full h-8 px-2.5 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="col-span-2 xl:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs text-[#9B8F79]">
                Selected channels:{' '}
                <strong className="text-[#E2E2EA]">
                  {offerPaymentAccounts
                    .map((account) =>
                      account.account_number.trim()
                        ? `${account.method} (${account.account_number.trim()})`
                        : account.method
                    )
                    .join(', ') || 'None'}
                </strong>
              </span>
              <button
                type="submit"
                disabled={postingOffer}
                className="px-6 h-9 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
              >
                {postingOffer ? (
                  <LoadingBars />
                ) : editingOfferId ? (
                  'Update Offer'
                ) : (
                  'Publish Offer'
                )}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Sub-Navigation Bar (P2P Market | Right Utility Controls) */}
      <div
        className={`${
          activeSection === 'MARKET' ? 'hidden' : 'flex'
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
            P2P Trading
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
                    setEditingOfferId(null);
                    setOfferPaymentAccounts(buildDefaultOfferAccounts());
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
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* LEFT 8 COLS: FILTERS, OFFER BOOK & HOW IT WORKS */}
          <div className="flex min-w-0 flex-col gap-6 lg:col-span-9">
          {/* Filter & Controls Card */}
          <section className="hidden flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-low p-5 lg:flex">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant/60 pb-4">
              <div className="flex flex-wrap items-center gap-4">
                {/* Buy / Sell Toggle */}
                <div className="inline-flex rounded-lg border border-outline-variant bg-surface-lowest p-1">
                  <button
                    type="button"
                    onClick={() => setTradeIntent('BUY')}
                    className={`rounded-md px-6 py-2 text-sm font-semibold transition-colors ${
                      tradeIntent === 'BUY'
                        ? 'bg-secondary-container text-on-secondary-container'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Buy
                  </button>
                  <button
                    type="button"
                    onClick={() => setTradeIntent('SELL')}
                    className={`rounded-md px-6 py-2 text-sm font-semibold transition-colors ${
                      tradeIntent === 'SELL'
                        ? 'bg-error-container text-on-error-container'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    Sell
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFastWindowOnly((value) => !value)}
                  aria-pressed={fastWindowOnly}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    fastWindowOnly
                      ? 'border-primary-container bg-primary-container/10 text-primary'
                      : 'border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>Fast (≤15m)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setVerifiedOnly((value) => !value)}
                  aria-pressed={verifiedOnly}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    verifiedOnly
                      ? 'border-primary-container bg-primary-container/10 text-primary'
                      : 'border-outline-variant bg-surface-container text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <BadgeCheck className="h-3.5 w-3.5" />
                  <span>Verified only</span>
                </button>
                <button
                  type="button"
                  onClick={() => loadP2P(true)}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant bg-surface-container px-3 py-1.5 text-xs font-medium text-on-surface-variant transition-colors hover:text-primary"
                >
                  <RotateCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
                </button>
              </div>
            </div>

            {/* Search & Dropdown Filters */}
            <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-12">
              <div className="relative flex items-center sm:col-span-4">
                <Search className="pointer-events-none absolute left-3 h-[18px] w-[18px] text-on-surface-variant" />
                <input
                  type="text"
                  inputMode="decimal"
                  value={filterAmount}
                  onChange={(e) => handleFilterAmountChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setFilterAmount('');
                  }}
                  placeholder={`Search amount in ${filterAmountUnit}`}
                  aria-label="Search offers by transaction amount"
                  className="w-full rounded-lg border border-outline-variant bg-surface-lowest py-2.5 pl-9 pr-16 text-sm font-mono-tabular text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
                />
                {hasAmountFilter ? (
                  <button
                    type="button"
                    onClick={() => setFilterAmount('')}
                    aria-label="Clear amount search"
                    className="absolute right-2 inline-flex h-7 w-7 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="pointer-events-none absolute right-3 text-xs font-semibold text-primary">
                    {filterAmountUnit}
                  </span>
                )}
              </div>

              <MarketCurrencySelect
                value={filterCurrency}
                onChange={setFilterCurrency}
                pinnedCode={accountCurrency}
                align="left"
                className="min-w-0 sm:col-span-2"
                buttonClassName="w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2.5 text-xs font-medium text-on-surface hover:border-primary/60"
              />

              <PaymentMethodMultiSelect
                value={filterPayments}
                onChange={setFilterPayments}
                className="min-w-0 sm:col-span-3"
                buttonClassName="w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2.5 text-xs font-medium text-on-surface hover:border-primary/60"
              />

              <SelectDropdown
                value={sortBy}
                onChange={(val) => setSortBy(val)}
                options={[...SORT_OPTIONS]}
                className="min-w-0 sm:col-span-3"
                buttonClassName="w-full rounded-lg border border-outline-variant bg-surface-lowest px-3 py-2.5 text-xs font-medium text-on-surface hover:border-primary/60"
              />
            </div>

            <p className="flex items-start gap-1.5 text-[11px] leading-4 text-on-surface-variant">
              <Search className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              {hasAmountFilter ? (
                <span>
                  Matching offers that accept{' '}
                  <span className="font-semibold text-on-surface">
                    {filterAmount} {filterAmountUnit}
                  </span>
                  {filterCurrency !== ALL_CURRENCIES_VALUE && filterAmountUsdtApprox !== null && (
                    <>
                      {' '}
                      (≈ {formatUsdtApprox(filterAmountUsdtApprox)} USDT at{' '}
                      {filterAmountRatePerUsdt.toLocaleString('en-US', { maximumFractionDigits: 2 })}{' '}
                      {filterAmountUnit}/USDT)
                    </>
                  )}{' '}
                  within each offer&apos;s Min–Available limit — {filteredOffers.length} match
                  {filteredOffers.length === 1 ? '' : 'es'}.
                </span>
              ) : (
                <span>
                  Search by transaction amount in {filterAmountUnit}: each offer&apos;s limit range (Min limit × live
                  rate up to Available balance × live rate) is checked against the amount you enter.
                </span>
              )}
            </p>
          </section>

          {/* Merchant offer cards (< 1024px) */}
          <div className="lg:hidden flex flex-col gap-3 px-4 pb-6">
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
                    <div className="rounded-xl border border-outline-variant/40 bg-surface-container-low p-8 text-center space-y-3">
                      <div className="text-sm font-medium text-on-surface">
                        {hasAmountFilter
                          ? `No ${tradeIntent === 'BUY' ? 'Sell' : 'Buy'} offers accept ${filterAmount} ${filterAmountUnit} right now`
                          : filterCurrency !== ALL_CURRENCIES_VALUE
                            ? `No ${tradeIntent === 'BUY' ? 'Sell' : 'Buy'} offers in ${filterCurrency} right now`
                            : `No matching ${tradeIntent === 'BUY' ? 'Sell' : 'Buy'} offers found`}
                      </div>
                      <p className="text-xs text-on-surface-variant">
                        Adjust your amount, payment or verified filter, switch Buy/Sell, or post a new P2P offer.
                      </p>
                      {amountSearchInsight?.suggestion != null && amountSearchInsight.direction && (
                        <p className="text-xs font-medium text-on-surface-variant">
                          {amountSearchInsight.direction === 'low'
                            ? `Lowest limit among live offers is ${formatSearchAmount(amountSearchInsight.suggestion)}.`
                            : `Highest limit among live offers is ${formatSearchAmount(amountSearchInsight.suggestion)}.`}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {amountSearchInsight?.suggestion != null && (
                          <button
                            type="button"
                            onClick={() => applySuggestedSearchAmount(amountSearchInsight.suggestion!)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary-container px-3 text-[12px] font-semibold text-on-primary-fixed transition-transform active:scale-95"
                          >
                            <span className="material-symbols-outlined text-[15px] leading-none">search</span>
                            Search {formatSearchAmount(amountSearchInsight.suggestion)}
                          </button>
                        )}
                        {hasAmountFilter && (
                          <button
                            type="button"
                            onClick={() => setFilterAmount('')}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary-container px-3 text-[12px] font-semibold text-primary transition-transform active:scale-95"
                          >
                            <X className="h-3.5 w-3.5" />
                            Clear amount search
                          </button>
                        )}
                      </div>
                      {filterCurrency !== ALL_CURRENCIES_VALUE && (
                        <button
                          type="button"
                          onClick={() => setFilterCurrency(ALL_CURRENCIES_VALUE)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary-container px-3 text-[12px] font-semibold text-primary transition-transform active:scale-95"
                        >
                          <span className="material-symbols-outlined text-[15px] leading-none">public</span>
                          Show all currencies
                        </button>
                      )}
                    </div>
                  );
                }

                return mobileFiltered.map((offer) => {
                  const isMine = offer.creator_id === user.id;
                  const totalOrders = Number(offer.creator_orders_count || 0);
                  const disputedOrders = Number(offer.creator_disputed_count || 0);
                  const ratingPct =
                    totalOrders > 0
                      ? Math.max(0, ((totalOrders - disputedOrders) / totalOrders) * 100).toFixed(1)
                      : '100.0';
                  const ratingScore = ratingScoreFromPct(ratingPct);
                  const { effectiveMin, effectiveMax } = getOfferBounds(offer);
                  const initial = (offer.creator_name || 'U').trim().charAt(0).toUpperCase();
                  const cur = String(offer.fiat_currency || 'USD').toUpperCase();
                  const methods = parseOfferMethods(offer.payment_method);
                  // Price/limit are shown in the selected market currency (defaults to the account country fiat).
                  const priceCur = filterCurrency !== ALL_CURRENCIES_VALUE ? filterCurrency : cur;
                  const pricePerUsdt = offerPriceIn(offer, priceCur);
                  const priceSymbol = fiatSymbol(priceCur);

                  return (
                    <article
                      key={`mob-offer-${offer.id}`}
                      onClick={isMine ? () => startEditOffer(offer) : undefined}
                      className={`rounded-xl border border-outline-variant/60 bg-surface-container-low p-4 space-y-3${
                        isMine ? ' cursor-pointer transition-colors active:bg-surface-container' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary-container/20 text-[11px] font-bold text-primary">
                            {initial}
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#0d0d0d] ${
                                offer.creator_online ? 'bg-secondary' : 'bg-[#4A4D55]'
                              }`}
                              aria-label={offer.creator_online ? 'Online' : 'Offline'}
                              title={offer.creator_online ? 'Online' : 'Offline'}
                            />
                          </div>
                          <span className="truncate text-[16px] leading-[22px] font-semibold text-on-surface">
                            {offer.creator_name}
                          </span>
                          {offer.creator_kyc_status === 'VERIFIED' && (
                            <span
                              className="material-symbols-outlined shrink-0 text-[16px] leading-none text-primary-container"
                              style={{ fontVariationSettings: "'FILL' 1" }}
                            >
                              verified
                            </span>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <div className="flex items-center gap-1 text-[12px] leading-[16px] text-on-surface-variant tabular-nums">
                            <span>{totalOrders.toLocaleString('en-US')} trades</span>
                            <span className="mx-0.5 text-outline-variant">|</span>
                            <span
                              className="inline-flex items-center gap-0.5 font-semibold text-primary"
                              title={`Rating ${ratingScore} / 5 · ${ratingPct}% positive feedback`}
                            >
                              <Star className="h-3 w-3 fill-primary-container text-primary-container" />
                              {ratingScore}
                            </span>
                            <span className="mx-0.5 text-outline-variant">|</span>
                            <span>{ratingPct}%</span>
                          </div>
                          <span className="inline-flex items-center gap-1 rounded bg-secondary/10 px-2 py-0.5 text-[11px] leading-[14px] font-medium text-secondary">
                            <span className="material-symbols-outlined text-[13px] leading-none">schedule</span>
                            {Number(offer.payment_window_min || 15)}m
                          </span>
                        </div>
                      </div>

                      <div className="flex items-end justify-between gap-3">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex items-baseline gap-1">
                            <span className="text-[24px] leading-[32px] font-bold text-on-surface tabular-nums">
                              {priceSymbol}
                              {formatFiatRate(pricePerUsdt, priceCur)}
                            </span>
                          </div>
                          <div className="space-y-0.5 text-[12px] leading-[16px]">
                            <div className="flex items-center gap-2">
                              <span className="w-14 shrink-0 text-on-surface-variant">Available</span>
                              <span className="font-medium text-on-surface tabular-nums">
                                {formatUsd(offer.available_amount)} USDT
                              </span>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span className="text-on-surface-variant">Min</span>
                                <span className="font-medium text-on-surface tabular-nums">
                                  {formatUsd(effectiveMin)} USDT
                                </span>
                                <span className="text-[11px] text-primary/90 tabular-nums">
                                  ({priceSymbol}
                                  {formatFiatRate(effectiveMin * pricePerUsdt, priceCur)} {priceCur})
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>

                        {isMine ? (
                          <button
                            type="button"
                            disabled={closingOfferId === offer.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCloseOffer(offer.id);
                            }}
                            className="h-10 shrink-0 rounded-lg bg-surface-high px-5 text-[14px] leading-[20px] font-semibold text-on-surface transition-transform active:scale-95"
                          >
                            {closingOfferId === offer.id ? 'Closing...' : 'Close'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openTradeModal(offer)}
                            className={`h-10 shrink-0 rounded-lg px-5 text-[14px] leading-[20px] font-semibold transition-transform active:scale-95 ${
                              tradeIntent === 'BUY'
                                ? 'bg-secondary-container text-on-secondary-container hover:opacity-90'
                                : 'bg-tertiary-container text-on-tertiary-container hover:opacity-90'
                            }`}
                          >
                            {tradeIntent === 'BUY' ? 'Buy' : 'Sell'} USDT
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 border-t border-outline-variant/30 pt-1">
                        {methods.slice(0, 3).map((method) => (
                          <span
                            key={method}
                            className="inline-flex items-center gap-1.5 rounded bg-surface-container px-2 py-0.5 text-[11px] leading-[14px] font-medium text-on-surface-variant"
                          >
                            <span
                              className="h-2.5 w-1 rounded-full"
                              style={{ backgroundColor: PAYMENT_ACCENT_COLOR[method] || '#9B8F79' }}
                            />
                            {method}
                          </span>
                        ))}
                      </div>
                    </article>
                  );
                });
              })()
            )}
          </div>

          {/* 5-Column P2P Offer Table (Desktop >= 1024px) */}
          <section className="hidden overflow-hidden rounded-xl border border-outline-variant bg-surface-container-low lg:block">
            <div className="flex items-center justify-between gap-4 border-b border-outline-variant px-6 py-4">
              <h2 className="text-lg leading-6 font-semibold text-on-surface">Verified P2P Offers</h2>
              <span className="font-mono-tabular text-xs font-medium text-on-surface-variant">
                {filteredOffers.length} Merchant{filteredOffers.length === 1 ? '' : 's'} Online
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-outline-variant/60 bg-surface-container/60">
                    <th className="px-6 py-3 text-xs font-medium text-on-surface-variant">Advertiser</th>
                    <th className="px-4 py-3 text-xs font-medium text-on-surface-variant">Price</th>
                    <th className="px-4 py-3 text-xs font-medium text-on-surface-variant">Available / Limit</th>
                    <th className="px-4 py-3 text-xs font-medium text-on-surface-variant">Payment</th>
                    <th className="px-6 py-3 text-right text-xs font-medium text-on-surface-variant">Trade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/40">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-10 text-center text-xs text-outline">
                        Loading live P2P marketplace offers...
                      </td>
                    </tr>
                  ) : filteredOffers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="space-y-2 px-5 py-12 text-center">
                        <div className="text-sm font-medium text-on-surface">
                          {hasAmountFilter
                            ? `No offers accept ${filterAmount} ${filterAmountUnit} right now`
                            : `No matching ${tradeIntent === 'BUY' ? 'Sell' : 'Buy'} offers found`}
                        </div>
                        <p className="text-xs text-outline">
                          Adjust your amount or payment filter, switch Buy/Sell, or post a new P2P offer.
                        </p>
                        {amountSearchInsight?.suggestion != null && amountSearchInsight.direction && (
                          <p className="text-xs font-medium text-on-surface-variant">
                            {amountSearchInsight.direction === 'low'
                              ? `Lowest limit among live offers is ${formatSearchAmount(amountSearchInsight.suggestion)}.`
                              : `Highest limit among live offers is ${formatSearchAmount(amountSearchInsight.suggestion)}.`}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          {amountSearchInsight?.suggestion != null && (
                            <button
                              type="button"
                              onClick={() => applySuggestedSearchAmount(amountSearchInsight.suggestion!)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-container px-3 py-1.5 text-xs font-semibold text-on-primary-fixed transition-opacity hover:opacity-90"
                            >
                              <span className="material-symbols-outlined text-[15px] leading-none">search</span>
                              Search {formatSearchAmount(amountSearchInsight.suggestion)}
                            </button>
                          )}
                          {hasAmountFilter && (
                            <button
                              type="button"
                              onClick={() => setFilterAmount('')}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-primary-container px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary-container/10"
                            >
                              <X className="h-3.5 w-3.5" />
                              Clear amount search
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredOffers.map((offer) => {
                      const isMine = offer.creator_id === user.id;
                      const totalOrders = Number(offer.creator_orders_count || 0);
                      const disputedOrders = Number(offer.creator_disputed_count || 0);
                      const ratingPct =
                        totalOrders > 0
                          ? Math.max(0, ((totalOrders - disputedOrders) / totalOrders) * 100).toFixed(2)
                          : '100.00';
                      const ratingScore = ratingScoreFromPct(ratingPct);
                      const paymentWindowMin = Number(offer.payment_window_min || 15);
                      const { effectiveMin } = getOfferBounds(offer);
                      const initial = (offer.creator_name || 'U').trim().charAt(0).toUpperCase();
                      const cur = String(offer.fiat_currency || 'USD').toUpperCase();
                      const methods = parseOfferMethods(offer.payment_method);
                      const priceCur = filterCurrency !== ALL_CURRENCIES_VALUE ? filterCurrency : cur;
                      const pricePerUsdt = offerPriceIn(offer, priceCur);
                      const priceSymbol = fiatSymbol(priceCur);

                      return (
                        <tr
                          key={offer.id}
                          onClick={isMine ? () => startEditOffer(offer) : undefined}
                          className={`transition-colors hover:bg-surface-container/50${isMine ? ' cursor-pointer' : ''}`}
                        >
                          {/* Advertiser: Avatar + Name + Badge / orders • rating • window */}
                          <td className="px-6 py-4 align-middle">
                            <div className="flex items-start gap-3">
                              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-outline-variant bg-surface-container-high text-sm font-semibold text-primary">
                                {initial}
                                <span
                                  className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[#0d0d0d] ${
                                    offer.creator_online ? 'bg-secondary' : 'bg-[#4A4D55]'
                                  }`}
                                  aria-label={offer.creator_online ? 'Online' : 'Offline'}
                                  title={offer.creator_online ? 'Online' : 'Offline'}
                                />
                              </div>
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-base leading-[22px] font-semibold text-on-surface">
                                    {offer.creator_name}
                                  </span>
                                  {offer.creator_kyc_status === 'VERIFIED' && (
                                    <BadgeCheck
                                      className="h-4 w-4 shrink-0 text-primary-container"
                                      aria-label="Verified Advertiser"
                                    />
                                  )}
                                </div>

                                <div className="flex flex-wrap items-center gap-2 whitespace-nowrap font-mono-tabular text-xs leading-4 text-on-surface-variant">
                                  <span>{totalOrders.toLocaleString('en-US')} orders</span>
                                  <span aria-hidden="true">•</span>
                                  <span
                                    className="inline-flex items-center gap-1 rounded-md bg-primary-container/10 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-primary"
                                    title={`Rating ${ratingScore} / 5 · ${ratingPct}% positive feedback`}
                                  >
                                    <Star className="h-3 w-3 fill-primary-container text-primary-container" />
                                    {ratingScore} rating
                                  </span>
                                  <span aria-hidden="true">•</span>
                                  <span className="text-secondary">{ratingPct}%</span>
                                  <span aria-hidden="true">•</span>
                                  <span>{paymentWindowMin} min</span>
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Price */}
                          <td className="whitespace-nowrap px-4 py-4 align-middle font-mono-tabular">
                            <div className="text-xl leading-7 font-bold text-on-surface">
                              {priceSymbol}
                              {formatFiatRate(pricePerUsdt, priceCur)}
                            </div>
                          </td>

                          {/* Available / Order Limit */}
                          <td className="whitespace-nowrap px-4 py-4 align-middle font-mono-tabular">
                            <div className="text-sm leading-5 font-semibold text-on-surface">
                              {formatUsd(offer.available_amount)} USDT
                            </div>
                            <div className="text-xs leading-4 text-on-surface-variant">
                              Min {formatUsd(effectiveMin)} USDT
                            </div>
                            <div className="text-[11px] leading-4 text-primary/90">
                              Min {priceSymbol}
                              {formatFiatRate(effectiveMin * pricePerUsdt, priceCur)} {priceCur}
                            </div>
                          </td>

                          {/* Payment */}
                          <td className="px-4 py-4 align-middle">
                            <div className="flex flex-wrap gap-1.5">
                              {methods.map((method) => (
                                <span
                                  key={method}
                                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-outline-variant/60 bg-surface-container px-2.5 py-1 text-xs font-medium leading-4 text-on-surface"
                                >
                                  <span
                                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: PAYMENT_ACCENT_COLOR[method] || '#9B8F79' }}
                                    aria-hidden="true"
                                  />
                                  {method}
                                </span>
                              ))}
                            </div>
                          </td>

                          {/* Trade Action */}
                          <td className="whitespace-nowrap px-6 py-4 text-right align-middle">
                            {isMine ? (
                              <button
                                type="button"
                                disabled={closingOfferId === offer.id}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCloseOffer(offer.id);
                                }}
                                className="whitespace-nowrap rounded-lg border border-outline-variant bg-surface-container px-4 py-2 text-xs font-medium text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface disabled:opacity-60"
                              >
                                {closingOfferId === offer.id ? 'Closing...' : 'Close Offer'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openTradeModal(offer)}
                                className={`whitespace-nowrap rounded-lg px-5 py-2 text-sm font-semibold transition-colors ${
                                  tradeIntent === 'BUY'
                                    ? 'bg-secondary-container text-on-secondary-container hover:bg-secondary'
                                    : 'bg-error-container text-on-error-container hover:opacity-90'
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
          </section>

          {/* How P2P Trading Works (Desktop >= 1024px) */}
          <section className="hidden space-y-4 rounded-xl border border-outline-variant bg-surface-container-low p-6 lg:block">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-lg leading-6 font-semibold text-on-surface">How P2P Trading Works</h2>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveSection('HELP_USER_GUIDE')}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Beginner&apos;s Guide →
                </button>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-outline-variant bg-surface-container px-3 py-1 text-[11px] leading-none font-semibold text-primary">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Escrow Protected
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 items-stretch gap-4 md:grid-cols-3">
              {[
                {
                  step: '1',
                  title: 'Place an Order',
                  desc: "Select a verified merchant offer and enter the USDT amount. Nepefy locks the seller's crypto safely in escrow.",
                },
                {
                  step: '2',
                  title: 'Pay the Seller',
                  desc: 'Transfer fiat directly using the listed payment method (bKash, Nagad, Rocket, or Bank) within the time limit.',
                },
                {
                  step: '3',
                  title: 'Receive Crypto',
                  desc: 'Once the seller confirms payment receipt, the escrowed USDT is released instantly to your wallet.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="flex h-full flex-col gap-2 rounded-xl border border-outline-variant bg-surface-container p-4"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-container text-xs font-semibold text-on-primary-fixed">
                      {item.step}
                    </span>
                    <h3 className="text-base leading-[22px] font-semibold text-on-surface">{item.title}</h3>
                  </div>
                  <p className="text-xs leading-4 text-on-surface-variant">{item.desc}</p>
                </div>
              ))}
            </div>
          </section>
          </div>

          {/* RIGHT 4 COLS: STICKY ACTIVE ESCROW ORDERS & GUARDRAILS SIDEBAR */}
          <aside className="hidden flex-col gap-6 lg:sticky lg:top-20 lg:col-span-3 lg:flex lg:self-start">
            <section className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-low p-5">
              <div className="flex items-center justify-between gap-2 border-b border-outline-variant pb-3">
                <h2 className="text-lg leading-6 font-semibold text-on-surface">My Active Escrow</h2>
                <button
                  type="button"
                  onClick={() => setActiveSection('ORDERS')}
                  className="inline-flex items-center gap-1 whitespace-nowrap font-mono-tabular text-xs font-medium text-primary transition-colors hover:text-primary-fixed"
                >
                  All Orders ({(orders ?? []).length})
                  <span className="material-symbols-outlined text-[16px] leading-none">arrow_forward</span>
                </button>
              </div>

              {(() => {
                const activeEscrowOrders = (orders ?? []).filter(
                  (o) => !['COMPLETED', 'CANCELLED', 'RESOLVED_BUYER', 'RESOLVED_SELLER'].includes(o.status)
                );
                if (activeEscrowOrders.length === 0) {
                  return (
                    <div className="space-y-2 py-2 text-center">
                      <div className="text-sm font-medium text-on-surface">No active escrow trades</div>
                      <p className="text-xs leading-4 text-on-surface-variant">
                        Select Buy or Sell on any offer to start a protected escrow trade room.
                      </p>
                    </div>
                  );
                }
                return (
                  <div className="flex flex-col gap-3">
                    {activeEscrowOrders.slice(0, 5).map((ord) => {
                      const amBuyer = ord.buyer_id === user.id;
                      const amSeller = ord.seller_id === user.id;
                      const statusPill =
                        ord.status === 'DISPUTED'
                          ? { label: 'DISPUTED', cls: 'bg-error-container text-on-error-container' }
                          : ord.status === 'PAID'
                            ? { label: 'PAID', cls: 'bg-surface-container-high text-primary' }
                            : ord.status === 'ESCROW_LOCKED'
                              ? { label: 'PENDING PAY', cls: 'bg-surface-container-high text-secondary' }
                              : {
                                  label: ord.status.replace('_', ' '),
                                  cls: 'bg-surface-container-high text-primary',
                                };
                      return (
                        <button
                          key={ord.id}
                          type="button"
                          onClick={() => setActiveOrderRoom(ord)}
                          className={`flex flex-col gap-2.5 rounded-lg border bg-surface-container p-3.5 text-left transition-colors hover:border-primary/50 ${
                            ord.status === 'DISPUTED' ? 'border-error/40' : 'border-outline-variant/60'
                          }`}
                        >
                          <div className="flex w-full items-center justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="truncate font-mono-tabular text-sm leading-5 font-semibold text-on-surface">
                              {amBuyer ? 'Buy' : 'Sell'} {formatUsd(ord.amount_vusd)} USDT
                            </div>
                            <div className="truncate text-xs leading-4 text-on-surface-variant">
                              {amBuyer ? ord.seller_name : ord.buyer_name} • {ord.payment_method}
                            </div>
                          </div>
                          <div className="shrink-0 space-y-1 text-right">
                            <span
                              className={`inline-block rounded px-2 py-0.5 text-[11px] leading-none font-semibold ${statusPill.cls}`}
                            >
                              {statusPill.label}
                            </span>
                            <div className="text-xs leading-4 text-on-surface-variant">Open Chat →</div>
                          </div>
                          </div>
                          {ord.status === 'PAID' && (
                            <div className="flex w-full items-start gap-1.5 rounded-md border border-[#ff3b3b] bg-[#ff3b3b] px-2.5 py-2 text-[11px] font-medium leading-4 text-white">
                              <span className="material-symbols-outlined mt-px shrink-0 text-[14px] leading-none">
                                warning
                              </span>
                              <span>
                                {amSeller
                                  ? 'Warning: Buyer has paid. Please Release the Payment. Failure to release may result in account freeze.'
                                  : 'Warning: Seller has not released your USDT yet. Request release in chat. Unreleased escrow may lead to the seller account being frozen.'}
                              </span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-outline-variant bg-surface-container-low p-5">
              <div className="flex items-center gap-2.5">
                <span
                  className="material-symbols-outlined text-[20px] leading-none text-secondary"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  verified_user
                </span>
                <h2 className="text-lg leading-6 font-semibold text-secondary">Escrow Guardrails</h2>
              </div>

              <ul className="space-y-3 text-xs leading-4 text-on-surface-variant">
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined mt-0.5 shrink-0 text-[16px] leading-none text-primary">
                    lock
                  </span>
                  <span>Seller USDT is locked automatically in platform escrow before any fiat transfer begins.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined mt-0.5 shrink-0 text-[16px] leading-none text-primary">
                    payments
                  </span>
                  <span>Only mark orders as paid after completing payment inside your matched banking or wallet app.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Gavel className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <span>Disputed orders remain frozen until resolved by Nepefy compliance support.</span>
                </li>
              </ul>

              <div className="flex items-center justify-between border-t border-outline-variant pt-3">
                <button
                  type="button"
                  onClick={() => setActiveSection('HELP_ESCROW_RULES')}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Escrow Rules
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('HELP_APPEALS_SUPPORT')}
                  className="text-xs font-medium text-on-surface-variant transition-colors hover:text-on-surface"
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
            {/* Mobile Escrow Order History (< 768px) */}
            <div className="lg:hidden">
              {/* Status tabs */}
              <div className="grid grid-cols-4 border-b border-[#262626] bg-[#0a0a0a]">
                {([
                  { key: 'ALL', label: 'All' },
                  { key: 'PENDING', label: 'Pending' },
                  { key: 'COMPLETED', label: 'Completed' },
                  { key: 'CANCELLED', label: 'Cancelled' },
                ] as const).map((tab) => {
                  const active = orderStatusFilter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setOrderStatusFilter(tab.key)}
                      className={`relative py-3 text-xs font-semibold transition-colors ${
                        active ? 'text-[#F0B90B]' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                      }`}
                    >
                      {tab.label}
                      {active && (
                        <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-[#F0B90B]" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="p-3 space-y-3">
                {/* Search + buy/sell filter */}
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={orderSearchQuery}
                      onChange={(e) => setOrderSearchQuery(e.target.value)}
                      placeholder="Search Order ID or Merchant..."
                      className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#171717] border border-[#262626] text-xs text-[#E2E2EA] placeholder:text-[#9B8F79] focus:outline-none focus:border-[#F0B90B]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setOrderTypeFilter((prev) => (prev === 'ALL' ? 'BUY' : prev === 'BUY' ? 'SELL' : 'ALL'))
                    }
                    className="h-10 px-3 rounded-lg bg-[#171717] border border-[#262626] text-[#E2E2EA] inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 text-[#F0B90B]" />
                    <span>
                      {orderTypeFilter === 'ALL' ? 'Buy / Sell' : orderTypeFilter === 'BUY' ? 'Buy only' : 'Sell only'}
                    </span>
                  </button>
                </div>

                {/* Order cards */}
                {filteredOrders.length === 0 ? (
                  <div className="py-12 px-4 text-center space-y-1">
                    <p className="text-sm font-semibold text-[#E2E2EA]">No orders found</p>
                    <p className="text-xs text-[#9B8F79]">
                      Try adjusting your status filter or search query.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredOrders.map((ord) => {
                      const amBuyer = ord.buyer_id === user.id;
                      const ordCur = String(ord.fiat_currency || 'USD').toUpperCase();
                      const cancelStatus = ord.status === 'CANCELLED' || ord.status === 'RESOLVED_SELLER';
                      const pill =
                        ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER'
                          ? { label: 'Completed', cls: 'bg-[#3FE397]/15 text-[#3FE397]' }
                          : ord.status === 'PAID'
                          ? { label: 'Releasing', cls: 'bg-[#F0B90B]/15 text-[#F0B90B]' }
                          : ord.status === 'DISPUTED'
                          ? { label: 'Disputed', cls: 'bg-[#ff3b3b]/15 text-[#ff3b3b]' }
                          : ord.status === 'ESCROW_LOCKED'
                          ? { label: 'Pending Payment', cls: 'bg-[#F0B90B]/15 text-[#F0B90B]' }
                          : { label: 'Cancelled', cls: 'bg-[#ff3b3b]/15 text-[#ff3b3b]' };
                      return (
                        <button
                          key={`mob-ord-${ord.id}`}
                          type="button"
                          onClick={() => setActiveOrderRoom(ord)}
                          className="w-full text-left bg-[#0d0d0d] border border-[#262626] hover:border-[#333] rounded-xl p-3.5 space-y-2.5 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-xs font-semibold ${
                                  amBuyer ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                                }`}
                              >
                                {amBuyer ? 'Buy' : 'Sell'}
                              </span>
                              <span className="text-sm font-semibold text-[#E2E2EA]">USDT</span>
                            </div>
                            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-semibold ${pill.cls}`}>
                              {pill.label}
                            </span>
                          </div>

                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-lg font-bold text-[#E2E2EA] font-mono-tabular">
                              {formatUsd(ord.amount_vusd)} USDT
                            </span>
                            <span className="text-sm font-semibold text-[#E2E2EA] font-mono-tabular">
                              {formatFiatAmount(ord.fiat_total, ordCur)}{' '}
                              <span className="text-[10px] text-[#9B8F79]">{ordCur}</span>
                            </span>
                          </div>

                          <div className="pt-2 border-t border-[#1f1f1f] space-y-1.5 text-xs">
                            {!cancelStatus && (
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[#9B8F79]">Price</span>
                                <span className="text-[#E2E2EA] font-mono-tabular">
                                  {formatFiatAmount(
                                    Number(ord.fiat_total) / Math.max(Number(ord.amount_vusd), 0.0001),
                                    ordCur,
                                  )}{' '}
                                  <span className="text-[10px] text-[#9B8F79]">{ordCur}</span>
                                </span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#9B8F79]">Merchant</span>
                              <span className="inline-flex items-center gap-1 text-[#E2E2EA] font-medium min-w-0">
                                <span className="truncate">
                                  {amBuyer ? ord.seller_name : ord.buyer_name}
                                </span>
                                <ShieldCheck className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#9B8F79]">
                                {cancelStatus ? 'Reason' : 'Payment'}
                              </span>
                              <span
                                className={`truncate ${cancelStatus ? 'text-[#ff3b3b]' : 'text-[#E2E2EA]'}`}
                              >
                                {cancelStatus
                                  ? ord.admin_resolution_note || ord.dispute_reason || 'Order cancelled'
                                  : ord.payment_method}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1f1f1f]">
                            <span className="text-[10px] text-[#9B8F79] font-mono-tabular">#{ord.id}</span>
                            <span className="text-[10px] text-[#9B8F79]">
                              {formatDateTime(ord.created_at)}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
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
                        setEditingOfferId(null);
                        setOfferPaymentAccounts(buildDefaultOfferAccounts());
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
                    <div className="grid grid-cols-1 gap-3 p-3 sm:p-4 lg:grid-cols-2">
                      {myOffers.map((myAd) => {
                        const cur = String(myAd.fiat_currency || 'USD').toUpperCase();
                        const totalOrders = Number(myAd.creator_orders_count || 0);
                        const completedOrders = Number(myAd.creator_completed_count || 0);
                        const completionPct =
                          totalOrders > 0
                            ? ((completedOrders / totalOrders) * 100).toFixed(1)
                            : '100.0';
                        const paymentWindowMin = Number(myAd.payment_window_min || 15);
                        const pricePerUsdt = offerPriceIn(myAd, cur);
                        const priceSymbol = fiatSymbol(cur);
                        const { effectiveMin, effectiveMax } = getOfferBounds(myAd);
                        const initial = (user.full_name || user.email || 'U').trim().charAt(0).toUpperCase();
                        const methods = parseOfferMethods(myAd.payment_method);
                        return (
                          <article
                            key={`my-ad-${myAd.id}`}
                            onClick={() => startEditOffer(myAd)}
                            className="rounded-xl border border-outline-variant/60 bg-surface-container-low p-4 space-y-3 cursor-pointer transition-colors active:bg-surface-container"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-container/20 text-[12px] font-bold text-primary">
                                  {initial}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate text-[16px] leading-[22px] font-semibold text-on-surface">
                                      {user.full_name}
                                    </span>
                                    {user.kyc_status === 'VERIFIED' && (
                                      <span
                                        className="material-symbols-outlined shrink-0 text-[16px] leading-none text-primary-container"
                                        style={{ fontVariationSettings: "'FILL' 1" }}
                                      >
                                        verified
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`mt-0.5 inline-flex items-center rounded px-1.5 py-0.5 text-[10px] leading-[13px] font-bold uppercase tracking-wide ${
                                      myAd.side === 'SELL'
                                        ? 'bg-tertiary-container/15 text-tertiary'
                                        : 'bg-secondary-container/15 text-secondary'
                                    }`}
                                  >
                                    {myAd.side === 'SELL' ? 'Sell Ad' : 'Buy Ad'}
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <div className="text-[12px] leading-[16px] text-on-surface-variant tabular-nums">
                                  {totalOrders.toLocaleString('en-US')} trades
                                  <span className="mx-1 text-outline-variant">|</span>
                                  {completionPct}%
                                </div>
                                <span className="inline-flex items-center gap-1 rounded bg-secondary/10 px-2 py-0.5 text-[11px] leading-[14px] font-medium text-secondary">
                                  <span className="material-symbols-outlined text-[13px] leading-none">schedule</span>
                                  {paymentWindowMin}m
                                </span>
                              </div>
                            </div>

                            <div className="flex items-end justify-between gap-3">
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex items-baseline gap-1">
                                  <span className="text-[24px] leading-[32px] font-bold text-on-surface tabular-nums">
                                    {priceSymbol}
                                    {formatFiatRate(pricePerUsdt, cur)}
                                  </span>
                                  <span className="text-[12px] leading-[16px] text-on-surface-variant">/ {cur}</span>
                                </div>
                                <div className="space-y-0.5 text-[12px] leading-[16px]">
                                  <div className="flex items-center gap-2">
                                    <span className="w-14 shrink-0 text-on-surface-variant">Available</span>
                                    <span className="font-medium text-on-surface tabular-nums">
                                      {formatUsd(myAd.available_amount)} USDT
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <span className="flex items-center gap-1.5">
                                      <span className="text-on-surface-variant">Min</span>
                                      <span className="font-medium text-on-surface tabular-nums">
                                        {formatUsd(effectiveMin)} USDT
                                      </span>
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex w-[128px] shrink-0 flex-col gap-1.5">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    startEditOffer(myAd);
                                  }}
                                  className="h-10 w-full rounded-lg bg-primary-container px-4 text-[14px] leading-[20px] font-semibold text-on-primary-container transition-transform active:scale-95"
                                >
                                  Edit Ad
                                </button>
                                <button
                                  type="button"
                                  disabled={closingOfferId === myAd.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCloseOffer(myAd.id);
                                  }}
                                  className="h-10 w-full rounded-lg border border-tertiary/40 bg-tertiary/10 px-4 text-[14px] leading-[20px] font-semibold text-tertiary transition-colors hover:bg-tertiary/20 active:scale-95 disabled:opacity-60"
                                >
                                  {closingOfferId === myAd.id ? 'Closing...' : 'Close Ad'}
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 border-t border-outline-variant/30 pt-2">
                              {methods.map((method) => (
                                <span
                                  key={method}
                                  className="inline-flex items-center gap-1.5 rounded bg-surface-container px-2 py-0.5 text-[11px] leading-[14px] font-medium text-on-surface-variant"
                                >
                                  <span
                                    className="h-2.5 w-1 rounded-full"
                                    style={{ backgroundColor: PAYMENT_ACCENT_COLOR[method] || '#9B8F79' }}
                                  />
                                  {method}
                                </span>
                              ))}
                            </div>
                          </article>
                        );
                      })}
                    </div>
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
                      No saved payment methods found. Add bKash, Nagad, Rocket, uPay, or Bank Wire under Profile &amp;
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
            className="bg-[#0a0a0a] border border-[#262626] rounded-2xl max-w-md w-full overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="w-5 h-5 text-[#F0B90B] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-[#E2E2EA] truncate">
                    {selectedOffer.side === 'SELL' ? 'Buy USDT' : 'Sell USDT'}
                  </h3>
                  <p className="text-xs text-[#9B8F79] truncate">from {selectedOffer.creator_name}</p>
                </div>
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

            <form onSubmit={handleConfirmTrade}>
              {(() => {
                const cur = String(selectedOffer.fiat_currency || 'USD').toUpperCase();
                const { effectiveMin, effectiveMax } = getOfferBounds(selectedOffer);
                const maxSellable =
                  selectedOffer.side === 'BUY'
                    ? Math.max(0, Number((Number(user.main_balance || 0) - p2pFeeUsd).toFixed(2)))
                    : effectiveMax;
                const allCap = selectedOffer.side === 'BUY' ? Math.min(effectiveMax, maxSellable) : effectiveMax;
                const methodCount = parseOfferMethods(selectedOffer.payment_method).length;
                const enteredAmount = Number(tradeAmount || 0);
                return (
                  <div className="p-5 space-y-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-xs text-[#9B8F79]">Price</span>
                      <span className="text-xl font-bold font-mono-tabular text-[#E2E2EA]">
                        {formatFiatRate(selectedOffer.rate_usd, cur)}{' '}
                        <span className="text-xs font-medium text-[#9B8F79]">{cur}</span>
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-[#D3C5AC]">
                          {selectedOffer.side === 'SELL' ? 'Amount to Buy (USDT)' : 'Amount to Sell (USDT)'}
                        </label>
                        <button
                          type="button"
                          onClick={() => setTradeAmount(String(allCap))}
                          className="text-xs font-semibold text-[#F0B90B] hover:underline"
                        >
                          All
                        </button>
                      </div>
                      <div className="relative">
                        <input
                          type="number"
                          required
                          min={effectiveMin}
                          max={effectiveMax}
                          step="0.01"
                          autoFocus
                          value={tradeAmount}
                          onChange={(e) => setTradeAmount(e.target.value)}
                          placeholder={String(effectiveMin)}
                          className="w-full h-12 pl-3 pr-14 text-base font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[#9B8F79]">
                          USDT
                        </span>
                      </div>
                      <p className="mt-1.5 text-[11px] leading-[14px] text-[#9B8F79] font-mono-tabular">
                        Limit {formatUsd(effectiveMin)} USDT · pay within{' '}
                        {Number(selectedOffer.payment_window_min || 15)} min
                      </p>
                      {selectedOffer.side === 'BUY' && enteredAmount + p2pFeeUsd > Number(user.main_balance || 0) && (
                        <p className="mt-1 text-[11px] text-[#ffb4ab]">
                          Insufficient Main Balance (${formatUsd(user.main_balance)} USDT available, need ${formatUsd(enteredAmount + p2pFeeUsd)} incl. fee).
                        </p>
                      )}
                    </div>

                    {methodCount > 1 && (
                      <div>
                        <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Payment Method</label>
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

                    <div className="border border-[#262626] rounded-lg bg-[#0d0d0d] px-3.5 py-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">
                          {selectedOffer.side === 'SELL' ? `You Pay (${cur})` : `You Receive (${cur})`}
                        </span>
                        <span className="font-bold font-mono-tabular text-[#E2E2EA]">
                          {formatFiatAmount(enteredAmount * selectedOffer.rate_usd, cur)} {cur}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-[#9B8F79]">
                          {selectedOffer.side === 'SELL' ? 'You Receive' : 'Escrow Locked'}
                        </span>
                        <span className="font-semibold font-mono-tabular text-[#E2E2EA]">
                          {formatUsd(enteredAmount)} USDT
                        </span>
                      </div>
                      {methodCount === 1 && (
                        <div className="flex items-center justify-between">
                          <span className="text-[#9B8F79]">Payment Method</span>
                          <GatewayLogo gateway={selectedTradeMethod} size="sm" />
                        </div>
                      )}
                      {selectedOffer.side === 'BUY' && (
                        <div className="flex items-center justify-between">
                          <span className="text-[#9B8F79]">Escrow Fee (from you)</span>
                          <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(p2pFeeUsd)} USDT</span>
                        </div>
                      )}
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
                        {placingOrder ? (
                          <LoadingBars />
                        ) : selectedOffer.side === 'SELL' ? (
                          'Buy USDT'
                        ) : (
                          'Sell USDT'
                        )}
                      </button>
                    </div>
                  </div>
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
          startInCreatedView={createdOrderRoomId === activeOrderRoom.id}
          onViewWallet={onOpenWallet}
          onContactSupport={onOpenSupportChat}
          startInChatView={pendingChatOpen}
          onStartInChatConsumed={() => setPendingChatOpen(false)}
          onClose={() => {
            setActiveOrderRoom(null);
            setCreatedOrderRoomId(null);
          }}
          onOrderUpdated={async (updated) => {
            // Only keep the room in sync when it is still open. Updating a
            // closed room would re-open it right after actions like "View Wallet".
            setActiveOrderRoom((prev) => (prev && prev.id === updated.id ? updated : prev));
            setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            await Promise.all([loadP2P(), onRefresh()]);
          }}
        />
      )}

      <P2PExpressModal
        open={expressOpen}
        defaultCurrency={filterCurrency === ALL_CURRENCIES_VALUE ? accountCurrency : filterCurrency}
        onClose={() => setExpressOpen(false)}
        onSelectMatchedOffer={(offer, amountUsdt) => {
          openTradeModal(offer);
          setTradeAmount(String(Number(amountUsdt.toFixed(2))));
        }}
      />

    </div>
  );
};
