import React, { useEffect, useMemo, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { LoadingBars } from './LoadingBars';
import { getCountryShortCode } from '../lib/countries';
import {
  formatFiatAmount,
  getCurrencyMeta,
} from '../lib/currencies';
import type {
  CoinHolding,
  DepositRequest,
  LedgerEntry,
  MarketPair,
  PlatformSettings,
  PresaleTicket,
  SpotTrade,
  StakingPosition,
  UserProfile,
  WithdrawRequest,
} from '../types';
import { CryptoIcon, GatewayLogo } from './CryptoIcon';
import { SelectDropdown } from './SelectDropdown';
import { SecurityConfirmModal, type SensitiveActionAuthPayload } from './SecurityConfirmModal';
import { QrScannerModal } from './QrScannerModal';
import {
  MAppHeader,
  MButton,
  MCard,
  MCoinAvatar,
  MInfoRow,
  MSectionHeader,
  MSegmentedTabs,
  MStatusPill,
} from './mobile/MobileUI';

interface WalletFundingViewProps {
  user: UserProfile;
  holdings: CoinHolding[];
  ledger: LedgerEntry[];
  markets: MarketPair[];
  onRefresh: () => Promise<void>;
  initialMode?: 'DEPOSIT' | 'WITHDRAW' | 'SEND' | null;
  initialModeNonce?: number;
  onNavigateTab?: (tab: string) => void;
  /** 'WALLET' shows balances & asset vault only; 'PAYOUT' shows Deposit/Withdraw/Send payment system only. */
  view?: 'ALL' | 'WALLET' | 'PAYOUT';
  onOpenPayout?: (mode: 'DEPOSIT' | 'WITHDRAW' | 'SEND') => void;
}

const DEPOSIT_PRESETS = [100, 500, 1000, 5000];
const WITHDRAW_PRESETS = [50, 100, 500];
const SEND_PRESETS = [10, 50, 100, 500];

const GATEWAY_INFO: Record<
  'Binance' | 'Bybit',
  {
    depositChannelLabel: string;
    officeLabel: string;
    officeId: string;
    trxLabel: string;
    trxPlaceholder: string;
    destinationLabel: string;
    withdrawPlaceholder: string;
    eta: string;
  }
> = {
  Binance: {
    depositChannelLabel: 'Binance Pay · Zero Fee',
    officeLabel: 'Official Binance Pay ID',
    officeId: '',
    trxLabel: 'Binance TrxID',
    trxPlaceholder: 'BN9948201190X',
    destinationLabel: 'Binance Pay ID / UID or TRC20',
    withdrawPlaceholder: 'e.g. BINANCE-UID-449102 or TRC20 address',
    eta: '',
  },
  Bybit: {
    depositChannelLabel: 'Bybit Internal · Zero Fee',
    officeLabel: 'Official Bybit UID',
    officeId: '',
    trxLabel: 'Bybit TrxID',
    trxPlaceholder: 'BYB883920145',
    destinationLabel: 'Bybit UID or TRC20',
    withdrawPlaceholder: 'e.g. BYBIT-UID-882104 or TRC20 address',
    eta: '',
  },
};

// Design spec for the mobile Deposit USDT sub-flow (Stitch export).
const DEPOSIT_METHOD_CFG: Record<
  'Binance' | 'Bybit' | 'On-Chain',
  {
    processTitle: string;
    stepLabels: string[];
    idLabel: string;
    companyName: string;
    hint: string;
    orderIdLabel: string;
    orderIdHint: string;
    orderIdPlaceholder: string;
  }
> = {
  Binance: {
    processTitle: 'User Binance → Admin Binance',
    stepLabels: ['Copy Admin ID', 'Send via Binance', 'Submit Order ID'],
    idLabel: 'Admin Binance Pay ID',
    companyName: 'Obsidian Finance Ltd',
    hint: 'Open your Binance App → Pay → Send, paste Admin Pay ID above, send USDT, then enter your Order ID below.',
    orderIdLabel: 'Binance Order ID / TxID',
    orderIdHint: 'From Binance Receipt',
    orderIdPlaceholder: 'Enter Binance Pay Order ID',
  },
  Bybit: {
    processTitle: 'User Bybit → Admin Bybit',
    stepLabels: ['Copy Admin ID', 'Send via Bybit', 'Submit Order ID'],
    idLabel: 'Admin Bybit UID',
    companyName: 'Obsidian Finance Ltd',
    hint: 'Open Bybit → Assets → Internal Transfer, paste Admin Bybit UID above, send USDT, then submit your TxID below.',
    orderIdLabel: 'Bybit TxID',
    orderIdHint: 'From Bybit',
    orderIdPlaceholder: 'Enter Bybit Internal TxID',
  },
  'On-Chain': {
    processTitle: 'External Wallet → Admin Vault',
    stepLabels: ['Copy Admin Address', 'Send TRC20 USDT', 'Submit Order ID'],
    idLabel: 'External Wallet → Admin Vault',
    companyName: 'Obsidian Finance Ltd',
    hint: 'Send USDT (TRC20) to the Admin address above, then paste your blockchain TxID hash below.',
    orderIdLabel: 'TRC20 TxID',
    orderIdHint: 'From external wallet',
    orderIdPlaceholder: 'Enter TRC20 TxID Hash',
  },
};

// Mobile-only presentation class tokens (reference Obsidian wallet styling).
const M_INPUT_CLASS =
  'w-full h-11 px-3 text-sm font-mono-tabular text-[#f4f5f7] placeholder:text-[#64748b] bg-[#000000] border border-[#16181f] rounded-md focus:outline-none focus:border-[#ffb732]';
const M_AMOUNT_CLASS =
  'w-full h-11 pl-7 pr-16 text-lg font-bold font-mono-tabular text-[#f4f5f7] bg-[#000000] border border-[#16181f] rounded-md focus:outline-none focus:border-[#ffb732]';
const M_FORM_CARD_CLASS = 'rounded-lg border border-[#16181f] bg-[#0a0f18] p-3.5 space-y-3';
const M_LABEL_CLASS = 'block text-xs font-semibold text-[#a1a5b4]';

const mChipClass = (active: boolean) =>
  `flex-1 min-h-[40px] rounded-md border text-xs font-mono-tabular font-semibold transition-colors ${
    active
      ? 'border-[#ffb732] bg-[#ffb732]/15 text-[#ffb732]'
      : 'border-[#16181f] bg-[#030304] text-[#a1a5b4]'
  }`;

function mobileTxTitle(txType: string): string {
  const upper = txType.toUpperCase();
  if (upper === 'WITHDRAW_HOLD') return 'Withdraw';
  if (upper === 'SEND_OUT') return 'Send';
  if (upper === 'SEND_IN') return 'Receive';
  return txType
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

// Scanned QR payload থেকে recipient বের করে (plain UID/email, URL query/path,
// JSON ও bare query — অন্য ইউজারের যেকোনো Nepefy QR format থেকে)।
export function parseScannedRecipient(
  raw: string,
  mode: 'internal' | 'onchain'
): string | null {
  const text = String(raw || '').trim();
  if (!text || text.length > 512) return null;

  // JSON payload: {"uid": "..."} / {"to": "..."} / {"email": "..."} ইত্যাদি।
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      const value =
        obj.recipient ?? obj.to ?? obj.payId ?? obj.pay_id ?? obj.uid ??
        obj.userId ?? obj.user_id ?? obj.email ?? obj.address ?? obj.id;
      if (typeof value === 'string' || typeof value === 'number') {
        const candidate = String(value).trim();
        if (candidate) return candidate;
      }
    } catch {
      return null;
    }
    return null;
  }

  let candidate = text;
  const prefixed = text.match(/^(?:nepefy|pay-?id|uid|email)[:\-]\s*([^\s]+)$/i);
  if (prefixed?.[1]) candidate = prefixed[1].trim();

  const paramKeys = [
    'recipient', 'to', 'payId', 'pay_id', 'payid', 'uid', 'userId', 'user_id',
    'email', 'address', 'id',
  ];
  const fromParams = (qs: string): string | null => {
    try {
      const params = new URLSearchParams(qs);
      for (const key of paramKeys) {
        const value = params.get(key)?.trim();
        if (value) return value;
      }
    } catch {
      return null;
    }
    return null;
  };

  const queryIndex = candidate.indexOf('?');
  if (queryIndex >= 0) {
    const fromQuery = fromParams(candidate.slice(queryIndex + 1));
    if (fromQuery) return fromQuery;
  }
  if (/^(?:[A-Za-z_]+=[^&\s]+&?)+$/.test(candidate)) {
    const fromBareQuery = fromParams(candidate);
    if (fromBareQuery) return fromBareQuery;
  }

  // URL path: …/send/<value>, …/u/<value> ইত্যাদি।
  try {
    const url = new URL(candidate);
    const segments = url.pathname.split('/').filter(Boolean);
    const markerIndex = segments.findIndex((segment) =>
      ['send', 'u', 'user', 'pay', 'receive'].includes(segment.toLowerCase())
    );
    if (markerIndex >= 0 && segments[markerIndex + 1]) {
      try {
        return decodeURIComponent(segments[markerIndex + 1]);
      } catch {
        return segments[markerIndex + 1];
      }
    }
    return null;
  } catch {
    // URL নয় — নিচে plain identifier হিসেবে যাচাই হবে।
  }

  if (mode === 'onchain') {
    return /^(0x[a-fA-F0-9]{40}|bc1[a-z0-9]{39,59}|[A-Za-z0-9]{26,64})$/.test(candidate)
      ? candidate
      : null;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) return candidate;
  if (/^\d{8}$/.test(candidate)) return candidate;
  if (/^\+?\d[\d\s-]{6,18}\d$/.test(candidate)) return candidate;
  if (/^[A-Za-z0-9][A-Za-z0-9_-]{2,63}$/.test(candidate)) return candidate;
  return null;
}

// Recent Transfers chip: ledger-এর SEND_OUT description ("Sent to নাম (id)") থেকে।
export const RECENT_AVATAR_COLORS = ['#6f622f', '#256d4e', '#7c4a63', '#3a5a78', '#6e5636'];

export interface RecipientSuggestion {
  id: string;
  full_name: string;
  email: string;
  uid?: string;
}

export function parseRecentRecipient(
  description: string | null | undefined
): { name: string; identifier: string } | null {
  const match = String(description || '').match(/^Sent to (.+) \(([^)]+)\)/);
  if (!match?.[1]?.trim() || !match?.[2]?.trim()) return null;
  return { name: match[1].trim(), identifier: match[2].trim() };
}

export function recentRecipientInitials(name: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
  return initials || '?';
}

type UnifiedQueueItem = {
  kind: 'DEPOSIT' | 'WITHDRAW';
  id: string;
  created_at: string;
  gateway: 'Binance' | 'Bybit';
  ref: string;
  status: 'PENDING' | 'UNDER_REVIEW' | 'ON_HOLD' | 'APPROVED' | 'REJECTED';
  amount: number;
  fee_usd: number;
  screenshot_data?: string;
};

export const WalletFundingView: React.FC<WalletFundingViewProps> = ({
  user,
  holdings,
  ledger,
  markets,
  onRefresh,
  initialMode,
  initialModeNonce,
  onNavigateTab,
  view = 'ALL',
  onOpenPayout,
}) => {
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawRequest[]>([]);
  const [activeTab, setActiveTab] = useState<'DEPOSIT' | 'WITHDRAW' | 'SEND'>(initialMode || 'DEPOSIT');
  const [hideBalance, setHideBalance] = useState(false);
  const [mobileWalletTab, setMobileWalletTab] = useState<
    'HOME' | 'DEPOSIT' | 'WITHDRAW' | 'SEND'
  >(view === 'PAYOUT' ? initialMode || 'DEPOSIT' : view === 'WALLET' ? 'HOME' : initialMode || 'HOME');
  useHistoryOverlay(
    view === 'ALL' && mobileWalletTab !== 'HOME',
    () => setMobileWalletTab('HOME'),
    'wallet-subview'
  );

  // Deposit state
  const [depAmount, setDepAmount] = useState('');
  const [depGateway, setDepGateway] = useState<'Binance' | 'Bybit'>('Binance');
  const [depChannelTab, setDepChannelTab] = useState<'Binance' | 'Bybit' | 'On-Chain'>('Binance');
  const [hideSmallBalances, setHideSmallBalances] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [mobileAssetTab, setMobileAssetTab] = useState<'ALL' | 'SPOT' | 'EARN' | 'IPO'>('ALL');
  const [desktopAssetTab, setDesktopAssetTab] = useState<'OVERVIEW' | 'SPOT' | 'FUNDING' | 'EARN'>('OVERVIEW');
  const [submittedDepositReceipt, setSubmittedDepositReceipt] = useState<{
    amount: number;
    gateway: 'Binance' | 'Bybit';
    officeId: string;
    trxId: string;
    submittedAt: string;
  } | null>(null);
  const [copiedReceiptTxId, setCopiedReceiptTxId] = useState(false);
  const [submittedWithdrawReceipt, setSubmittedWithdrawReceipt] = useState<{
    amount: number;
    gateway: 'Binance' | 'Bybit';
    destination: string;
    refId: string;
    submittedAt: string;
  } | null>(null);
  const [copiedWithdrawRef, setCopiedWithdrawRef] = useState(false);
  const [submittedSendReceipt, setSubmittedSendReceipt] = useState<{
    amount: number;
    fee: number;
    recipientLabel: string;
    referenceId: string;
    sentAt: string;
  } | null>(null);
  const [copiedSendTxId, setCopiedSendTxId] = useState(false);
  const [depTrxId, setDepTrxId] = useState('');
  const [depScreenshot, setDepScreenshot] = useState('');
  const [depBusy, setDepBusy] = useState(false);

  // Withdraw state
  const [wdrAmount, setWdrAmount] = useState('100');
  const [wdrGateway, setWdrGateway] = useState<'Binance' | 'Bybit'>('Binance');
  const [wdrChannelTab, setWdrChannelTab] = useState<'Binance' | 'Bybit' | 'On-Chain'>('Binance');
  const [wdrScreenshot, setWdrScreenshot] = useState('');
  const [wdrDest, setWdrDest] = useState('');
  const [wdrNote, setWdrNote] = useState('');
  const [wdrBusy, setWdrBusy] = useState(false);

  // Send state
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendNote, setSendNote] = useState('');
  const [sendMethodTab, setSendMethodTab] = useState<'internal' | 'onchain'>('internal');
  const [showSendAddressBook, setShowSendAddressBook] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [sendQrScannerOpen, setSendQrScannerOpen] = useState(false);
  const recentRecipients = useMemo(() => {
    const seen = new Set<string>();
    const list: { name: string; identifier: string }[] = [];
    for (const entry of ledger) {
      if (entry.tx_type !== 'SEND_OUT') continue;
      const parsed = parseRecentRecipient(entry.description);
      if (!parsed || seen.has(parsed.identifier)) continue;
      seen.add(parsed.identifier);
      list.push(parsed);
      if (list.length >= 3) break;
    }
    return list;
  }, [ledger]);
  const [recipientSuggestions, setRecipientSuggestions] = useState<RecipientSuggestion[]>([]);
  const [recipientFocused, setRecipientFocused] = useState(false);
  const [suggestionsDismissedFor, setSuggestionsDismissedFor] = useState('');
  const [matchedRecipient, setMatchedRecipient] = useState<RecipientSuggestion | null>(null);

  const isExactRecipientMatch = (suggestion: RecipientSuggestion, rawQuery: string) => {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return false;
    return (
      suggestion.email.trim().toLowerCase() === q ||
      (suggestion.uid && suggestion.uid.trim().toLowerCase() === q) ||
      suggestion.id.trim().toLowerCase() === q
    );
  };

  // টাইপ করার সাথে সাথে matched email/name/UID suggestion লোড (150ms debounce)।
  useEffect(() => {
    if (sendMethodTab !== 'internal') {
      setRecipientSuggestions([]);
      setMatchedRecipient(null);
      return;
    }
    const q = sendRecipient.trim();
    if (q.length < 1) {
      setRecipientSuggestions([]);
      setMatchedRecipient(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      apiFetch<{ suggestions: RecipientSuggestion[] }>(
        `/api/transfers/recipient-suggestions?q=${encodeURIComponent(q)}`
      )
        .then((res) => {
          if (cancelled) return;
          const list = Array.isArray(res?.suggestions) ? res.suggestions : [];
          setRecipientSuggestions(list);
          const exact = list.find((item) => isExactRecipientMatch(item, q)) || null;
          setMatchedRecipient((prev) => {
            if (exact) return exact;
            if (prev && isExactRecipientMatch(prev, q)) return prev;
            return null;
          });
        })
        .catch(() => {
          if (!cancelled) setRecipientSuggestions([]);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sendRecipient, sendMethodTab]);

  const handleSendRecipientChange = (value: string) => {
    setSendRecipient(value);
    setSuggestionsDismissedFor('');
    setMatchedRecipient((prev) => (prev && isExactRecipientMatch(prev, value) ? prev : null));
  };

  const showRecipientSuggestions =
    sendMethodTab === 'internal' &&
    recipientFocused &&
    sendRecipient.trim().length >= 1 &&
    sendRecipient.trim().toLowerCase() !== suggestionsDismissedFor &&
    recipientSuggestions.length > 0;

  const selectRecipientSuggestion = (suggestion: RecipientSuggestion) => {
    setSendRecipient(suggestion.email);
    setMatchedRecipient(suggestion);
    setSuggestionsDismissedFor(suggestion.email.trim().toLowerCase());
    setRecipientSuggestions([]);
  };

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [copiedOfficeId, setCopiedOfficeId] = useState(false);
  const [pendingAction, setPendingAction] = useState<'DEPOSIT' | 'WITHDRAW' | 'SEND' | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  const [presalePrincipal, setPresalePrincipal] = useState(0);
  const [activeStakePrincipal, setActiveStakePrincipal] = useState(0);
  const [trades, setTrades] = useState<SpotTrade[]>([]);
  // Live Binance P2P USDT/BDT rate (same endpoint/source as the Overview page) so both pages show the same value.
  const [usdtBdtRate, setUsdtBdtRate] = useState<number>(() => getCurrencyMeta('BDT').referenceRatePerUsdt);
  useEffect(() => {
    let active = true;
    const loadRate = () => {
      apiFetch<{ rate?: number }>('/api/rates/usdt-bdt')
        .then((res) => {
          const rate = Number(res?.rate || 0);
          if (active && Number.isFinite(rate) && rate > 0) setUsdtBdtRate(rate);
        })
        .catch(() => {});
    };
    loadRate();
    const timer = window.setInterval(loadRate, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);
  const displayCurrency = getCountryShortCode(user.country) || 'USD';
  const displayMeta = getCurrencyMeta(displayCurrency);
  const fiatRatePerUsdt = displayCurrency === 'BDT' ? usdtBdtRate : displayMeta.referenceRatePerUsdt;
  const mainBalanceLocal = Number((user.main_balance * fiatRatePerUsdt).toFixed(2));
  const livePriceByAsset = useMemo(
    () => new Map(markets.map((market) => [market.base_asset, market.current_price])),
    [markets],
  );
  const livePriceBySymbol = useMemo(
    () => new Map(markets.map((market) => [market.symbol, market.current_price])),
    [markets],
  );
  const tradeAssetBalance = useMemo(
    () =>
      holdings.reduce((total, holding) => {
        const livePrice = livePriceByAsset.get(holding.asset) ?? holding.avg_entry_price;
        return total + Number((Number(holding.quantity || 0) * Number(livePrice || 0)).toFixed(2));
      }, 0),
    [holdings, livePriceByAsset],
  );
  const escrowedLimitSellValue = useMemo(
    () =>
      trades
        .filter((t) => t.order_mode === 'LIMIT' && t.side === 'SELL' && t.status === 'OPEN')
        .reduce((acc, t) => {
          const livePrice = livePriceBySymbol.get(t.symbol) ?? t.entry_price;
          return acc + Number(t.quantity || 0) * Number(livePrice || 0);
        }, 0),
    [trades, livePriceBySymbol],
  );
  const openPositionEquity = useMemo(
    () =>
      trades
        .filter((t) => t.order_mode === 'POSITION' && t.status === 'OPEN')
        .reduce((acc, t) => {
          let pnl = 0;
          if (t.admin_override === 'FORCE_WIN') {
            pnl = Number((t.amount_usd * 0.35).toFixed(2));
          } else if (t.admin_override === 'FORCE_LOSS') {
            pnl = Number((-t.amount_usd * 0.45).toFixed(2));
          } else if (t.entry_price) {
            const marketPrice = livePriceBySymbol.get(t.symbol) ?? t.entry_price;
            const priceMovePct = (marketPrice - t.entry_price) / t.entry_price;
            const directional = t.side === 'LONG' ? priceMovePct : -priceMovePct;
            pnl = Number(Math.max(-t.amount_usd, t.amount_usd * directional * 5).toFixed(2));
          }
          return acc + Number(t.amount_usd || 0) + pnl;
        }, 0),
    [trades, livePriceBySymbol],
  );
  const spotTradingBalance = Number((tradeAssetBalance + escrowedLimitSellValue + openPositionEquity).toFixed(2));

  const handleCopyOfficeId = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedOfficeId(true);
      setTimeout(() => setCopiedOfficeId(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const loadFundingData = async () => {
    const [dRes, wRes, sRes] = await Promise.all([
      apiFetch<{ deposits: DepositRequest[] }>('/api/deposits'),
      apiFetch<{ withdrawals: WithdrawRequest[] }>('/api/withdrawals'),
      apiFetch<{ settings: PlatformSettings }>('/api/public/settings').catch(() => ({ settings: null as any })),
    ]);
    setDeposits(dRes.deposits);
    setWithdrawals(wRes.withdrawals);
    if (sRes?.settings) setPlatformSettings(sRes.settings);
  };

  useEffect(() => {
    loadFundingData().catch(() => {});
  }, []);

  // Live-refresh platform settings when the Admin console saves them
  // (AdminSettingsTab dispatches 'nepefy:platform-settings').
  useEffect(() => {
    const refreshSettings = () => {
      apiFetch<{ settings: PlatformSettings }>('/api/public/settings')
        .then((d) => {
          if (d?.settings) setPlatformSettings(d.settings);
        })
        .catch(() => {});
    };
    window.addEventListener('nepefy:platform-settings', refreshSettings);
    return () => window.removeEventListener('nepefy:platform-settings', refreshSettings);
  }, []);

  useEffect(() => {
    if (view === 'WALLET') {
      setMobileWalletTab('HOME');
      return;
    }
    if (!initialMode) {
      if (view === 'PAYOUT') setMobileWalletTab((cur) => (cur === 'HOME' ? 'DEPOSIT' : cur));
      return;
    }
    setActiveTab(initialMode);
    setMobileWalletTab(initialMode);
  }, [initialMode, initialModeNonce, view]);

  const openMobileHistory = () => {
    setSubmittedDepositReceipt(null);
    setSubmittedWithdrawReceipt(null);
    setSubmittedSendReceipt(null);
    onNavigateTab?.('history');
  };

  useEffect(() => {
    let cancelled = false;
    const loadAssetBalances = async () => {
      const [presaleData, stakingData, tradesData] = await Promise.all([
        apiFetch<{ tickets: PresaleTicket[] }>('/api/presale/rounds').catch(() => ({ tickets: [] as PresaleTicket[] })),
        apiFetch<{ positions: StakingPosition[] }>('/api/staking/positions').catch(() => ({ positions: [] as StakingPosition[] })),
        apiFetch<{ trades?: SpotTrade[] }>('/api/trades').catch(() => ({ trades: [] as SpotTrade[] })),
      ]);
      if (cancelled) return;

      const pendingPrincipal = (presaleData.tickets || [])
        .filter((ticket) => ticket.result === 'PENDING')
        .reduce((sum, ticket) => sum + Number(ticket.principal_paid || 0), 0);
      const activePrincipal = (stakingData.positions || [])
        .filter((position) => position.status === 'ACTIVE')
        .reduce((sum, position) => sum + Number(position.principal_amount || 0), 0);

      setPresalePrincipal(Number(pendingPrincipal.toFixed(2)));
      setActiveStakePrincipal(Number(activePrincipal.toFixed(2)));
      setTrades(Array.isArray(tradesData?.trades) ? tradesData.trades : []);
    };

    loadAssetBalances().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user.id, ledger.length]);

  const switchMode = (tab: 'DEPOSIT' | 'WITHDRAW' | 'SEND') => {
    setActiveTab(tab);
    setNotice(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(file.type)) {
      setNotice({ type: 'err', text: 'Screenshot must be a PNG, JPG, GIF, or WebP image.' });
      return;
    }
    if (file.size > 2_000_000) {
      setNotice({ type: 'err', text: 'Payment screenshot must be smaller than 2 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNotice(null);
        setDepScreenshot(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const minDepositUsd = platformSettings?.minDepositUsd ?? 10;
  const maxDepositUsd = platformSettings?.maxDepositUsd ?? 100000;
  const minWithdrawUsd = platformSettings?.minWithdrawUsd ?? 10;
  const maxWithdrawUsd = platformSettings?.maxWithdrawUsd ?? 50000;
  const withdrawFeeUsd = platformSettings?.withdrawFeeUsd ?? 1.0;
  const sendFeeUsd = platformSettings?.sendFeeUsd ?? 0.2;

  const submitDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const val = Number(depAmount);
    if (!val || val < minDepositUsd) {
      setNotice({ type: 'err', text: `Minimum deposit is $${formatUsd(minDepositUsd)} USDT` });
      return;
    }
    if (val > maxDepositUsd) {
      setNotice({ type: 'err', text: `Maximum deposit per request is $${formatUsd(maxDepositUsd)} USDT` });
      return;
    }
    if (!depTrxId || depTrxId.trim().length < 5) {
      setNotice({ type: 'err', text: 'Valid Transaction ID (TrxID) is required' });
      return;
    }
    if (!depScreenshot) {
      setNotice({ type: 'err', text: 'Payment screenshot proof is required' });
      return;
    }
    setPendingAction('DEPOSIT');
  };

  const executeDeposit = async (auth: SensitiveActionAuthPayload) => {
    setDepBusy(true);
    try {
      await apiFetch('/api/deposits', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(depAmount),
          gateway: depGateway,
          trx_id: depTrxId,
          screenshot_data: depScreenshot,
          ...auth,
        }),
      });
      const submittedSnap = {
        amount: Number(depAmount),
        gateway: depGateway,
        officeId: activeDepInfo.officeId,
        trxId: depTrxId.trim(),
        submittedAt: new Date().toISOString(),
      };
      setPendingAction(null);
      setDepTrxId('');
      setSubmittedDepositReceipt(submittedSnap);
      setDepScreenshot('');
      setNotice({
        type: 'ok',
        text: 'Deposit submitted for verification. Main Balance credits automatically once confirmed.',
      });
      await Promise.all([loadFundingData(), onRefresh()]);
    } finally {
      setDepBusy(false);
    }
  };

  const submitWithdraw = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const amountVal = Number(wdrAmount);
    if (!amountVal || amountVal < minWithdrawUsd) {
      setNotice({ type: 'err', text: `Minimum withdrawal is $${formatUsd(minWithdrawUsd)} USDT` });
      return;
    }
    if (amountVal > maxWithdrawUsd) {
      setNotice({ type: 'err', text: `Maximum withdrawal per request is $${formatUsd(maxWithdrawUsd)} USDT` });
      return;
    }
    if (amountVal + withdrawFeeUsd > user.main_balance) {
      setNotice({
        type: 'err',
        text: `Insufficient Main Balance to cover withdrawal amount plus $${formatUsd(withdrawFeeUsd)} network fee`,
      });
      return;
    }
    if (!wdrDest || wdrDest.trim().length < 4) {
      setNotice({ type: 'err', text: 'Destination Binance/Bybit UID or address is required' });
      return;
    }
    setPendingAction('WITHDRAW');
  };

  const executeWithdraw = async (auth: SensitiveActionAuthPayload) => {
    setWdrBusy(true);
    try {
      const wRes = await apiFetch<{ withdrawal?: { id?: string } }>('/api/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(wdrAmount),
          gateway: wdrGateway,
          destination_address: wdrDest,
          proof_note: wdrNote,
          ...auth,
        }),
      });
      const wdrSnap = {
        amount: Number(wdrAmount),
        gateway: wdrGateway,
        destination: wdrDest.trim(),
        refId: wRes?.withdrawal?.id || `WD${Date.now().toString().slice(-10)}`,
        submittedAt: new Date().toISOString(),
      };
      setPendingAction(null);
      setWdrDest('');
      setWdrScreenshot('');
      setSubmittedWithdrawReceipt(wdrSnap);
      setWdrNote('');
      setNotice({
        type: 'ok',
        text: 'Withdrawal submitted. Funds have been placed on hold pending settlement.',
      });
      await Promise.all([loadFundingData(), onRefresh()]);
    } finally {
      setWdrBusy(false);
    }
  };

  const submitSend = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const amountVal = Number(sendAmount);
    if (!sendRecipient.trim()) {
      setNotice({ type: 'err', text: 'Valid recipient Email or User ID is required' });
      return;
    }
    if (!amountVal || amountVal <= 0) {
      setNotice({ type: 'err', text: 'Send amount must be greater than $0.00' });
      return;
    }
    if (amountVal <= sendFeeUsd) {
      setNotice({
        type: 'err',
        text: `Send amount must be greater than the $${formatUsd(sendFeeUsd)} fee so the recipient receives a positive amount`,
      });
      return;
    }
    if (amountVal > user.main_balance) {
      setNotice({
        type: 'err',
        text: `Insufficient Main Balance to cover send amount of $${formatUsd(amountVal)}`,
      });
      return;
    }
    setPendingAction('SEND');
  };

  const handleScannedRecipient = (raw: string) => {
    const recipient = parseScannedRecipient(raw, sendMethodTab);
    setSendQrScannerOpen(false);
    if (recipient) {
      setSendRecipient(recipient);
      setSuggestionsDismissedFor(recipient.trim().toLowerCase());
      setNotice({ type: 'ok', text: `Recipient filled from QR code: ${recipient}` });
    } else {
      setNotice({
        type: 'err',
        text:
          sendMethodTab === 'onchain'
            ? 'This QR code does not contain a crypto wallet address. Ask the recipient to show their wallet QR code and scan again.'
            : 'This QR code does not contain a Nepefy Pay ID, email or UID. Ask the recipient to show their Nepefy QR code and scan again.',
      });
    }
  };

  const executeSend = async (auth: SensitiveActionAuthPayload) => {
    setSendBusy(true);
    try {
      const res = await apiFetch<{ referenceId: string; recipient: UserProfile; amount: number }>(
        '/api/transfers/send',
        {
          method: 'POST',
          body: JSON.stringify({
            recipient: sendRecipient,
            amount: Number(sendAmount),
            note: sendNote,
            ...auth,
          }),
        }
      );
      setSubmittedSendReceipt({
        amount: Number(res.amount || recipientReceivesAmount),
        fee: sendFeeUsd,
        recipientLabel: `${res.recipient.full_name} (UID ${res.recipient.id})`,
        referenceId: res.referenceId,
        sentAt: new Date().toISOString(),
      });
      setPendingAction(null);
      setSendNote('');
      setNotice({
        type: 'ok',
        text: `Sent $${formatUsd(res.amount)} to ${res.recipient.full_name} (${res.recipient.id}) after $${formatUsd(sendFeeUsd)} fee. Ref: ${res.referenceId}`,
      });
      await onRefresh();
    } finally {
      setSendBusy(false);
    }
  };

  const activeDepBase = GATEWAY_INFO[depGateway];
  const activeDepInfo = {
    ...activeDepBase,
    officeId:
      depGateway === 'Binance'
        ? platformSettings?.binancePayId || activeDepBase.officeId
        : platformSettings?.bybitUid || activeDepBase.officeId,
  };
  const depMethodCfg = DEPOSIT_METHOD_CFG[depChannelTab];
  const depProcessPayId =
    depChannelTab === 'On-Chain'
      ? 'TX9kQ...m7Lp4W2r'
      : activeDepInfo.officeId || '—';
  const parsedDepAmount = Math.max(0, Number(depAmount) || 0);
  const parsedWdrAmount = Math.max(0, Number(wdrAmount) || 0);
  const parsedSendAmount = Math.max(0, Number(sendAmount) || 0);
  const recipientReceivesAmount = Math.max(0, Number((parsedSendAmount - sendFeeUsd).toFixed(2)));
  const totalWithdrawDebit = parsedWdrAmount > 0 ? parsedWdrAmount + withdrawFeeUsd : 0;
  const totalSendDebit = parsedSendAmount > 0 ? parsedSendAmount : 0;
  const projectedBalanceAfterDeposit = Number((user.main_balance + parsedDepAmount).toFixed(2));
  const depositBonusEnabled = platformSettings?.depositBonusEnabled === true;
  const depositBonusPct = Math.min(100, Math.max(0, Number(platformSettings?.depositBonusPct ?? 0)));
  const depositBonusMinUsd = Math.max(0, Number(platformSettings?.depositBonusMinUsd ?? 10));
  const depositBonusMaxUsd = Math.max(0, Number(platformSettings?.depositBonusMaxUsd ?? 0));
  const rawDepositBonus =
    depositBonusEnabled && depositBonusPct > 0 && parsedDepAmount >= depositBonusMinUsd
      ? Math.round(Math.round(parsedDepAmount * 100) * depositBonusPct / 100) / 100
      : 0;
  const estimatedDepositBonus =
    depositBonusMaxUsd > 0 ? Math.min(rawDepositBonus, depositBonusMaxUsd) : rawDepositBonus;
  const depositBonusEligible = depositBonusEnabled && depositBonusPct > 0 && estimatedDepositBonus > 0;
  const depAmountValid = parsedDepAmount >= minDepositUsd && parsedDepAmount <= maxDepositUsd;
  const depTrxValid = depTrxId.trim().length >= 5;
  const depProofValid = Boolean(depScreenshot);
  const projectedBalanceAfterWithdraw = Math.max(0, user.main_balance - totalWithdrawDebit);
  const projectedBalanceAfterSend = Math.max(0, user.main_balance - totalSendDebit);
  const maxWithdrawable = Math.max(0, Math.min(maxWithdrawUsd, Number((user.main_balance - withdrawFeeUsd).toFixed(2))));
  const maxSendable = Math.max(0, Number(user.main_balance.toFixed(2)));
  const mobileAssetRows: Array<{ bucket: string; value: number }> = [
    { bucket: 'Spot Trading', value: spotTradingBalance },
    { bucket: 'Token Launch', value: presalePrincipal },
    { bucket: 'Fixed Plan', value: activeStakePrincipal + Number(user.profit_balance || 0) },
    { bucket: 'Locked Funds', value: user.locked_balance },
    { bucket: 'Claimable', value: user.claimable_balance },
  ];
  const unifiedQueue: UnifiedQueueItem[] = [
    ...deposits.map((d) => ({
      kind: 'DEPOSIT' as const,
      id: `dep-${d.id}`,
      created_at: d.created_at,
      gateway: d.gateway,
      ref: d.trx_id,
      status: d.status,
      amount: d.amount,
      fee_usd: 0,
      screenshot_data: d.screenshot_data,
    })),
    ...withdrawals.map((w) => ({
      kind: 'WITHDRAW' as const,
      id: `wdr-${w.id}`,
      created_at: w.created_at,
      gateway: w.gateway,
      ref: w.destination_address,
      status: w.status,
      amount: w.amount,
      fee_usd: w.fee_usd ?? 0,
    })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const pendingQueueItems = unifiedQueue.filter(
    (item) => item.status !== 'APPROVED' && item.status !== 'REJECTED'
  );
  const pendingQueueTotal = pendingQueueItems.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const approvedDepositsTotal = deposits
    .filter((d) => d.status === 'APPROVED')
    .reduce((sum, d) => sum + Number(d.amount || 0), 0);
  const approvedWithdrawalsTotal = withdrawals
    .filter((w) => w.status === 'APPROVED')
    .reduce((sum, w) => sum + Number(w.amount || 0), 0);

  const settlementDurations = [...deposits, ...withdrawals]
    .filter((r) => r.status === 'APPROVED' && r.reviewed_at)
    .map(
      (r) =>
        (new Date(r.reviewed_at as string).getTime() - new Date(r.created_at).getTime()) / 60000,
    )
    .filter((mins) => Number.isFinite(mins) && mins >= 0);
  const avgSettlementMins = settlementDurations.length
    ? Math.max(
        1,
        Math.round(
          settlementDurations.reduce((sum, mins) => sum + mins, 0) / settlementDurations.length,
        ),
      )
    : null;

  const authorizeAction =
    pendingAction === 'DEPOSIT'
      ? executeDeposit
      : pendingAction === 'WITHDRAW'
      ? executeWithdraw
      : executeSend;

  return (
    <div className="obsidian-dashboard space-y-4">
      <h1 className="sr-only">Wallet</h1>

      {/* ============================ MOBILE (< 1024px) ============================ */}
      <div className="lg:hidden space-y-5 bg-black">
        {mobileWalletTab === 'HOME' ? (
          <div className="space-y-5 pb-4">
            {notice && notice.type === 'ok' && (
              <div
                className={`flex items-center justify-between gap-5 rounded-xl border px-4 py-3 text-xs ${
                  notice.type === 'ok'
                    ? 'border-[#10b981]/30 bg-[#10b981]/12 text-[#10b981]'
                    : 'border-[#ff6b6b]/30 bg-[#ff6b6b]/12 text-[#ff6b6b]'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 text-xs font-semibold text-[#f4f5f7] active:opacity-80"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <h1 className="font-display text-[20px] leading-[26px] font-bold text-[#f4f5f7]">My Assets</h1>
              <button
                type="button"
                onClick={() => onNavigateTab?.('history')}
                aria-label="Asset Analytics"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#a1a5b4] hover:text-[#ffb732] transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">pie_chart</span>
              </button>
            </div>

            {/* Total Asset Overview Card — Stitch My Assets */}
            {(() => {
              const profitVal = Number(user.profit_balance || 0);
              const profitPillTone =
                profitVal > 0
                  ? 'bg-[#10b981]/15 text-[#10b981] border-[#10b981]/25'
                  : profitVal < 0
                    ? 'bg-[#ff6b6b]/15 text-[#ff6b6b] border-[#ff6b6b]/25'
                    : 'bg-[#262d3f]/40 text-[#b2b7c7] border-[#262d3f]';
              const profitPillIcon =
                profitVal > 0 ? 'trending_up' : profitVal < 0 ? 'trending_down' : 'trending_flat';
              const profitPillText = hideBalance
                ? '••••'
                : `${profitVal > 0 ? '+' : profitVal < 0 ? '-' : ''}$${formatUsd(Math.abs(profitVal))} ${
                    profitVal < 0 ? 'Loss' : 'Profit'
                  }`;
              const totalAssetValue = Number(
                (
                  user.main_balance +
                  spotTradingBalance +
                  activeStakePrincipal +
                  presalePrincipal +
                  profitVal +
                  Number(user.bonus_balance || 0) +
                  user.locked_balance +
                  user.claimable_balance
                ).toFixed(2)
              );
              const lockedStaked = Math.max(0, totalAssetValue - user.main_balance);
              const totalAssetLocal = Number((totalAssetValue * fiatRatePerUsdt).toFixed(2));
              const allocation = [
                { key: 'spot', label: 'Spot', amount: spotTradingBalance, color: 'bg-[#ffb732]' },
                {
                  key: 'earn',
                  label: 'Yield & Fixed',
                  amount: activeStakePrincipal + profitVal,
                  color: 'bg-[#10b981]',
                },
                { key: 'ipo', label: 'IPO Shares', amount: presalePrincipal, color: 'bg-[#e59e1b]' },
                {
                  key: 'funding',
                  label: 'Funding',
                  amount: user.main_balance + Number(user.bonus_balance || 0) + user.locked_balance + user.claimable_balance,
                  color: 'bg-[#a1a5b4]',
                },
              ];
              const allocSum = allocation.reduce((s, it) => s + Math.max(0, it.amount), 0) || 1;
              return (
                <section className="rounded-xl bg-[#030304] p-5 border border-[#16181f] flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-label text-[12px] text-[#a1a5b4] uppercase tracking-wider">
                        Total Asset Value
                      </span>
                      <button
                        type="button"
                        onClick={() => setHideBalance((v) => !v)}
                        aria-label="Toggle balance visibility"
                        className="flex items-center justify-center text-[#a1a5b4] hover:text-[#ffb732] transition-colors"
                      >
                        <span className="material-symbols-outlined text-[16px] leading-none">
                          {hideBalance ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-label text-[12px] font-semibold tabular-nums ${profitPillTone}`}
                    >
                      <span className="material-symbols-outlined text-[14px] leading-none">
                        {profitPillIcon}
                      </span>
                      {profitPillText}
                    </span>
                  </div>

                  <div className="flex items-baseline gap-2">
                    <span className="font-display text-[32px] leading-[40px] font-bold tracking-tight text-[#f4f5f7] tabular-nums">
                      {hideBalance ? '••••••••' : `$${formatUsd(totalAssetValue)}`}
                    </span>
                    <span className="font-label text-[12px] text-[#a1a5b4] font-medium">USDT</span>
                  </div>
                  {!hideBalance && displayCurrency !== 'USD' && (
                    <p className="-mt-2 text-[12px] leading-[16px] text-[#a1a5b4] tabular-nums">
                      ≈ {formatFiatAmount(totalAssetLocal, displayCurrency)} {displayCurrency}
                    </p>
                  )}

                  <div className="grid grid-cols-2 gap-3 rounded-lg bg-[#000000]/70 px-3 py-2.5 border border-[#16181f]">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-label text-[12px] text-[#a1a5b4]">Available Balance</span>
                      <span className="font-body text-[14px] text-[#ffb732] font-semibold tabular-nums">
                        {hideBalance ? '••••' : `$${formatUsd(user.main_balance)}`}
                      </span>
                    </div>
                    <div className="flex flex-col gap-0.5 border-l border-[#16181f] pl-3">
                      <span className="font-label text-[12px] text-[#a1a5b4]">Locked / Staked</span>
                      <span className="font-body text-[14px] text-[#f4f5f7] font-semibold tabular-nums">
                        {hideBalance ? '••••' : `$${formatUsd(lockedStaked)}`}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <div className="w-full h-2 rounded-full bg-[#000000] overflow-hidden flex gap-0.5">
                      {allocation.map((it, idx) => (
                        <div
                          key={it.key}
                          className={`h-full ${it.color} ${idx === 0 ? 'rounded-l-full' : ''} ${
                            idx === allocation.length - 1 ? 'rounded-r-full' : ''
                          }`}
                          style={{ width: `${(Math.max(0, it.amount) / allocSum) * 100}%` }}
                        />
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px] leading-[16px]">
                      {allocation.map((it) => (
                        <div key={`legend-${it.key}`} className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-[#a1a5b4] truncate">
                            <span className={`w-2 h-2 shrink-0 rounded-full ${it.color}`} />
                            <span className="truncate">{it.label}</span>
                          </span>
                          <span className="text-[#f4f5f7] font-medium tabular-nums shrink-0">
                            {hideBalance ? '••' : `$${formatUsd(Math.max(0, it.amount))}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5 pt-1">
                    {(
                      [
                        {
                          label: 'Deposit',
                          icon: 'arrow_downward',
                          primary: true,
                          onClick: () => {
                            if (view === 'WALLET' && onOpenPayout) {
                              onOpenPayout('DEPOSIT');
                              return;
                            }
                            switchMode('DEPOSIT');
                            setMobileWalletTab('DEPOSIT');
                          },
                        },
                        {
                          label: 'Send',
                          icon: 'send',
                          primary: false,
                          onClick: () => {
                            if (view === 'WALLET' && onOpenPayout) {
                              onOpenPayout('SEND');
                              return;
                            }
                            switchMode('SEND');
                            setMobileWalletTab('SEND');
                          },
                        },
                        {
                          label: 'P2P',
                          icon: 'currency_exchange',
                          primary: false,
                          onClick: () => onNavigateTab?.('p2p'),
                        },
                      ] as const
                    ).map((act) => (
                      <button
                        key={act.label}
                        type="button"
                        onClick={act.onClick}
                        className={`flex flex-col items-center gap-1.5 py-2.5 rounded-xl font-semibold transition-transform active:scale-95 ${
                          act.primary
                            ? 'bg-[#ffb732] text-[#14161c]'
                            : 'bg-[#171b26] text-[#f4f5f7] border border-[#262d3f] hover:bg-[#262d3f]'
                        }`}
                      >
                        <span
                          className={`material-symbols-outlined text-[20px] leading-none ${
                            act.primary ? '' : 'text-[#ffb732]'
                          }`}
                        >
                          {act.icon}
                        </span>
                        <span className="font-label text-[12px] font-semibold">{act.label}</span>
                      </button>
                    ))}
                  </div>
                </section>
              );
            })()}

            {/* Account Category Filter Tabs & Search — Stitch My Assets */}
            <section className="flex flex-col gap-3">
              <div className="grid grid-cols-4 gap-1.5 bg-[#000000] p-1.5 rounded-xl border border-[#16181f]">
                {(
                  [
                    { key: 'ALL', label: 'All' },
                    { key: 'SPOT', label: 'Spot' },
                    { key: 'EARN', label: 'Earn' },
                    { key: 'IPO', label: 'IPO' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setMobileAssetTab(tab.key)}
                    className={`py-2 rounded-lg font-label text-[12px] font-semibold transition-colors ${
                      mobileAssetTab === tab.key
                        ? 'bg-[#ffb732] text-[#14161c]'
                        : 'text-[#b2b7c7] hover:text-[#f4f5f7]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="relative flex-1">
                  <span className="material-symbols-outlined text-[18px] text-[#a1a5b4] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    search
                  </span>
                  <input
                    type="text"
                    value={assetSearch}
                    onChange={(e) => setAssetSearch(e.target.value)}
                    placeholder="Search coin or token"
                    className="w-full h-10 bg-[#030304] text-[#f4f5f7] placeholder:text-[#6e7280] rounded-xl pl-9 pr-3 text-[14px] leading-[20px] border border-[#16181f] focus:outline-none focus:border-[#ffb732] transition-colors"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setHideSmallBalances((v) => !v)}
                  aria-pressed={hideSmallBalances}
                  className={`h-10 px-3 rounded-xl bg-[#030304] border flex items-center gap-1.5 font-label text-[12px] shrink-0 transition-colors ${
                    hideSmallBalances
                      ? 'border-[#ffb732]/50 text-[#ffb732]'
                      : 'border-[#16181f] text-[#a1a5b4] hover:text-[#f4f5f7]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px] leading-none">
                    {hideSmallBalances ? 'check_box' : 'check_box_outline_blank'}
                  </span>
                  <span>Hide &lt;$1</span>
                </button>
              </div>

              {(() => {
                type AssetRow = {
                  key: string;
                  iconSymbol: string;
                  title: string;
                  subtitle: string;
                  qtyText: string;
                  usdValue: number;
                  kind: 'bucket' | 'coin';
                  category: 'SPOT' | 'EARN' | 'IPO' | 'FUNDING';
                  changePct?: number | null;
                  badge?: { label: string; tone: 'gold' | 'green' };
                };

                const profitBalance = Number(user.profit_balance || 0);
                const bonusBalance = Number(user.bonus_balance || 0);
                const bucket = (
                  key: string,
                  title: string,
                  value: number,
                  category: AssetRow['category'] = 'FUNDING',
                  badge?: AssetRow['badge']
                ): AssetRow => ({
                  key,
                  iconSymbol: 'USDT',
                  title,
                  subtitle: 'Tether USD',
                  qtyText: `${formatUsd(value)} USDT`,
                  usdValue: value,
                  kind: 'bucket',
                  category,
                  badge,
                });

                const coinItems: AssetRow[] = holdings.map((h) => {
                  const livePrice = livePriceByAsset.get(h.asset) ?? h.avg_entry_price;
                  const mkt = markets.find((m) => m.base_asset === h.asset);
                  return {
                    key: `coin-${h.asset}`,
                    iconSymbol: h.asset,
                    title: h.asset,
                    subtitle: mkt?.name ? `${mkt.name} · Spot` : 'Spot / Open Order',
                    qtyText: `${Number(h.quantity || 0).toFixed(4)} ${h.asset}`,
                    usdValue: Number(h.quantity || 0) * Number(livePrice || 0),
                    kind: 'coin' as const,
                    category: 'SPOT' as const,
                    changePct: mkt ? Number(mkt.change_24h_pct || 0) : null,
                  };
                });
                coinItems.sort((a, b) => b.usdValue - a.usdValue);

                // Display order: Available, then Trade coins, then Stake / IPO /
                // Profit. Locked & Claimable appear only while they hold funds.
                const orderedItems: AssetRow[] = [
                  bucket('available', 'Available Balance', user.main_balance, 'FUNDING', {
                    label: 'Spot + Earn',
                    tone: 'green',
                  }),
                  ...coinItems,
                  bucket('stake', 'Fixed Plan', activeStakePrincipal, 'EARN', {
                    label: 'Yield',
                    tone: 'gold',
                  }),
                  bucket('ipo', 'Token Launch', presalePrincipal, 'IPO', {
                    label: 'IPO Share',
                    tone: 'gold',
                  }),
                  bucket('profit', 'Profit', profitBalance, 'EARN'),
                  ...(bonusBalance > 0
                    ? [bucket('bonus', 'Bonus Balance', bonusBalance, 'FUNDING')]
                    : []),
                  ...(escrowedLimitSellValue > 0
                    ? [bucket('open-orders', 'Open Limit Orders', escrowedLimitSellValue, 'SPOT')]
                    : []),
                  ...(openPositionEquity > 0
                    ? [bucket('open-positions', 'Open Positions', openPositionEquity, 'SPOT')]
                    : []),
                  ...(user.locked_balance > 0
                    ? [bucket('locked', 'Locked Funds', user.locked_balance, 'FUNDING')]
                    : []),
                  ...(user.claimable_balance > 0
                    ? [bucket('claimable', 'Claimable', user.claimable_balance, 'FUNDING')]
                    : []),
                ];

                const q = assetSearch.trim().toLowerCase();
                const visibleAssets = orderedItems.filter((item) => {
                  if (mobileAssetTab !== 'ALL' && item.category !== mobileAssetTab) return false;
                  if (hideSmallBalances && item.usdValue < 1) return false;
                  if (
                    q &&
                    !item.title.toLowerCase().includes(q) &&
                    !item.subtitle.toLowerCase().includes(q) &&
                    !item.iconSymbol.toLowerCase().includes(q)
                  )
                    return false;
                  return true;
                });

                if (visibleAssets.length === 0) {
                  return (
                    <div className="rounded-xl bg-[#030304] border border-[#16181f] px-4 py-6 text-center text-xs text-[#a1a5b4]">
                      {assetSearch.trim()
                        ? 'No matching assets found.'
                        : 'No assets to show — try turning off "Hide <$1".'}
                    </div>
                  );
                }

                return (
                  <div className="flex flex-col gap-3">
                    {visibleAssets.map((item) => (
                      <div
                        key={item.key}
                        className="rounded-xl bg-[#030304] border border-[#16181f] p-4 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <CryptoIcon
                            symbol={item.iconSymbol}
                            className="w-10 h-10 shrink-0 rounded-full bg-[#0a0b0e]"
                          />
                          <div className="flex flex-col min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-display text-[14px] leading-[20px] font-bold text-[#f4f5f7]">
                                {item.title}
                              </span>
                              {item.badge && (
                                <span
                                  className={`px-1.5 py-0.5 rounded font-label text-[11px] leading-[14px] ${
                                    item.badge.tone === 'gold'
                                      ? 'bg-[#ffb732]/15 text-[#ffb732]'
                                      : 'bg-[#0a0b0e] text-[#a1a5b4] border border-[#16181f]'
                                  }`}
                                >
                                  {item.badge.label}
                                </span>
                              )}
                            </div>
                            <span className="text-[12px] leading-[16px] text-[#a1a5b4] truncate">
                              {item.subtitle}
                              {item.changePct != null && (
                                <span
                                  className={`ml-1.5 font-semibold ${
                                    item.changePct > 0
                                      ? 'text-[#10b981]'
                                      : item.changePct < 0
                                        ? 'text-[#ff6b6b]'
                                        : 'text-[#a1a5b4]'
                                  }`}
                                >
                                  {item.changePct > 0 ? '+' : ''}
                                  {item.changePct.toFixed(2)}%
                                </span>
                              )}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-col items-end shrink-0">
                          <span
                            className={`font-body text-[14px] leading-[20px] font-semibold tabular-nums ${
                              item.changePct != null && item.changePct > 0
                                ? 'text-[#10b981]'
                                : item.changePct != null && item.changePct < 0
                                  ? 'text-[#ff6b6b]'
                                  : 'text-[#f4f5f7]'
                            }`}
                          >
                            {hideBalance ? '••••' : `$${formatUsd(item.usdValue)}`}
                          </span>
                          <span className="text-[12px] leading-[16px] text-[#a1a5b4] tabular-nums">
                            {hideBalance ? '••••' : item.qtyText}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </section>

          </div>
        ) : (
          /* ===================== Sub-flows: Deposit / Withdraw / Send ===================== */
          <div className="space-y-4">
                        <div className="h-14 flex items-center justify-between -mt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-label="Go back"
                  onClick={() => {
                    if (view === 'PAYOUT') onNavigateTab?.('funding');
                    else setMobileWalletTab('HOME');
                  }}
                  className="w-10 h-10 -ml-2 flex items-center justify-center text-on-surface hover:text-primary rounded-full"
                >
                  <span className="material-symbols-outlined">arrow_back</span>
                </button>
                <h1 className="text-[18px] leading-[24px] font-semibold text-on-surface">
                  {mobileWalletTab === 'DEPOSIT'
                    ? 'Deposit USDT'
                    : mobileWalletTab === 'WITHDRAW'
                      ? 'Withdraw USDT'
                      : 'Send USDT'}
                </h1>
              </div>
              {mobileWalletTab === 'SEND' ? (
                <button
                  type="button"
                  aria-label="Profile"
                  onClick={() => onNavigateTab?.('profile')}
                  className="flex h-11 w-11 items-center justify-center rounded-full"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-on-primary">
                    <span className="material-symbols-outlined text-[18px]">person</span>
                  </span>
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Support"
                    onClick={() =>
                      setNotice({
                        type: 'ok',
                        text:
                          mobileWalletTab === 'DEPOSIT'
                            ? 'Send USDT to the official ID above, then enter the Order ID / TxID and upload your screenshot.'
                            : 'Enter your Binance Pay ID or Bybit UID, choose your withdrawal amount, and submit for 5–15 min processing.',
                      })
                    }
                    className="w-10 h-10 flex items-center justify-center text-on-surface-variant hover:text-primary rounded-full transition-all"
                  >
                    <span className="material-symbols-outlined text-[20px]">help_outline</span>
                  </button>
                  <button
                    type="button"
                    aria-label="History"
                    onClick={() => {
                      setMobileWalletTab('HOME');
                      setTimeout(() => {
                        openMobileHistory();
                      }, 100);
                    }}
                    className="w-10 h-10 flex items-center justify-center text-on-surface-variant hover:text-primary rounded-full transition-all"
                  >
                    <span className="material-symbols-outlined text-[20px]">history</span>
                  </button>
                </div>
              )}
            </div>

            {notice && notice.type === 'ok' && (
              <div
                className={`flex items-center justify-between gap-5 rounded-xl border px-4 py-3 text-xs ${
                  notice.type === 'ok'
                    ? 'border-[#10b981]/30 bg-[#10b981]/12 text-[#10b981]'
                    : 'border-[#ff6b6b]/30 bg-[#ff6b6b]/12 text-[#ff6b6b]'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 text-xs font-semibold text-[#f4f5f7] active:opacity-80"
                >
                  Dismiss
                </button>
              </div>
            )}

            {mobileWalletTab === 'DEPOSIT' && (
              <form onSubmit={submitDeposit} className="flex flex-col w-full gap-4 pb-8">
                {/* Platform Selector Tabs */}
                <div className="flex flex-col gap-1">
                  <div className="grid grid-cols-3 gap-1 bg-[#0a0b0e] p-1 rounded-xl border border-[#030304]">
                    {(
                      [
                        { key: 'Binance', label: 'Binance Pay', icon: 'currency_exchange' },
                        { key: 'Bybit', label: 'Bybit UID', icon: 'account_balance_wallet' },
                        { key: 'On-Chain', label: 'On-Chain', icon: 'link' },
                      ] as const
                    ).map((tab) => {
                      const active = depChannelTab === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => {
                            setDepChannelTab(tab.key);
                            if (tab.key === 'Binance' || tab.key === 'Bybit') {
                              setDepGateway(tab.key);
                            }
                            setCopiedOfficeId(false);
                            setNotice(null);
                          }}
                          className={`py-4 px-2 rounded-lg text-[14px] leading-[20px] flex items-center justify-center gap-2 transition-all ${
                            active
                              ? 'bg-[#ffb732] text-[#14161c] shadow-sm font-semibold'
                              : 'text-[#b2b7c7] hover:text-[#f4f5f7] font-medium'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]">{tab.icon}</span>
                          <span className="truncate">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Process card: User → Admin transfer steps */}
                <div className="bg-[#11141c] rounded-xl p-3.5 flex flex-col gap-3 border border-[#262d3f]/60 shadow-sm">
                  {/* Title row */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-[#ffb732] animate-pulse"></span>
                      <span className="text-[14px] leading-[20px] font-semibold text-[#f4f5f7]">
                        {depMethodCfg.processTitle}
                      </span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#ffb732]/15 text-[#ffb732] text-[10px] font-semibold border border-[#ffb732]/20">
                      0% Fee
                    </span>
                  </div>
                  {/* 3 steps */}
                  <div className="grid grid-cols-3 gap-1.5 bg-[#171b26] p-2.5 rounded-lg border border-white/10 text-center">
                    {depMethodCfg.stepLabels.map((label, idx) => (
                      <div key={label} className="flex flex-col items-center gap-1">
                        <span className="w-5 h-5 rounded-full bg-[#ffb732] text-[#14161c] text-[10px] font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span className="text-[10px] leading-[14px] text-[#f4f5f7] font-medium">
                          {label}
                        </span>
                      </div>
                    ))}
                  </div>
                  {/* Admin Account Box */}
                  <div className="flex flex-col gap-2 bg-[#171b26] p-3 rounded-lg border border-white/10">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] leading-[14px] text-[#b2b7c7]">
                        {depMethodCfg.idLabel}
                      </span>
                      <span className="text-[12px] leading-[16px] text-[#f4f5f7] font-medium">
                        {depMethodCfg.companyName}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[#11141c] px-3 py-2 rounded-lg border border-[#262d3f]/60">
                      <span className="text-[15px] leading-[20px] text-[#ffb732] font-bold tracking-wide truncate">
                        {depProcessPayId || '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyOfficeId(depProcessPayId)}
                        className="px-3 py-1.5 rounded bg-[#ffb732] text-[#14161c] flex items-center gap-1 text-[11px] font-bold transition-all active:scale-95 shrink-0"
                      >
                        <span className="material-symbols-outlined text-[14px]">
                          {copiedOfficeId ? 'check' : 'content_copy'}
                        </span>
                        <span>{copiedOfficeId ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                  {/* Hint */}
                  <p className="text-[11px] leading-snug text-[#b2b7c7]">
                    {depMethodCfg.hint}
                  </p>
                </div>

                {/* Compact Deposit Verification Form */}
                <div className="bg-[#11141c] rounded-xl p-3.5 flex flex-col gap-3 border border-[#262d3f]/60 shadow-sm">
                  {/* Deposit Amount */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[14px] leading-[20px] font-medium text-[#f4f5f7]">
                        Deposit Amount
                      </label>
                      <span className="text-[11px] leading-[14px] text-[#ffb732] font-medium">
                        Min {formatUsd(minDepositUsd)} USDT
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        min={minDepositUsd}
                        max={maxDepositUsd}
                        step="0.01"
                        required
                        value={depAmount}
                        onChange={(e) => setDepAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full h-11 bg-[#171b26] text-[#f4f5f7] placeholder:text-[#8a91a4] rounded-xl px-3.5 pr-14 text-[14px] font-semibold border border-white/15 focus:outline-none focus:border-[#ffb732] transition-all"
                      />
                      <span className="absolute right-3.5 text-[11px] leading-[14px] text-[#b2b7c7] font-semibold">
                        USDT
                      </span>
                    </div>
                    {/* Quick Select Chips */}
                    <div className="grid grid-cols-4 gap-2">
                      {[50, 100, 500, 1000].map((preset) => {
                        const isActive = Number(depAmount) === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDepAmount(String(preset))}
                            className={`py-1.5 rounded-lg text-[12px] leading-[16px] font-medium transition-all ${
                              isActive
                                ? 'bg-[#ffb732] text-[#14161c] font-semibold'
                                : 'bg-[#171b26] border border-white/10 text-[#f4f5f7] hover:bg-[#ffb732] hover:text-[#14161c]'
                            }`}
                          >
                            {'$' + preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Order ID / TxID */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[14px] leading-[20px] font-medium text-[#f4f5f7]">
                        {depMethodCfg.orderIdLabel}
                      </label>
                      <span className="text-[11px] leading-[14px] text-[#b2b7c7]">
                        {depMethodCfg.orderIdHint}
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        required
                        value={depTrxId}
                        onChange={(e) => setDepTrxId(e.target.value)}
                        placeholder={depMethodCfg.orderIdPlaceholder}
                        className="w-full h-11 bg-[#171b26] text-[#f4f5f7] placeholder:text-[#8a91a4] rounded-xl px-3.5 pr-16 text-[12px] font-mono border border-white/15 focus:outline-none focus:border-[#ffb732] transition-all"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const clip = await navigator.clipboard.readText();
                            if (clip) setDepTrxId(clip.trim());
                          } catch {
                            setNotice({ type: 'err', text: 'Clipboard access unavailable. Please paste manually.' });
                          }
                        }}
                        className="absolute right-2 px-2.5 py-1 rounded-lg bg-[#1e2433] border border-white/10 text-[#ffb732] hover:bg-[#ffb732] hover:text-[#14161c] text-[11px] font-semibold transition-all"
                      >
                        Paste
                      </button>
                    </div>
                  </div>

                  {/* Upload Payment Screenshot row */}
                  <div
                    className="border border-dashed border-white/20 hover:border-[#ffb732]/60 bg-[#171b26]/70 rounded-xl px-3.5 py-3 flex items-center justify-between gap-3 cursor-pointer transition-all hover:bg-[#171b26] group"
                    onClick={() => {
                      const input = document.getElementById('dep-file-input') as HTMLInputElement | null;
                      input?.click();
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-lg bg-[#1e2433] group-hover:bg-[#ffb732]/20 flex items-center justify-center text-[#ffb732] shrink-0">
                        <span className="material-symbols-outlined text-[20px]">cloud_upload</span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[14px] leading-[20px] font-medium text-[#f4f5f7] truncate">
                          Upload Payment Screenshot
                        </div>
                        <div className="text-[11px] leading-[14px] text-[#b2b7c7] truncate">
                          JPG, PNG (Max 5MB) • Pay ID visible
                        </div>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-[#363022] text-[#ffb732] text-[11px] font-semibold shrink-0">
                      Upload
                    </span>
                  </div>
                  {/* Hidden file input for the upload row */}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                    id="dep-file-input"
                  />
                  {depScreenshot && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#16181f] bg-black px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={depScreenshot}
                          alt="Uploaded deposit receipt"
                          className="h-9 w-14 shrink-0 rounded border border-[#16181f] bg-surface object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setPreviewImage(depScreenshot)}
                          className="truncate text-xs font-semibold text-primary"
                        >
                          Preview Receipt
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDepScreenshot('')}
                        className="shrink-0 text-xs font-medium text-on-surface-variant hover:text-error"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                {/* Submit Action CTA */}
                <div className="flex flex-col gap-1.5 pt-0.5">
                  <button
                    type="submit"
                    disabled={depBusy}
                    className="w-full h-11 rounded-full bg-[#ffb732] hover:bg-[#ffd070] text-[#14161c] font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-md transition-all active:scale-95 disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[18px]">send</span>
                    <span>{depBusy ? <LoadingBars /> : 'Submit Deposit for Verification'}</span>
                  </button>
                  <div className="flex items-center justify-between px-1 text-label-sm text-on-surface-variant">
                    <span>
                      Verified within <strong className="text-[#f4f5f7]">5–15 mins</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileWalletTab('HOME');
                        setTimeout(() => {
                          openMobileHistory();
                        }, 100);
                      }}
                      className="text-[#ffb732] hover:underline font-medium flex items-center gap-1"
                    >
                      <span className="material-symbols-outlined text-[14px]">receipt_long</span>
                      <span>Deposit History</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {mobileWalletTab === 'WITHDRAW' && (
              <form onSubmit={submitWithdraw} className="flex flex-col w-full gap-4 pb-6">
                {/* Platform Selector Tabs */}
                <div className="flex flex-col gap-1">
                  <div className="grid grid-cols-3 gap-1 bg-[#0a0b0e] p-1 rounded-xl border border-[#030304]">
                    {(
                      [
                        { key: 'Binance', label: 'Binance Pay', icon: 'currency_exchange' },
                        { key: 'Bybit', label: 'Bybit UID', icon: 'account_balance_wallet' },
                        { key: 'On-Chain', label: 'On-Chain', icon: 'link' },
                      ] as const
                    ).map((tab) => {
                      const active = wdrChannelTab === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => {
                            setWdrChannelTab(tab.key);
                            if (tab.key === 'Binance' || tab.key === 'Bybit') {
                              setWdrGateway(tab.key);
                              setNotice(null);
                            } else {
                              setNotice({
                                type: 'ok',
                                text: 'On-Chain direct withdrawals are coming soon. Use Binance Pay or Bybit UID.',
                              });
                            }
                          }}
                          className={`py-4 px-2 rounded-lg text-[14px] leading-[20px] flex items-center justify-center gap-2 transition-all ${
                            active
                              ? 'bg-[#ffb732] text-[#14161c] shadow-sm font-semibold'
                              : 'text-[#b2b7c7] hover:text-[#f4f5f7] font-medium'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]">{tab.icon}</span>
                          <span className="truncate">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 1: Enter Your Pay ID */}
                <div className="bg-black rounded-2xl p-4 flex flex-col gap-3 border border-[#16181f] shadow-lg">
                  <h2 className="text-[17px] leading-[22px] font-semibold text-on-surface">
                    Step 1: Enter Your Pay ID
                  </h2>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="mob-wdr-dest"
                      className="text-[12px] leading-[16px] font-medium text-on-surface-variant"
                    >
                      Your Binance Pay ID / Bybit UID
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="mob-wdr-dest"
                        type="text"
                        required
                        value={wdrDest}
                        onChange={(e) => setWdrDest(e.target.value)}
                        placeholder="Enter Pay ID or UID"
                        className="w-full h-12 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-20 text-[14px] font-mono border border-[#16181f] focus:outline-none focus:border-primary-container transition-all"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const clip = await navigator.clipboard.readText();
                            if (clip) setWdrDest(clip.trim());
                          } catch {
                            setNotice({ type: 'err', text: 'Clipboard access unavailable. Please paste manually.' });
                          }
                        }}
                        className="absolute right-1 inline-flex min-h-[44px] items-center px-3.5 py-2 rounded-lg bg-[#030304] text-primary hover:bg-primary hover:text-on-primary text-[12px] leading-[16px] transition-all font-semibold"
                      >
                        Paste
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 2: Enter Withdraw Amount */}
                <div className="flex flex-col gap-3 bg-black rounded-2xl p-4 border border-[#16181f] shadow-lg">
                  <h2 className="text-[17px] leading-[22px] font-semibold text-on-surface">
                    Step 2: Enter Withdraw Amount
                  </h2>

                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="mob-wdr-amount"
                        className="text-[12px] leading-[16px] font-medium text-on-surface-variant"
                      >
                        Amount (Min ${formatUsd(minWithdrawUsd)} USDT)
                      </label>
                      <span className="text-[11px] leading-[14px] text-on-surface-variant">
                        Available:{' '}
                        <span className="text-primary font-semibold tabular-nums font-mono-tabular">
                          ${formatUsd(user.main_balance)} USDT
                        </span>
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <input
                        id="mob-wdr-amount"
                        type="number"
                        min={minWithdrawUsd}
                        max={maxWithdrawUsd}
                        step="0.01"
                        required
                        value={wdrAmount}
                        onChange={(e) => setWdrAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full h-14 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-28 text-[20px] font-bold border border-[#16181f] focus:outline-none focus:border-primary-container transition-all tabular-nums font-mono-tabular"
                      />
                      <div className="absolute right-3 flex items-center gap-2">
                        <span className="text-[14px] leading-[20px] text-on-surface-variant font-semibold">USDT</span>
                        <button
                          type="button"
                          onClick={() => setWdrAmount(String(maxWithdrawable))}
                          className="px-2.5 py-1 rounded-lg bg-primary-container/20 text-primary hover:bg-primary-container hover:text-on-primary-container text-[11px] leading-[14px] font-bold transition-all"
                        >
                          MAX
                        </button>
                      </div>
                    </div>

                    {/* Quick Select Chips */}
                    <div className="grid grid-cols-4 gap-2 pt-1">
                      {[50, 100, 500, 1000].map((preset) => {
                        const isActive = Number(wdrAmount) === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setWdrAmount(String(preset))}
                            className={`py-2.5 rounded-xl text-[14px] leading-[20px] font-semibold transition-all active:scale-95 ${
                              isActive
                                ? 'bg-primary-container text-on-primary-container'
                                : 'bg-[#030304] text-on-surface hover:bg-primary-container hover:text-on-primary-container'
                            }`}
                          >
                            {'$' + preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Reference / Note */}
                  <div className="flex flex-col gap-1 pt-1">
                    <label
                      htmlFor="mob-wdr-note"
                      className="text-[12px] leading-[16px] font-medium text-on-surface-variant"
                    >
                      Reference / Note (Optional)
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="mob-wdr-note"
                        type="text"
                        value={wdrNote}
                        onChange={(e) => setWdrNote(e.target.value)}
                        placeholder="Enter reference or note"
                        className="w-full h-12 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-20 text-[14px] font-mono border border-[#16181f] focus:outline-none focus:border-primary-container transition-all"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const clip = await navigator.clipboard.readText();
                            if (clip) setWdrNote(clip.trim());
                          } catch {
                            setNotice({ type: 'err', text: 'Clipboard access unavailable. Please paste manually.' });
                          }
                        }}
                        className="absolute right-1 inline-flex min-h-[44px] items-center px-3.5 py-2 rounded-lg bg-[#030304] text-primary hover:bg-primary hover:text-on-primary text-[12px] leading-[16px] transition-all font-semibold"
                      >
                        Paste
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 3: Upload Screenshot */}
                <div className="flex flex-col gap-3 bg-black rounded-2xl p-4 border border-[#16181f] shadow-lg">
                  <h2 className="text-[17px] leading-[22px] font-semibold text-on-surface">
                    Step 3: Upload Screenshot
                  </h2>
                  <label className="border-2 border-dashed border-[#16181f] hover:border-primary/60 bg-black/70 rounded-2xl py-8 px-4 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-all hover:bg-black group">
                    <div className="w-14 h-14 rounded-full bg-[#030304] group-hover:bg-primary-container/20 flex items-center justify-center text-primary transition-all">
                      <span className="material-symbols-outlined text-[32px]">cloud_upload</span>
                    </div>
                    <span className="text-[14px] leading-[20px] text-on-surface font-medium">
                      {wdrScreenshot
                        ? 'Pay ID screenshot attached · Tap to replace'
                        : 'Tap here to upload your Pay ID screenshot'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        if (file.size > 2_000_000) {
                          setNotice({ type: 'err', text: 'Screenshot must be smaller than 2 MB.' });
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === 'string') setWdrScreenshot(reader.result);
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="hidden"
                    />
                  </label>
                  {wdrScreenshot && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#16181f] bg-black px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={wdrScreenshot}
                          alt="Uploaded Pay ID screenshot"
                          className="h-9 w-14 shrink-0 rounded border border-[#16181f] bg-surface object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setPreviewImage(wdrScreenshot)}
                          className="truncate text-xs font-semibold text-primary"
                        >
                          Preview Screenshot
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWdrScreenshot('')}
                        className="shrink-0 text-xs font-medium text-on-surface-variant hover:text-error"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                {/* Withdraw Summary */}
                <div className="bg-black rounded-2xl p-4 flex flex-col gap-2 border border-[#16181f] shadow-lg">
                  <h3 className="text-[17px] leading-[22px] font-semibold text-on-surface">Withdraw Summary</h3>
                  <div className="flex items-center justify-between text-[12px] leading-[16px]">
                    <span className="text-on-surface-variant">Withdraw Amount</span>
                    <span className="text-on-surface font-medium tabular-nums font-mono-tabular">
                      ${formatUsd(parsedWdrAmount)} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[12px] leading-[16px]">
                    <span className="text-on-surface-variant">Network Fee</span>
                    <span className="text-secondary font-medium tabular-nums font-mono-tabular">
                      {withdrawFeeUsd <= 0 ? '$0.00 USDT (Free)' : `$${formatUsd(withdrawFeeUsd)} USDT`}
                    </span>
                  </div>
                  <div className="h-px bg-[#030304]/60 my-1" />
                  <div className="flex items-center justify-between text-[14px] leading-[20px] font-bold">
                    <span className="text-on-surface">You Will Receive</span>
                    <span className="text-primary tabular-nums font-mono-tabular">
                      ${formatUsd(parsedWdrAmount)} USDT
                    </span>
                  </div>
                </div>

                {/* Simple Footer & Submit */}
                <div className="flex flex-col items-center gap-2 pt-1">
                  <p className="text-[12px] leading-[16px] text-on-surface-variant text-center">
                    USDT will be sent to your account in 5–15 minutes.
                  </p>
                  <button
                    type="submit"
                    disabled={wdrBusy}
                    className="w-full py-3.5 rounded-xl bg-primary-container hover:bg-primary text-on-primary-container text-[16px] leading-[22px] font-bold flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 disabled:opacity-50"
                  >
                    <span>{wdrBusy ? <LoadingBars /> : 'Submit Withdraw'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileWalletTab('HOME');
                      setTimeout(() => {
                        openMobileHistory();
                      }, 100);
                    }}
                    className="inline-flex min-h-[44px] items-center px-2 py-2 text-on-surface-variant hover:text-primary text-[12px] leading-[16px] font-medium transition-all"
                  >
                    View Withdraw History
                  </button>
                </div>
              </form>
            )}

            {mobileWalletTab === 'SEND' && (
              <form onSubmit={submitSend} className="flex w-full flex-col space-y-3 pb-8 -mt-1">
                {/* Asset & available balance card */}
                <div className="relative flex w-full items-center justify-between overflow-hidden rounded-xl bg-surface-container p-4 shadow-sm">
                  <div className="pointer-events-none absolute -bottom-4 -right-4 h-24 w-24 rounded-full bg-primary/5 blur-xl" />
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-secondary-container/20">
                      <CryptoIcon symbol="USDT" className="h-7 w-7" />
                    </div>
                    <div>
                      <div className="flex items-center gap-1">
                        <span className="text-[18px] leading-[24px] font-semibold text-on-surface">Tether</span>
                        <span className="rounded bg-surface-high px-1.5 py-0.5 text-[11px] leading-[14px] font-medium text-primary">
                          USDT
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] leading-[16px] text-on-surface-variant">
                        Available:{' '}
                        <span className="text-[12px] leading-[16px] font-semibold tabular-nums text-on-surface">
                          {formatUsd(user.main_balance)}
                        </span>{' '}
                        USDT
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Send history"
                    onClick={() => {
                      setMobileWalletTab('HOME');
                      setTimeout(() => {
                        openMobileHistory();
                      }, 100);
                    }}
                    className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-high text-on-surface-variant transition-colors hover:text-primary"
                  >
                    <span className="material-symbols-outlined text-[18px]">history</span>
                  </button>
                </div>

                {/* Transfer method selector */}
                <div className="flex w-full items-center rounded-xl border border-white/10 bg-surface-container-low p-1">
                  {(
                    [
                      { key: 'internal' as const, icon: 'bolt', label: 'Pay ID / Email' },
                      { key: 'onchain' as const, icon: 'toll', label: 'Crypto Address' },
                    ]
                  ).map((tab) => {
                    const active = sendMethodTab === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => {
                          setSendMethodTab(tab.key);
                          setNotice(null);
                          setShowSendAddressBook(false);
                        }}
                        className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border py-2 text-[12px] leading-[16px] transition-all duration-200 ${
                          active
                            ? 'border-primary/50 bg-primary/15 font-semibold text-primary shadow-sm'
                            : 'border-transparent font-medium text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[16px]">{tab.icon}</span>
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Recipient */}
                <div className="w-full space-y-3 rounded-xl bg-surface-container p-4">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="mob-send-recipient-lookup"
                      className="block text-[12px] leading-[16px] font-medium text-on-surface-variant"
                    >
                      {sendMethodTab === 'internal'
                        ? 'Send to Pay ID / Email / Phone'
                        : 'Send to Crypto Address'}
                    </label>
                    {sendMethodTab === 'internal' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowSendAddressBook((v) => !v);
                          setRecipientFocused(false);
                        }}
                        className="flex items-center gap-0.5 text-[11px] leading-[14px] font-medium text-primary hover:underline"
                      >
                        <span className="material-symbols-outlined text-[14px]">contacts</span>
                        <span>Address Book</span>
                      </button>
                    )}
                  </div>
                  <div
                    className={`relative flex items-center gap-1 rounded-xl border bg-surface-high py-1.5 pl-3 pr-2 transition-colors ${
                      matchedRecipient
                        ? 'border-secondary/70'
                        : 'border-white/15 focus-within:border-primary/80'
                    }`}
                  >
                    <input
                      id="mob-send-recipient-lookup"
                      name="nepefy_mob_recipient_query"
                      type="search"
                      required
                      autoComplete="new-password"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      data-lpignore="true"
                      data-1p-ignore="true"
                      data-form-type="other"
                      value={sendRecipient}
                      onChange={(e) => {
                        handleSendRecipientChange(e.target.value);
                        setShowSendAddressBook(false);
                      }}
                      onFocus={() => {
                        setRecipientFocused(true);
                        setShowSendAddressBook(false);
                      }}
                      onBlur={() => setRecipientFocused(false)}
                      placeholder={
                        sendMethodTab === 'internal'
                          ? 'Enter Pay ID or email'
                          : 'Enter crypto wallet address'
                      }
                      className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[14px] leading-[20px] text-on-surface outline-none placeholder:text-on-surface-variant/70 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden"
                    />
                    {matchedRecipient && (
                      <CheckCircle2
                        aria-label="Recipient verified"
                        className="h-4 w-4 shrink-0 text-[#10b981]"
                      />
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const clip = await navigator.clipboard.readText();
                          if (clip && clip.trim()) {
                            handleSendRecipientChange(clip.trim());
                            setSuggestionsDismissedFor(clip.trim().toLowerCase());
                            setShowSendAddressBook(false);
                            setNotice(null);
                          }
                        } catch {
                          setNotice({
                            type: 'err',
                            text: 'Clipboard access unavailable. Please paste manually.',
                          });
                        }
                      }}
                      className="shrink-0 rounded-md border border-white/10 bg-surface-high px-2.5 py-1 text-[11px] leading-[14px] font-semibold text-primary transition-colors hover:bg-surface-container-high"
                    >
                      Paste
                    </button>
                    <button
                      type="button"
                      aria-label="Scan recipient QR"
                      onClick={() => setSendQrScannerOpen(true)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-on-surface-variant transition-colors hover:text-primary active:scale-95"
                    >
                      <span className="material-symbols-outlined text-[20px]">qr_code_scanner</span>
                    </button>
                    {showSendAddressBook && sendMethodTab === 'internal' && (
                      <div
                        role="listbox"
                        aria-label="Address book"
                        className="absolute inset-x-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-lg border border-outline bg-[#0a0c10] shadow-2xl"
                      >
                        {recentRecipients.length === 0 ? (
                          <div className="px-3 py-3 text-[11px] leading-[16px] text-on-surface-variant">
                            No recent recipients yet.
                          </div>
                        ) : (
                          recentRecipients.map((recipient) => (
                            <button
                              key={recipient.identifier}
                              type="button"
                              role="option"
                              aria-selected={false}
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setSendRecipient(recipient.identifier);
                                setSuggestionsDismissedFor(recipient.identifier.trim().toLowerCase());
                                setShowSendAddressBook(false);
                                setNotice(null);
                              }}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-surface-high"
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-[13px] leading-[18px] font-semibold text-on-surface">
                                  {recipient.name}
                                </span>
                                <span className="block truncate text-[11px] leading-[14px] text-on-surface-variant">
                                  {recipient.identifier}
                                </span>
                              </span>
                              <span className="material-symbols-outlined text-[16px] text-primary">
                                north_west
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                    {showRecipientSuggestions && (
                      <div
                        role="listbox"
                        aria-label="Matching recipients"
                        className="absolute inset-x-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-lg border border-outline bg-[#0a0c10] shadow-2xl"
                      >
                        {recipientSuggestions.map((suggestion, index) => (
                          <button
                            key={suggestion.id || suggestion.email}
                            type="button"
                            role="option"
                            aria-selected={false}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              selectRecipientSuggestion(suggestion);
                            }}
                            className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-surface-high"
                          >
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                              style={{
                                backgroundColor:
                                  RECENT_AVATAR_COLORS[index % RECENT_AVATAR_COLORS.length],
                              }}
                            >
                              {recentRecipientInitials(suggestion.full_name || suggestion.email)}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] leading-[18px] font-semibold text-on-surface">
                                {suggestion.full_name || suggestion.email}
                              </span>
                              <span className="block truncate text-[11px] leading-[14px] text-on-surface-variant">
                                {suggestion.email}
                              </span>
                            </span>
                            {suggestion.uid && (
                              <span className="shrink-0 font-mono-tabular text-[10px] tabular-nums text-on-surface-variant">
                                UID {suggestion.uid}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {sendMethodTab === 'internal' && recentRecipients.length > 0 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] leading-[16px] font-medium text-on-surface-variant">
                          Recent Transfers
                        </span>
                        <span className="text-[11px] leading-[14px] text-on-surface-variant/70">Tap to fill</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {recentRecipients.map((recipient, index) => (
                          <button
                            key={recipient.identifier}
                            type="button"
                            aria-label={`Fill recipient ${recipient.name}`}
                            onClick={() => {
                              setSendRecipient(recipient.identifier);
                              setSuggestionsDismissedFor(recipient.identifier.trim().toLowerCase());
                            }}
                            className="flex min-w-0 items-center gap-2 rounded-lg bg-surface-high px-2.5 py-2 text-left transition-all hover:bg-surface-container-high active:scale-95"
                          >
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                              style={{
                                backgroundColor: RECENT_AVATAR_COLORS[index % RECENT_AVATAR_COLORS.length],
                              }}
                            >
                              {recentRecipientInitials(recipient.name)}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate text-[12px] leading-[16px] font-semibold text-on-surface">
                                {recipient.name}
                              </span>
                              <span className="block truncate text-[10px] leading-[14px] text-on-surface-variant">
                                {/^\d+$/.test(recipient.identifier)
                                  ? `UID ${recipient.identifier}`
                                  : recipient.identifier}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-1 pt-0.5 text-[11px] leading-[14px] text-on-surface-variant">
                    <span
                      className="material-symbols-outlined text-[14px] text-secondary"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      check_circle
                    </span>
                    <span>
                      {sendMethodTab === 'internal'
                        ? 'Instant internal transfer without network confirmation delays'
                        : 'Supported networks: TRON (TRC20), BNB Chain, Ethereum'}
                    </span>
                  </div>
                </div>

                {/* Amount */}
                <div className="w-full space-y-3 rounded-xl bg-surface-container p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-[16px] font-medium text-on-surface-variant">
                      Withdrawal Amount
                    </span>
                    <span className="text-[11px] leading-[14px] text-on-surface-variant">
                      24h Limit: 500,000 USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-surface-high px-3 py-2.5 transition-colors focus-within:border-primary/80">
                    <div className="flex min-w-0 flex-1 items-baseline pr-2">
                      <input
                        type="text"
                        min="0.01"
                        step="0.01"
                        required
                        inputMode="decimal"
                        value={sendAmount}
                        onChange={(e) => setSendAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full min-w-0 border-0 bg-transparent p-0 text-[32px] leading-[40px] font-bold tracking-[-0.02em] tabular-nums text-on-surface outline-none [appearance:textfield] placeholder:text-on-surface-variant/50 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <div className="flex items-center gap-1 rounded-lg border border-white/10 bg-surface-highest px-2.5 py-1.5 text-on-surface">
                        <span className="material-symbols-outlined text-[16px] text-secondary">
                          monetization_on
                        </span>
                        <span className="text-[16px] leading-[22px] font-semibold">USDT</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSendAmount(String(maxSendable))}
                        className="rounded-lg border border-white/10 bg-surface-highest px-2.5 py-1.5 text-[12px] leading-[16px] font-bold text-primary transition-colors hover:bg-surface-high active:scale-95"
                      >
                        MAX
                      </button>
                    </div>
                  </div>
                  <div className="-mx-4 -mb-4 flex items-center justify-between rounded-b-xl bg-surface-container-low/50 p-3">
                    <div className="flex items-center gap-1 text-[12px] leading-[16px] text-on-surface-variant">
                      <span>≈</span>
                      <span className="font-semibold text-on-surface">
                        {formatFiatAmount(parsedSendAmount * fiatRatePerUsdt, displayCurrency)}
                      </span>
                      <span>{displayCurrency}</span>
                    </div>
                    <div
                      className={`flex items-center gap-1 text-[11px] leading-[14px] ${
                        sendMethodTab === 'internal' ? 'text-secondary' : 'text-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]">savings</span>
                      <span>
                        {sendMethodTab === 'internal'
                          ? sendFeeUsd <= 0
                            ? 'Zero Gas / Free'
                            : `Fee $${formatUsd(sendFeeUsd)}`
                          : 'Network Fee 1.00 USDT'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Optional note */}
                <div className="flex w-full items-center gap-2 rounded-xl bg-surface-container px-3 py-2.5">
                  <span className="material-symbols-outlined shrink-0 text-[20px] text-on-surface-variant">
                    edit_note
                  </span>
                  <input
                    id="mob-send-note"
                    type="text"
                    value={sendNote}
                    onChange={(e) => setSendNote(e.target.value)}
                    placeholder="Add a memo or note (optional)"
                    className="w-full border-0 bg-transparent p-0 text-[14px] leading-[20px] text-on-surface outline-none placeholder:text-on-surface-variant/50"
                  />
                </div>

                {/* Transaction summary */}
                <div className="w-full space-y-2 rounded-xl bg-surface-container p-4">
                  <div className="flex items-center justify-between pb-1 text-[12px] leading-[16px] font-semibold text-on-surface">
                    <span>Transaction Summary</span>
                    <span className="rounded-full bg-secondary/10 px-2 py-0.5 text-[10px] leading-[14px] font-medium text-secondary">
                      Nepefy Direct
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[12px] leading-[16px]">
                    <span className="text-on-surface-variant">Method</span>
                    <span className="text-[12px] leading-[16px] font-medium text-on-surface">
                      {sendMethodTab === 'internal' ? 'Instant Pay ID' : 'Blockchain Network'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[12px] leading-[16px]">
                    <span className="text-on-surface-variant">Network Fee</span>
                    <span
                      className={`text-[12px] leading-[16px] font-semibold ${
                        sendMethodTab === 'internal' ? 'text-secondary' : 'text-on-surface-variant'
                      }`}
                    >
                      {sendMethodTab === 'internal' ? (
                        sendFeeUsd <= 0 ? (
                          '0.00 USDT (0%)'
                        ) : (
                          `$${formatUsd(sendFeeUsd)} USDT`
                        )
                      ) : (
                        '—'
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[12px] leading-[16px]">
                    <span className="text-on-surface-variant">Est. Arrival Time</span>
                    <span className="flex items-center gap-1 text-[12px] leading-[16px] text-on-surface">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          sendMethodTab === 'internal' ? 'bg-secondary' : 'bg-[#ffb732]'
                        }`}
                      />
                      {sendMethodTab === 'internal' ? 'Instant' : 'Coming soon'}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-white/10 pt-2 text-[14px] leading-[20px] font-semibold">
                    <span className="text-on-surface-variant">Recipient Receives</span>
                    <div className="text-right">
                      <span className="font-bold tabular-nums text-[#ffb732]">
                        {formatUsd(recipientReceivesAmount)}
                      </span>{' '}
                      <span className="text-[10px] text-[#ffb732]">USDT</span>
                    </div>
                  </div>
                </div>

                {/* Submit */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={sendBusy || sendMethodTab === 'onchain'}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#ffb732] text-[14px] leading-[20px] font-bold text-[#251a00] shadow-lg transition-transform active:scale-[0.98] disabled:opacity-50"
                  >
                    {sendBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <span
                        className="material-symbols-outlined text-[20px]"
                        style={{ fontVariationSettings: "'FILL' 1" }}
                      >
                        send
                      </span>
                    )}
                    <span>
                      {sendBusy
                        ? 'Sending USDT...'
                        : sendMethodTab === 'onchain'
                          ? 'Crypto Address Coming Soon'
                          : 'Send USDT'}
                    </span>
                  </button>
                </div>

                <div className="flex items-center justify-center gap-1 pt-1 text-on-surface-variant/80">
                  <span
                    className="material-symbols-outlined text-[16px] text-[#ffb732]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                  >
                    verified_user
                  </span>
                  <span className="text-[10px] leading-[14px]">
                    Protected by Nepefy End-to-End Fund Shield
                  </span>
                </div>
              </form>
            )}

          </div>
        )}
      </div>

      {/* DESKTOP WALLET PAGE (>= 1024px) */}
      {(() => {
        const totalWalletEquity = Number(
          (
            user.main_balance +
            spotTradingBalance +
            presalePrincipal +
            activeStakePrincipal +
            Number(user.profit_balance || 0) +
            Number(user.bonus_balance || 0) +
            user.locked_balance +
            user.claimable_balance
          ).toFixed(2)
        );
        const fundingVal = Number(
          (
            user.main_balance +
            Number(user.bonus_balance || 0) +
            user.locked_balance +
            user.claimable_balance
          ).toFixed(2)
        );
        const earnVal = Number((activeStakePrincipal + Number(user.profit_balance || 0)).toFixed(2));
        const openOrdersAndPositionsVal = Number(
          (escrowedLimitSellValue + openPositionEquity).toFixed(2)
        );
        const totalEquityLocal = Number((totalWalletEquity * fiatRatePerUsdt).toFixed(2));
        const safeTotal = totalWalletEquity > 0 ? totalWalletEquity : 1;
        const pctFunding = (fundingVal / safeTotal) * 100;
        const pctSpot = (spotTradingBalance / safeTotal) * 100;
        const pctEarn = (earnVal / safeTotal) * 100;
        const pctIpo = (presalePrincipal / safeTotal) * 100;
        const btcMarket = markets.find((m) => m.base_asset === 'BTC');
        const btcPrice = Number(btcMarket?.current_price || 0);
        const btcEquiv = btcPrice > 0 ? totalWalletEquity / btcPrice : 0;

        type DeskAssetRow = {
          key: string;
          symbol: string;
          name: string;
          network: string;
          total: string;
          available: string;
          locked: string;
          usdValue: number;
          changePct: number | null;
          category: 'SPOT' | 'FUNDING' | 'EARN';
        };
        const deskRows: DeskAssetRow[] = [
          {
            key: 'desk-usdt',
            symbol: 'USDT',
            name: 'TetherUS',
            network: 'Binance Pay · Bybit Internal',
            total: formatUsd(fundingVal),
            available: formatUsd(user.main_balance),
            locked: formatUsd(user.locked_balance),
            usdValue: fundingVal,
            changePct: 0,
            category: 'FUNDING',
          },
          ...holdings.map((h) => {
            const m = markets.find((x) => x.base_asset === h.asset);
            const liveP = livePriceByAsset.get(h.asset) ?? h.avg_entry_price;
            const usdVal = Number(h.quantity || 0) * Number(liveP || 0);
            return {
              key: `desk-spot-${h.asset}`,
              symbol: h.asset,
              name: m?.name || `${h.asset} Spot`,
              network: `${h.asset} Spot Wallet`,
              total: Number(h.quantity || 0).toFixed(4),
              available: Number(h.quantity || 0).toFixed(4),
              locked: '0.0000',
              usdValue: usdVal,
              changePct: m ? Number(m.change_24h_pct || 0) : 0,
              category: 'SPOT' as const,
            };
          }),
          ...(openOrdersAndPositionsVal > 0
            ? [
                {
                  key: 'desk-open-orders',
                  symbol: 'USDT',
                  name: 'Open Orders & Positions',
                  network: 'Limit Escrow & Leveraged Margin',
                  total: formatUsd(openOrdersAndPositionsVal),
                  available: '0.00',
                  locked: formatUsd(openOrdersAndPositionsVal),
                  usdValue: openOrdersAndPositionsVal,
                  changePct: null,
                  category: 'SPOT' as const,
                },
              ]
            : []),
          ...(earnVal + presalePrincipal > 0
            ? [
                {
                  key: 'desk-earn',
                  symbol: 'USDT',
                  name: 'Fixed Plan & Token Launch Vaults',
                  network: 'Locked Principal & Accrued Yield',
                  total: formatUsd(earnVal + presalePrincipal),
                  available: formatUsd(Number(user.profit_balance || 0)),
                  locked: formatUsd(activeStakePrincipal + presalePrincipal),
                  usdValue: earnVal + presalePrincipal,
                  changePct: null,
                  category: 'EARN' as const,
                },
              ]
            : []),
        ];

        const q = assetSearch.trim().toLowerCase();
        const filteredDeskRows = deskRows.filter((row) => {
          if (desktopAssetTab !== 'OVERVIEW' && row.category !== desktopAssetTab) return false;
          if (q && !row.symbol.toLowerCase().includes(q) && !row.name.toLowerCase().includes(q)) return false;
          return true;
        });

        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const since24h = Date.now() - 24 * 60 * 60 * 1000;
        let in24h = 0;
        let out24h = 0;
        let todayNet = 0;
        ledger.forEach((entry) => {
          const t = new Date(entry.created_at).getTime();
          if (Number.isNaN(t)) return;
          if (t >= since24h) {
            if (entry.amount > 0) in24h += entry.amount;
            else out24h += Math.abs(entry.amount);
          }
          if (t >= startOfToday.getTime()) todayNet += entry.amount;
        });

        const dailyUsedUsd = withdrawals
          .filter(
            (w) =>
              w.status !== 'REJECTED' &&
              new Date(w.created_at).getTime() >= startOfToday.getTime(),
          )
          .reduce((sum, w) => sum + Number(w.amount || 0) + Number(w.fee_usd || 0), 0);
        const dailyLimitUsd = maxWithdrawUsd > 0 ? maxWithdrawUsd : 50000;
        const dailyUsedPct = Math.min(100, (dailyUsedUsd / dailyLimitUsd) * 100);

        const jumpToTerminal = (mode: 'DEPOSIT' | 'WITHDRAW' | 'SEND') => {
          if (view === 'WALLET' && onOpenPayout) {
            onOpenPayout(mode);
            return;
          }
          switchMode(mode);
          document.getElementById('desktop-funding-terminal')?.scrollIntoView({ behavior: 'smooth' });
        };

        if (view === 'PAYOUT') return null;

        return (
          <div className="hidden lg:flex flex-col gap-5">
            {/* Page Header */}
            <section className="bg-[#030304] border border-[#16181f] rounded-xl px-5 py-3.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="text-xl leading-7 font-bold tracking-[-0.015em] text-[#f4f5f7]">
                    Wallet &amp; Asset Vault
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#0a0f18] border border-[#16181f] text-[11px] leading-[14px] font-medium ${
                      user.kyc_status === 'VERIFIED' ? 'text-[#10b981]' : 'text-[#ffb732]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        user.kyc_status === 'VERIFIED' ? 'bg-[#10b981]' : 'bg-[#ffb732]'
                      }`}
                    />
                    {user.kyc_status === 'VERIFIED' ? 'KYC Verified' : 'Standard Account'}
                  </span>
                </div>
                <p className="text-xs text-[#a1a5b4] text-pretty">
                  Unified custody across Main Wallet, Spot Trading, Token Launch, and Fixed Plan Vaults.
                </p>
              </div>
            </section>

            {/* Top Summary Grid: Balance + Wallet Allocation + Limits & Security */}
            <section className="grid grid-cols-12 gap-4 items-stretch">
              {/* Available Balance Card */}
              <div className="col-span-4 bg-[#030304] border border-[#16181f] rounded-xl p-5 flex flex-col justify-between gap-4 h-full">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[#cbd5e1]">Available Balance (USDT)</span>
                      <button
                        type="button"
                        onClick={() => setHideBalance((v) => !v)}
                        aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                        className="text-[#a1a5b4] hover:text-[#f4f5f7] transition-colors"
                      >
                        {hideBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="flex items-baseline gap-2 font-mono-tabular">
                      <span className="text-[32px] leading-[40px] font-bold tracking-[-0.02em] text-[#f4f5f7]">
                        {hideBalance ? '••••••••' : `$${formatUsd(user.main_balance)}`}
                      </span>
                      <span className="text-xs font-semibold text-[#a1a5b4]">USDT</span>
                    </div>
                    {!hideBalance && displayCurrency !== 'USD' && (
                      <div className="text-xs text-[#a1a5b4] font-mono-tabular">
                        ≈ {formatFiatAmount(mainBalanceLocal, displayCurrency)} {displayCurrency}
                      </div>
                    )}
                    {Number(user.bonus_balance || 0) > 0 && (
                      <div className="pt-1">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ffb732]/30 bg-[#ffb732]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#ffb732] font-mono-tabular">
                          Bonus Balance: {hideBalance ? '••••' : `$${formatUsd(Number(user.bonus_balance || 0))} USDT`}
                        </span>
                      </div>
                    )}
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] leading-[14px] font-medium font-mono-tabular shrink-0 ${
                      todayNet >= 0
                        ? 'bg-[#10b981]/15 text-[#10b981]'
                        : 'bg-[#ff6b6b]/15 text-[#ff6b6b]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[14px]">
                      {todayNet >= 0 ? 'trending_up' : 'trending_down'}
                    </span>
                    {hideBalance
                      ? '••••'
                      : `${todayNet >= 0 ? '+' : '-'}$${formatUsd(Math.abs(todayNet))} Today`}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#0a0f18] border border-[#16181f] font-mono-tabular text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#a1a5b4]">24h In:</span>
                    <span className="font-semibold text-[#10b981]">
                      {hideBalance ? '••••' : `+$${formatUsd(in24h)}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#a1a5b4]">24h Out:</span>
                    <span className="font-semibold text-[#ff6b6b]">
                      {hideBalance ? '••••' : `-$${formatUsd(out24h)}`}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#16181f] font-mono-tabular">
                  <div>
                    <div className="text-[11px] text-[#a1a5b4]">Total Equity</div>
                    <div className="text-sm font-semibold text-[#f4f5f7] mt-0.5">
                      {hideBalance ? '••••••' : `$${formatUsd(totalWalletEquity)}`}
                    </div>
                    {!hideBalance && displayCurrency !== 'USD' && (
                      <div className="text-[10px] leading-[13px] text-[#64748b] mt-0.5 truncate font-mono-tabular">
                        ≈ {formatFiatAmount(totalEquityLocal, displayCurrency)} {displayCurrency}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] text-[#a1a5b4]">Locked / Escrow</div>
                    <div className="text-sm font-semibold text-[#ffb732] mt-0.5">
                      {hideBalance ? '••••••' : `$${formatUsd(user.locked_balance)}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#a1a5b4]">Claimable</div>
                    <div className="text-sm font-semibold text-[#10b981] mt-0.5">
                      {hideBalance ? '••••••' : `+$${formatUsd(user.claimable_balance)}`}
                    </div>
                  </div>
                </div>
              </div>

              {/* Wallet Allocation Breakdown */}
              <div className="col-span-4 bg-[#030304] border border-[#16181f] rounded-xl p-5 flex flex-col justify-between gap-4 h-full">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#f4f5f7]">Wallet Allocation</h2>
                  <span className="text-[11px] text-[#a1a5b4]">4 Accounts</span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-[#0a0f18] overflow-hidden flex gap-0.5">
                  <div className="h-full bg-[#ffb732]" style={{ width: `${pctFunding}%` }} />
                  <div className="h-full bg-[#10b981]" style={{ width: `${pctSpot}%` }} />
                  <div className="h-full bg-[#ffb732]" style={{ width: `${pctEarn}%` }} />
                  <div className="h-full bg-[#a1a5b4]" style={{ width: `${pctIpo}%` }} />
                </div>

                <div className="grid grid-cols-2 gap-3 font-mono-tabular">
                  <div className="p-3 rounded-lg bg-[#0a0f18] border border-[#16181f]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#a1a5b4]">Main &amp; Funding</span>
                      <span className="text-[#ffb732]">{pctFunding.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#f4f5f7] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(fundingVal)}`}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0a0f18] border border-[#16181f]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#a1a5b4]">Spot Trading</span>
                      <span className="text-[#10b981]">{pctSpot.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#f4f5f7] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(spotTradingBalance)}`}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0a0f18] border border-[#16181f]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#a1a5b4]">Earn &amp; Fixed Plan</span>
                      <span className="text-[#ffb732]">{pctEarn.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#f4f5f7] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(earnVal)}`}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0a0f18] border border-[#16181f]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#a1a5b4]">Token Launch</span>
                      <span className="text-[#a1a5b4]">{pctIpo.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#f4f5f7] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(presalePrincipal)}`}
                    </div>
                  </div>
                </div>
              </div>

              {/* Limits & Security Card */}
              <div className="col-span-4 bg-[#030304] border border-[#16181f] rounded-xl p-5 flex flex-col justify-between gap-4 h-full">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#f4f5f7]">Limits &amp; Security</h2>
                  <ShieldCheck className="w-5 h-5 text-[#10b981]" />
                </div>

                <div className="space-y-2.5 font-mono-tabular">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#a1a5b4]">Daily Used / Limit</span>
                    <span className="text-[#f4f5f7]">
                      ${formatUsd(dailyUsedUsd, 0)} / ${formatUsd(dailyLimitUsd, 0)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#0a0f18] overflow-hidden">
                    <div
                      className="h-full bg-[#10b981] rounded-full"
                      style={{ width: `${Math.max(dailyUsedPct, dailyUsedUsd > 0 ? 2 : 0)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-[#a1a5b4]">
                    Withdraw Fee ${formatUsd(withdrawFeeUsd)} · Internal Send Fee ${formatUsd(sendFeeUsd)}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#16181f] space-y-2 text-xs font-mono-tabular">
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">2FA Authenticator</span>
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        user.two_fa_enabled ? 'text-[#10b981]' : 'text-[#ffb732]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          user.two_fa_enabled ? 'bg-[#10b981]' : 'bg-[#ffb732]'
                        }`}
                      />
                      {user.two_fa_enabled ? 'Active' : 'Not Enabled'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">KYC Verification</span>
                    <span
                      className={`font-medium ${
                        user.kyc_status === 'VERIFIED' ? 'text-[#10b981]' : 'text-[#ffb732]'
                      }`}
                    >
                      {user.kyc_status === 'VERIFIED' ? 'Verified' : 'Pending'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Account UID</span>
                    <span className="font-medium text-[#f4f5f7]">{user.uid || user.id}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Asset Holdings Table */}
            <section className="bg-[#030304] border border-[#16181f] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#16181f] flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  {(
                    [
                      { key: 'OVERVIEW', label: `All Assets (${deskRows.length})` },
                      { key: 'SPOT', label: 'Spot' },
                      { key: 'FUNDING', label: 'Funding / Main' },
                      { key: 'EARN', label: 'Earn & Fixed Plan' },
                    ] as const
                  ).map((tab) => {
                    const active = desktopAssetTab === tab.key;
                    return (
                      <button
                        key={`desk-tab-${tab.key}`}
                        type="button"
                        onClick={() => setDesktopAssetTab(tab.key)}
                        className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[#0a0b0e] border border-[#ffb732]/40 text-[#ffb732]'
                            : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={assetSearch}
                  onChange={(e) => setAssetSearch(e.target.value)}
                  placeholder="Search coin (BTC, USDT...)"
                  className="px-3.5 py-1.5 rounded-lg bg-[#0a0f18] border border-[#16181f] text-[#f4f5f7] placeholder:text-[#a1a5b4] text-xs focus:outline-none focus:border-[#ffb732] w-60"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#16181f] bg-[#0a0f18] text-xs font-medium text-[#a1a5b4]">
                      <th className="px-5 py-3">Coin / Account</th>
                      <th className="px-5 py-3 text-right">Total Balance</th>
                      <th className="px-5 py-3 text-right">Available</th>
                      <th className="px-5 py-3 text-right">Locked / Fixed Plan</th>
                      <th className="px-5 py-3 text-right">USD Valuation</th>
                      <th className="px-5 py-3 text-right">24h Change</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0a0b0e] text-xs">
                    {filteredDeskRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center text-[#a1a5b4]">
                          No matching assets found.
                        </td>
                      </tr>
                    ) : (
                      filteredDeskRows.map((row) => (
                        <tr key={row.key} className="hover:bg-[#0a0f18] transition-colors">
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-3">
                              <CryptoIcon symbol={row.symbol} className="w-8 h-8 shrink-0" />
                              <div>
                                <div className="font-semibold text-[#f4f5f7] text-sm">{row.symbol}</div>
                                <div className="text-[11px] text-[#a1a5b4]">{row.network}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#f4f5f7]">
                            {hideBalance ? '••••' : row.total}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#f4f5f7]">
                            {hideBalance ? '••••' : row.available}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#a1a5b4]">
                            {hideBalance ? '••••' : row.locked}
                          </td>
                          <td
                            className={`px-5 py-3.5 text-right font-mono-tabular font-semibold ${
                              row.changePct === null || row.changePct === undefined || row.changePct === 0
                                ? 'text-[#f4f5f7]'
                                : row.changePct > 0
                                  ? 'text-[#10b981]'
                                  : 'text-[#ff6b6b]'
                            }`}
                          >
                            {hideBalance ? '••••' : `$${formatUsd(row.usdValue)}`}
                          </td>
                          <td
                            className={`px-5 py-3.5 text-right font-mono-tabular font-medium ${
                              row.changePct === null
                                ? 'text-[#a1a5b4]'
                                : row.changePct > 0
                                  ? 'text-[#10b981]'
                                  : row.changePct < 0
                                    ? 'text-[#ff6b6b]'
                                    : 'text-[#a1a5b4]'
                            }`}
                          >
                            {row.changePct === null
                              ? '—'
                              : `${row.changePct > 0 ? '+' : ''}${row.changePct.toFixed(2)}%`}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => jumpToTerminal('DEPOSIT')}
                                className="px-2.5 py-1 rounded bg-[#0a0b0e] hover:bg-[#0a0b0e] text-[#ffb732] text-[11px] font-semibold transition-colors"
                              >
                                Deposit
                              </button>
                              <button
                                type="button"
                                onClick={() => jumpToTerminal('WITHDRAW')}
                                className="px-2.5 py-1 rounded bg-[#0a0b0e] hover:bg-[#0a0b0e] text-[#f4f5f7] text-[11px] font-semibold transition-colors"
                              >
                                Withdraw
                              </button>
                              <button
                                type="button"
                                onClick={() => jumpToTerminal('SEND')}
                                className="px-2.5 py-1 rounded bg-[#0a0b0e] hover:bg-[#0a0b0e] text-[#a1a5b4] hover:text-[#f4f5f7] text-[11px] font-semibold transition-colors"
                              >
                                Send
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        );
      })()}

      {notice && notice.type === 'ok' && (
        <div
          className={`hidden lg:flex border text-xs px-4 py-3 rounded-lg items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#10b981]/30 bg-[#10b981]/12 text-[#10b981]'
              : 'border-[#ff6b6b]/30 bg-[#ff6b6b]/12 text-[#ff6b6b]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold text-[#f4f5f7] hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Two-column payout terminal — equal width & height, full container fill */}
      <div
        id="desktop-funding-terminal"
        className={view === 'WALLET' ? 'hidden' : 'hidden lg:grid lg:grid-cols-2 gap-5 items-stretch w-full'}
      >
        {/* Left column: Deposit / Withdraw / Send box */}
        <section className="h-full flex flex-col border border-[#16181f] rounded-xl bg-[#030304] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 min-h-[60px] border-b border-[#16181f] bg-[#0a0f18] gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                  activeTab === 'DEPOSIT'
                    ? 'bg-[#10b981]/15 border-[#10b981]/40 text-[#10b981]'
                    : activeTab === 'WITHDRAW'
                      ? 'bg-[#ff6b6b]/15 border-[#ff6b6b]/40 text-[#ff6b6b]'
                      : 'bg-[#ffb732]/15 border-[#ffb732]/40 text-[#ffb732]'
                }`}
              >
                {activeTab === 'DEPOSIT' ? (
                  <ArrowDownLeft className="w-4 h-4" />
                ) : activeTab === 'WITHDRAW' ? (
                  <ArrowUpRight className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0">
                <div className="text-base font-bold text-[#f4f5f7] leading-tight truncate">
                  {activeTab === 'DEPOSIT'
                    ? 'Deposit USDT'
                    : activeTab === 'WITHDRAW'
                      ? 'Withdraw USDT'
                      : 'Send USDT'}
                </div>
                <div className="text-xs text-[#a1a5b4] leading-tight truncate mt-0.5">
                  {activeTab === 'DEPOSIT'
                    ? 'Zero platform fee · Fast credit'
                    : activeTab === 'WITHDRAW'
                      ? `Flat $${formatUsd(withdrawFeeUsd)} fee · 2FA secured`
                      : `Instant internal · $${formatUsd(sendFeeUsd)} fee`}
                </div>
              </div>
            </div>

            <div
              className="inline-flex items-center gap-1 p-1 bg-[#000000] border border-[#16181f] rounded-lg shrink-0"
              role="tablist"
              aria-label="Funding Operation"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'DEPOSIT'}
                onClick={() => switchMode('DEPOSIT')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  activeTab === 'DEPOSIT'
                    ? 'bg-[#0a0b0e] text-[#f4f5f7] border border-[#16181f]'
                    : 'text-[#a1a5b4] hover:text-[#f4f5f7] border border-transparent'
                }`}
              >
                <ArrowDownLeft
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'DEPOSIT' ? 'text-[#10b981]' : 'text-[#a1a5b4]'
                  }`}
                />
                <span>Deposit</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'WITHDRAW'}
                onClick={() => switchMode('WITHDRAW')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  activeTab === 'WITHDRAW'
                    ? 'bg-[#0a0b0e] text-[#f4f5f7] border border-[#16181f]'
                    : 'text-[#a1a5b4] hover:text-[#f4f5f7] border border-transparent'
                }`}
              >
                <ArrowUpRight
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'WITHDRAW' ? 'text-[#ff6b6b]' : 'text-[#a1a5b4]'
                  }`}
                />
                <span>Withdraw</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'SEND'}
                onClick={() => switchMode('SEND')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  activeTab === 'SEND'
                    ? 'bg-[#0a0b0e] text-[#f4f5f7] border border-[#16181f]'
                    : 'text-[#a1a5b4] hover:text-[#f4f5f7] border border-transparent'
                }`}
              >
                <Send
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'SEND' ? 'text-[#ffb732]' : 'text-[#a1a5b4]'
                  }`}
                />
                <span>Send</span>
              </button>
            </div>
          </div>

          {activeTab === 'DEPOSIT' ? (
            <form onSubmit={submitDeposit} className="flex-1 flex flex-col justify-between">
              <div className="p-5 space-y-4">
                {/* 1. Transfer Channel — compact horizontal cards */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#f4f5f7]">
                      <span className="w-5 h-5 rounded-full bg-[#ffb732] text-[#000000] text-[11px] font-bold flex items-center justify-center shrink-0">
                        1
                      </span>
                      Transfer Channel
                    </span>
                    <span className="text-xs text-[#10b981] font-medium">Recommended: Binance Pay</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {(['Binance', 'Bybit'] as const).map((gw) => {
                      const active = depGateway === gw;
                      return (
                        <button
                          key={`dep-channel-${gw}`}
                          type="button"
                          onClick={() => {
                            setDepGateway(gw);
                            setCopiedOfficeId(false);
                          }}
                          className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-lg bg-[#0a0f18] transition-colors text-left ${
                            active
                              ? 'border border-[#ffb732] bg-[#ffb732]/[0.06]'
                              : 'border border-[#16181f] hover:border-[#ffb732]/50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <GatewayLogo gateway={gw} size="sm" showText={false} />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-[#f4f5f7] leading-tight truncate">
                                {gw === 'Binance' ? 'Binance Pay' : 'Bybit Internal'}
                              </div>
                              <div className="text-xs text-[#a1a5b4] leading-tight truncate mt-0.5">
                                {gw === 'Binance' ? 'Instant UID credit' : 'Internal UID'}
                              </div>
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-[#10b981]/15 text-[#10b981] text-[11px] font-semibold shrink-0">
                            0 Fee
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Official Admin UID — compact single bar */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#f4f5f7]">
                      <span className="w-5 h-5 rounded-full bg-[#0a0b0e] text-[#ffb732] text-[11px] font-bold flex items-center justify-center shrink-0">
                        2
                      </span>
                      {activeDepInfo.officeLabel}
                    </span>
                    <span className="inline-flex items-center gap-2 text-xs text-[#a1a5b4]">
                      <span>Nepefy Vault</span>
                      <span className="inline-flex items-center gap-1 text-[#10b981]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#10b981]" />
                        Online
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 bg-[#0a0f18] border border-[#16181f] rounded-lg px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-tabular text-base font-bold text-[#f4f5f7] tracking-wide truncate">
                        {activeDepInfo.officeId || '—'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyOfficeId(activeDepInfo.officeId)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#ffb732] hover:bg-[#ffb732] text-[#000000] text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                    >
                      {copiedOfficeId ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy ID</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* 3. Amount & Proof — elevated prominently */}
                <div className="pt-3.5 border-t border-[#16181f]/80 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-sm font-semibold text-[#f4f5f7]">
                      <span className="w-5 h-5 rounded-full bg-[#0a0b0e] text-[#ffb732] text-[11px] font-bold flex items-center justify-center shrink-0">
                        3
                      </span>
                      Amount &amp; Proof
                    </label>
                    <div className="flex items-center gap-1.5">
                      {DEPOSIT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDepAmount(String(preset))}
                          className={`px-2.5 py-1 text-xs font-mono-tabular font-semibold rounded-md border transition-colors ${
                            Number(depAmount) === preset
                              ? 'border-[#ffb732] bg-[#ffb732] text-[#000000]'
                              : 'border-[#16181f] bg-[#0a0b0e] text-[#cbd5e1] hover:text-[#f4f5f7]'
                          }`}
                        >
                          ${preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 text-base font-bold font-mono-tabular text-[#a1a5b4] pointer-events-none">
                      $
                    </span>
                    <input
                      type="number"
                      min={minDepositUsd}
                      max={maxDepositUsd}
                      step="0.01"
                      required
                      value={depAmount}
                      onChange={(e) => setDepAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full h-12 pl-8 pr-24 text-lg font-bold font-mono-tabular text-[#f4f5f7] placeholder:text-[#64748b] bg-[#0a0b0e] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                    />
                    <span className="absolute right-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#a1a5b4] pointer-events-none">
                      <CryptoIcon symbol="USDT" size="sm" />
                      USDT
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-xs text-[#a1a5b4] font-mono-tabular">
                    <span>Min: ${formatUsd(minDepositUsd)} USDT</span>
                    <span>Max: ${formatUsd(maxDepositUsd)} USDT</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#a1a5b4]">
                        {activeDepInfo.trxLabel}
                      </label>
                      <div className="relative flex items-center">
                        <span className="material-symbols-outlined text-[16px] text-[#a1a5b4] absolute left-3 pointer-events-none">
                          tag
                        </span>
                        <input
                          type="text"
                          required
                          value={depTrxId}
                          onChange={(e) => setDepTrxId(e.target.value)}
                          placeholder={activeDepInfo.trxPlaceholder}
                          className="w-full h-11 pl-9 pr-3 text-sm font-mono-tabular text-[#f4f5f7] placeholder:text-[#64748b] bg-[#0a0b0e] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-[#a1a5b4]">
                        Receipt Proof (PNG / JPG)
                      </label>
                      <label
                        className={`h-11 px-3 flex items-center justify-between border border-dashed rounded-lg cursor-pointer transition-colors ${
                          depScreenshot
                            ? 'border-[#10b981]/60 bg-[#10b981]/[0.06]'
                            : 'border-[#0a0b0e] bg-[#0a0b0e] hover:border-[#ffb732]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 text-sm text-[#cbd5e1] truncate">
                          <span
                            className={`material-symbols-outlined text-[16px] ${
                              depScreenshot ? 'text-[#10b981]' : 'text-[#ffb732]'
                            }`}
                          >
                            {depScreenshot ? 'check_circle' : 'cloud_upload'}
                          </span>
                          <span className={depScreenshot ? 'text-[#10b981] font-medium' : 'text-[#a1a5b4]'}>
                            {depScreenshot ? 'Proof Attached' : 'Upload Screenshot'}
                          </span>
                        </span>
                        <span className="text-[11px] text-[#64748b] shrink-0 ml-2">Max 2MB</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleFileChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {depScreenshot && (
                  <div className="flex items-center justify-between gap-2 border border-[#16181f] rounded-lg px-3 py-2 bg-[#0a0b0e]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={depScreenshot}
                        alt="Uploaded deposit receipt"
                        className="h-8 w-12 object-cover rounded border border-[#16181f] bg-[#000000] shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => setPreviewImage(depScreenshot)}
                        className="text-xs font-medium text-[#ffb732] hover:underline truncate"
                      >
                        Preview Receipt
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDepScreenshot('')}
                      className="text-xs font-medium text-[#a1a5b4] hover:text-[#ff6b6b]"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="px-5 py-4 bg-[#0a0f18] border-t border-[#16181f] space-y-2.5">
                <button
                  type="submit"
                  disabled={depBusy}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 bg-[#ffb732] hover:bg-[#ffb732] disabled:opacity-60 text-[#000000] text-[15px] font-bold rounded-lg transition-colors"
                >
                  <span>
                    {depBusy
                      ? <LoadingBars />
                      : `Submit $${formatUsd(parsedDepAmount)} USDT Deposit`}
                  </span>
                  {!depBusy && <ArrowUpRight className="w-4 h-4" />}
                </button>
                <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs text-[#a1a5b4]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#10b981]" />
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[14px] text-[#ffb732]">lock</span>
                    Escrow Custody
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#10b981]" />
                    24/7 Verification
                  </span>
                </div>
              </div>
            </form>
          ) : activeTab === 'WITHDRAW' ? (
            true ? (
              <div className="p-6 space-y-5">
                <div className="rounded-xl border border-[#ffb732]/30 bg-[#ffb732]/10 p-5 space-y-2.5">
                  <h3 className="text-base font-bold text-[#ffb732]">
                    Direct USDT Withdrawals Are Disabled
                  </h3>
                  <p className="text-sm text-[#cbd5e1] leading-relaxed">
                    All external fiat settlements on Nepefy are processed securely through the P2P Marketplace with escrow protection. Sell your USDT directly to verified buyers via bKash, Nagad, Rocket, or Bank Transfer.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateTab?.('p2p')}
                  className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-[#ffb732] text-[#000000] text-sm font-bold hover:bg-[#ffb732] transition-colors cursor-pointer"
                >
                  <span>Go to P2P Trading</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            ) : (
            <form onSubmit={submitWithdraw} className="flex-1 flex flex-col divide-y divide-[#0a0b0e]">
              {/* 1. Payout Channel */}
              <div className="p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#f4f5f7]">1. Payout Channel</span>
                  <span className="text-[11px] text-[#a1a5b4] font-mono-tabular">Flat ${formatUsd(withdrawFeeUsd)} fee</span>
                </div>
                <SelectDropdown
                  value={wdrGateway}
                  onChange={(gw) => setWdrGateway(gw)}
                  options={(['Binance', 'Bybit'] as const).map((gw) => ({
                    value: gw,
                    label: gw,
                    icon: <GatewayLogo gateway={gw} size="sm" showText={false} />,
                  }))}
                  buttonClassName="w-full h-9 px-3 text-xs font-semibold bg-[#0a0b0e] border border-[#16181f] rounded-lg hover:border-[#0a0b0e] focus:outline-none focus:border-[#ffb732] text-[#f4f5f7]"
                  menuClassName="w-full"
                />
              </div>

              {/* 2. Amount */}
              <div className="p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#f4f5f7]">
                    2. Withdrawal Amount
                  </label>
                  <div className="flex items-center gap-1">
                    {WITHDRAW_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWdrAmount(String(preset))}
                        className={`px-2 py-0.5 text-[11px] font-mono-tabular font-semibold rounded border transition-colors ${
                          Number(wdrAmount) === preset
                            ? 'border-[#ffb732] bg-[#ffb732]/15 text-[#ffb732]'
                            : 'border-[#16181f] bg-[#0a0b0e] text-[#cbd5e1] hover:text-[#f4f5f7]'
                        }`}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setWdrAmount(String(maxWithdrawable))}
                      className="px-2 py-0.5 text-[11px] font-semibold text-[#ffb732] bg-[#ffb732]/12 hover:bg-[#ffb732]/20 rounded transition-colors"
                    >
                      Max
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <span className="absolute left-3 text-sm font-bold font-mono-tabular text-[#a1a5b4] pointer-events-none">
                    $
                  </span>
                  <input
                    type="number"
                    min={minWithdrawUsd}
                    max={maxWithdrawUsd}
                    step="0.01"
                    required
                    value={wdrAmount}
                    onChange={(e) => setWdrAmount(e.target.value)}
                    className="w-full h-10 pl-7 pr-14 text-base font-bold font-mono-tabular text-[#f4f5f7] bg-[#0a0b0e] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                  />
                  <span className="absolute right-3 text-[11px] font-semibold text-[#a1a5b4] pointer-events-none">
                    USDT
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#a1a5b4]">
                  <span className="font-mono-tabular">Min: ${formatUsd(minWithdrawUsd)} USDT</span>
                  {displayCurrency !== 'USD' && parsedWdrAmount > 0 && (
                    <span className="font-mono-tabular text-[#ffb732] font-semibold">
                      ≈ {formatFiatAmount(parsedWdrAmount * fiatRatePerUsdt, displayCurrency)} {displayCurrency}
                    </span>
                  )}
                  <span className="font-mono-tabular">Max: ${formatUsd(maxWithdrawable)}</span>
                </div>
              </div>

              {/* 3. Destination & Note */}
              <div className="p-3.5 space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#f4f5f7] mb-1">
                    3. {GATEWAY_INFO[wdrGateway].destinationLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={wdrDest}
                    onChange={(e) => setWdrDest(e.target.value)}
                    placeholder={GATEWAY_INFO[wdrGateway].withdrawPlaceholder}
                    className="w-full h-9 px-3 text-xs font-mono-tabular text-[#f4f5f7] placeholder:text-[#64748b] bg-[#0a0b0e] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#cbd5e1] mb-1">
                    Settlement Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={wdrNote}
                    onChange={(e) => setWdrNote(e.target.value)}
                    placeholder="Optional network or verification note"
                    className="w-full h-9 px-3 text-xs text-[#f4f5f7] placeholder:text-[#64748b] bg-[#0a0b0e] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                  />
                </div>
              </div>

              {/* Action Footer */}
              <div className="mt-auto px-3.5 py-3 bg-[#0a0f18] space-y-2">
                <button
                  type="submit"
                  disabled={wdrBusy}
                  className="w-full h-10 bg-[#ffb732] hover:bg-[#ffb732] disabled:opacity-60 text-[#000000] text-sm font-bold rounded-lg transition-colors"
                >
                  {wdrBusy
                    ? <LoadingBars />
                    : `Submit $${formatUsd(parsedWdrAmount)} USDT Withdrawal`}
                </button>
                <div className="flex items-center justify-center gap-1.5 text-[10px] text-[#a1a5b4]">
                  <ShieldCheck className="w-3 h-3 text-[#10b981]" />
                  <span>
                    Authorized via{' '}
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                </div>
              </div>
            </form>
            )
          ) : (
            <form onSubmit={submitSend} autoComplete="off" className="flex-1 flex flex-col divide-y divide-[#0a0b0e]">
              {/* 1. Recipient */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#f4f5f7]">1. Recipient Email or ID</span>
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#10b981]">
                    {matchedRecipient ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Verified</span>
                      </>
                    ) : (
                      <span>Instant internal</span>
                    )}
                  </span>
                </div>
                <div className="relative">
                  <input
                    id="send-recipient-lookup"
                    name="nepefy_recipient_query"
                    type="search"
                    required
                    autoComplete="new-password"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    value={sendRecipient}
                    onChange={(e) => handleSendRecipientChange(e.target.value)}
                    onFocus={() => setRecipientFocused(true)}
                    onBlur={() => setRecipientFocused(false)}
                    placeholder="Enter recipient email or User ID"
                    className={`w-full h-11 pl-3.5 text-sm font-mono-tabular text-[#f4f5f7] placeholder:text-[#64748b] bg-[#0a0b0e] border rounded-lg focus:outline-none transition-colors [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden ${
                      matchedRecipient
                        ? 'pr-10 border-[#10b981] focus:border-[#10b981]'
                        : 'pr-3.5 border-[#16181f] focus:border-[#ffb732]'
                    }`}
                  />
                  {matchedRecipient && (
                    <CheckCircle2
                      aria-label="Recipient verified"
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#10b981]"
                    />
                  )}
                  {showRecipientSuggestions && (
                    <div
                      role="listbox"
                      aria-label="Matching recipients"
                      className="absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-72 overflow-y-auto rounded-lg border border-[#16181f] bg-[#0a0f18] shadow-2xl"
                    >
                      {recipientSuggestions.map((suggestion, index) => (
                        <button
                          key={suggestion.id || suggestion.email}
                          type="button"
                          role="option"
                          aria-selected={false}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            selectRecipientSuggestion(suggestion);
                          }}
                          className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left transition-colors hover:bg-[#0a0b0e]"
                        >
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                            style={{ backgroundColor: RECENT_AVATAR_COLORS[index % RECENT_AVATAR_COLORS.length] }}
                          >
                            {recentRecipientInitials(suggestion.full_name || suggestion.email)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm leading-tight font-semibold text-[#f4f5f7]">
                              {suggestion.full_name || suggestion.email}
                            </span>
                            <span className="block truncate text-xs leading-tight text-[#a1a5b4] mt-0.5">
                              {suggestion.email}
                            </span>
                          </span>
                          {suggestion.uid && (
                            <span className="shrink-0 font-mono-tabular text-xs tabular-nums text-[#a1a5b4]">
                              UID {suggestion.uid}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {matchedRecipient && (
                  <div className="flex items-center gap-2 rounded-lg border border-[#10b981]/30 bg-[#10b981]/10 px-3 py-2 text-xs">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#10b981]" />
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-[#f4f5f7]">
                        {matchedRecipient.full_name || matchedRecipient.email}
                      </span>
                      {matchedRecipient.uid && (
                        <span className="ml-2 font-mono-tabular text-[#10b981]">
                          UID {matchedRecipient.uid}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Amount */}
              <div className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-[#f4f5f7]">
                    2. Send Amount
                  </label>
                  <div className="flex items-center gap-1.5">
                    {SEND_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSendAmount(String(preset))}
                        className={`px-2.5 py-1 text-xs font-mono-tabular font-semibold rounded-md border transition-colors ${
                          Number(sendAmount) === preset
                            ? 'border-[#ffb732] bg-[#ffb732]/15 text-[#ffb732]'
                            : 'border-[#16181f] bg-[#0a0b0e] text-[#cbd5e1] hover:text-[#f4f5f7]'
                        }`}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSendAmount(String(maxSendable))}
                      className="px-2.5 py-1 text-xs font-semibold text-[#ffb732] bg-[#ffb732]/12 hover:bg-[#ffb732]/20 rounded-md transition-colors"
                    >
                      Max
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <span className="absolute left-3.5 text-base font-bold font-mono-tabular text-[#a1a5b4] pointer-events-none">
                    $
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={sendAmount}
                    onChange={(e) => setSendAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full h-12 pl-8 pr-16 text-lg font-bold font-mono-tabular text-[#f4f5f7] placeholder:text-[#64748b] bg-[#0a0b0e] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                  />
                  <span className="absolute right-3.5 text-xs font-semibold text-[#a1a5b4] pointer-events-none">
                    USDT
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-[#a1a5b4]">
                  <span>Available Balance</span>
                  <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                    ${formatUsd(user.main_balance)} USDT
                  </span>
                </div>
              </div>

              {/* 3. Note */}
              <div className="p-5 space-y-2">
                <label className="block text-sm font-semibold text-[#f4f5f7]">
                  3. Reference Note (Optional)
                </label>
                <input
                  type="text"
                  value={sendNote}
                  onChange={(e) => setSendNote(e.target.value)}
                  placeholder="Invoice or desk settlement"
                  className="w-full h-11 px-3.5 text-sm text-[#f4f5f7] placeholder:text-[#64748b] bg-[#0a0b0e] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                />
              </div>

              {/* Action Footer */}
              <div className="mt-auto px-5 py-4 bg-[#0a0f18] space-y-2.5">
                <button
                  type="submit"
                  disabled={sendBusy}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 bg-[#ffb732] hover:bg-[#ffb732] disabled:opacity-75 disabled:cursor-wait text-[#000000] text-[15px] font-bold rounded-lg transition-colors"
                >
                  {sendBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {sendBusy ? 'Sending USDT...' : `Send $${formatUsd(recipientReceivesAmount)} USDT`}
                  </span>
                </button>
                <div className="flex items-center justify-center gap-1.5 text-xs text-[#a1a5b4]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#10b981]" />
                  <span>
                    Authorized via{' '}
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                </div>
              </div>
            </form>
          )}
        </section>

        {/* Right column: Equal-size Settlement Summary + Queue box */}
        <aside className="h-full flex flex-col border border-[#16181f] rounded-xl bg-[#030304] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 min-h-[60px] border-b border-[#16181f] bg-[#0a0f18] gap-3 shrink-0">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#f4f5f7] leading-tight">Settlement Summary</h2>
              <div className="text-xs text-[#a1a5b4] leading-tight truncate mt-0.5">
                {activeTab === 'DEPOSIT'
                  ? `${depGateway} Rail · Zero platform fee`
                  : activeTab === 'WITHDRAW'
                  ? `${wdrGateway} Rail · Flat $${formatUsd(withdrawFeeUsd)} fee`
                  : `Internal Instant Transfer · $${formatUsd(sendFeeUsd)} fee`}
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#16181f] bg-[#0a0b0e] px-3 py-1 text-xs font-semibold text-[#cbd5e1] shrink-0">
              <CryptoIcon symbol="USDT" size="sm" />
              <span>USDT</span>
            </span>
          </div>

          <div className="p-5 space-y-4 shrink-0">
            {activeTab === 'DEPOSIT' ? (
              <>
                {/* Clean Net Credit Header */}
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#16181f]">
                  <div>
                    <div className="text-sm font-medium text-[#a1a5b4]">Net Credit to Main Balance</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold font-mono-tabular text-[#10b981] leading-tight">
                      +${formatUsd(parsedDepAmount)} USDT
                    </div>
                    {depositBonusEligible && (
                      <div className="text-xs font-semibold font-mono-tabular text-[#ffb732] mt-0.5">
                        +${formatUsd(estimatedDepositBonus)} Bonus ({depositBonusPct}%)
                      </div>
                    )}
                  </div>
                </div>

                {/* Clean Single-Column Key-Value List */}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Deposit Amount</span>
                    <span className="font-mono-tabular font-medium text-[#f4f5f7]">
                      ${formatUsd(parsedDepAmount)} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Treasury Fee</span>
                    <span className="font-mono-tabular font-semibold text-[#10b981]">$0.00 (Free)</span>
                  </div>
                  {depositBonusEnabled && depositBonusPct > 0 && (
                    <div className="flex items-center justify-between">
                      <span className="text-[#a1a5b4]">Bonus Wallet ({depositBonusPct}%)</span>
                      <span className="font-mono-tabular font-semibold text-[#ffb732]">
                        {depositBonusEligible
                          ? `+$${formatUsd(estimatedDepositBonus)} USDT`
                          : `Min $${formatUsd(depositBonusMinUsd)}`}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Main Balance</span>
                    <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                      ${formatUsd(projectedBalanceAfterDeposit)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Channel &amp; Review</span>
                    <span className="text-[#cbd5e1]">
                      {depGateway === 'Binance' ? 'Binance Pay' : 'Bybit UID'} ·{' '}
                      {avgSettlementMins !== null ? `~${avgSettlementMins} min` : '—'}
                    </span>
                  </div>
                </div>

                {/* Minimal Inline Readiness Strip */}
                <div className="pt-3 border-t border-[#16181f]/70 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#a1a5b4]">Proof Status</span>
                  <div className="flex items-center gap-3.5">
                    {[
                      { label: 'Amount', ok: depAmountValid },
                      { label: 'TrxID', ok: depTrxValid },
                      { label: 'Screenshot', ok: depProofValid },
                    ].map((step) => (
                      <span
                        key={step.label}
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          step.ok ? 'text-[#10b981]' : 'text-[#64748b]'
                        }`}
                      >
                        {step.ok ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#475569]" />
                        )}
                        {step.label}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            ) : activeTab === 'WITHDRAW' ? (
              <>
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#16181f]">
                  <div>
                    <div className="text-sm font-medium text-[#a1a5b4]">Total Deducted</div>
                    {displayCurrency !== 'USD' && totalWithdrawDebit > 0 && (
                      <div className="text-xs text-[#a1a5b4] font-mono-tabular mt-1">
                        ≈ {formatFiatAmount(totalWithdrawDebit * fiatRatePerUsdt, displayCurrency)} {displayCurrency}
                      </div>
                    )}
                  </div>
                  <span className="text-2xl font-bold font-mono-tabular text-[#ff6b6b]">
                    -${formatUsd(totalWithdrawDebit)} USDT
                  </span>
                </div>

                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Net Payout Sent</span>
                    <span className="font-mono-tabular font-medium text-[#f4f5f7]">
                      ${formatUsd(parsedWdrAmount)} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Network Fee</span>
                    <span className="font-mono-tabular text-[#cbd5e1]">
                      ${formatUsd(withdrawFeeUsd)} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Main Balance</span>
                    <span className="font-mono-tabular text-[#cbd5e1]">
                      ${formatUsd(user.main_balance)}{' '}
                      <span className="text-[#64748b] mx-1">→</span>{' '}
                      <span className="font-semibold text-[#f4f5f7]">
                        ${formatUsd(projectedBalanceAfterWithdraw)}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Payout Rail</span>
                    <span className="text-[#cbd5e1]">
                      {wdrGateway} · {user.two_fa_enabled ? '2FA' : 'Password'}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                {/* Clean Total Deducted Header (matches Deposit Summary) */}
                <div className="flex items-center justify-between gap-3 pb-4 border-b border-[#16181f]">
                  <div>
                    <div className="text-sm font-medium text-[#a1a5b4]">Total Deducted</div>
                  </div>
                  <div className="text-right">
                    <div className="text-2xl font-bold font-mono-tabular text-[#ff6b6b] leading-tight">
                      -${formatUsd(totalSendDebit)} USDT
                    </div>
                  </div>
                </div>

                {/* Clean Single-Column Key-Value List */}
                <div className="space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Send Amount</span>
                    <span className="font-mono-tabular font-medium text-[#f4f5f7]">
                      ${formatUsd(parsedSendAmount)} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Transfer Fee</span>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        sendFeeUsd <= 0 ? 'text-[#10b981]' : 'text-[#cbd5e1]'
                      }`}
                    >
                      {sendFeeUsd <= 0 ? '$0.00 (Free)' : `$${formatUsd(sendFeeUsd)} USDT`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Recipient Receives</span>
                    <span className="font-mono-tabular font-semibold text-[#10b981]">
                      ${formatUsd(recipientReceivesAmount)} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#a1a5b4]">Main Balance</span>
                    <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                      ${formatUsd(projectedBalanceAfterSend)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#a1a5b4] shrink-0">Recipient &amp; Speed</span>
                    <span className="text-[#cbd5e1] truncate">
                      {matchedRecipient
                        ? matchedRecipient.full_name || matchedRecipient.email
                        : sendRecipient.trim() || '—'}{' '}
                      · Instant
                    </span>
                  </div>
                </div>

                {/* Minimal Inline Readiness Strip */}
                <div className="pt-3 border-t border-[#16181f]/70 flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#a1a5b4]">Transfer Status</span>
                  <div className="flex items-center gap-3.5">
                    {[
                      { label: 'Recipient', ok: Boolean(sendRecipient.trim()) },
                      { label: 'Amount', ok: parsedSendAmount > sendFeeUsd },
                      {
                        label: 'Balance',
                        ok: parsedSendAmount > 0 && parsedSendAmount <= user.main_balance,
                      },
                    ].map((step) => (
                      <span
                        key={step.label}
                        className={`inline-flex items-center gap-1.5 font-medium ${
                          step.ok ? 'text-[#10b981]' : 'text-[#64748b]'
                        }`}
                      >
                        {step.ok ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#475569]" />
                        )}
                        {step.label}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Slim Single-Line Account Funding Totals */}
          <div className="px-5 py-2.5 border-t border-[#16181f] bg-[#0a0f18]/40 flex items-center justify-between gap-3 text-xs shrink-0">
            <span className="text-[#a1a5b4]">
              Pending:{' '}
              <strong className="font-mono-tabular text-[#ffb732]">
                {pendingQueueItems.length} (${formatUsd(pendingQueueTotal)})
              </strong>
            </span>
            <span className="text-[#a1a5b4]">
              Deposited:{' '}
              <strong className="font-mono-tabular text-[#10b981]">
                ${formatUsd(approvedDepositsTotal)}
              </strong>
            </span>
            <span className="text-[#a1a5b4]">
              Withdrawn:{' '}
              <strong className="font-mono-tabular text-[#cbd5e1]">
                ${formatUsd(approvedWithdrawalsTotal)}
              </strong>
            </span>
          </div>

          {/* Unified Deposit & Withdrawal Queue fills remaining equal height */}
          <div className="flex-1 flex flex-col min-h-0 border-t border-[#16181f]">
            <div className="flex items-center justify-between gap-2 px-5 py-2.5 border-b border-[#16181f] bg-[#0a0f18]/70 shrink-0">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#cbd5e1]">
                Deposit &amp; Withdrawal Queue
              </h2>
              <span className="text-xs text-[#ffb732] font-mono-tabular">
                {unifiedQueue.length} request{unifiedQueue.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="divide-y divide-[#0a0b0e] flex-1 min-h-[140px] max-h-[280px] overflow-y-auto">
              {unifiedQueue.length === 0 ? (
                <div className="h-full flex items-center justify-center py-10 px-5 text-center text-sm text-[#a1a5b4]">
                  No deposit or withdrawal requests submitted yet.
                </div>
              ) : (
                unifiedQueue.map((item) => {
                  const isDeposit = item.kind === 'DEPOSIT';
                  const statusColor =
                    item.status === 'APPROVED'
                      ? 'text-[#10b981]'
                      : item.status === 'REJECTED'
                        ? 'text-[#ff6b6b]'
                        : 'text-[#ffb732]';
                  const statusLabel =
                    item.status === 'APPROVED'
                      ? isDeposit
                        ? 'CREDITED'
                        : 'SENT'
                      : item.status === 'REJECTED'
                        ? 'REJECTED'
                        : 'PROCESSING';
                  const amtColor =
                    item.status === 'REJECTED'
                      ? 'text-[#ff6b6b]'
                      : isDeposit
                        ? 'text-[#10b981]'
                        : 'text-[#f4f5f7]';

                  return (
                    <div
                      key={`d-q-${item.id}`}
                      className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-[#0a0f18]/70 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#f4f5f7] truncate">
                          {isDeposit ? 'Deposit' : 'Withdraw'} • {item.gateway}
                        </div>
                        <div className="text-xs text-[#a1a5b4] font-mono-tabular truncate mt-0.5">
                          Ref #{item.ref} • {formatDateTime(item.created_at)}
                        </div>
                        {isDeposit && item.screenshot_data && (
                          <button
                            type="button"
                            onClick={() => setPreviewImage(item.screenshot_data!)}
                            className="inline-flex items-center gap-1 text-xs text-[#ffb732] hover:underline mt-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Proof attached</span>
                          </button>
                        )}
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className={`text-sm font-bold ${amtColor}`}>
                          {isDeposit
                            ? item.status === 'REJECTED'
                              ? `$${formatUsd(item.amount)}`
                              : `+$${formatUsd(item.amount)}`
                            : `-$${formatUsd(item.amount)}`}
                        </div>
                        <span
                          className={`inline-block mt-1 px-2 py-0.5 rounded bg-[#0a0b0e] border border-[#16181f] text-[10px] font-semibold tracking-wide ${statusColor}`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3 border-t border-[#16181f] bg-[#0a0f18] flex items-center justify-between gap-2 text-xs text-[#a1a5b4] shrink-0">
              <span>
                Avg. Settlement Time:{' '}
                {avgSettlementMins === null ? '—' : `${avgSettlementMins} min`}
              </span>
              <button
                type="button"
                onClick={() => onNavigateTab?.('history')}
                className="font-semibold text-[#ffb732] hover:text-[#ffb732] transition-colors"
              >
                View All →
              </button>
            </div>
          </div>
        </aside>
      </div>

      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#030304] border border-[#16181f] rounded-xl max-w-lg w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 sm:p-5 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between border-b border-[#16181f] pb-3">
              <h3 className="text-sm font-semibold text-[#f4f5f7]">Deposit Screenshot Proof</h3>
              <button
                type="button"
                aria-label="Close deposit proof preview"
                onClick={() => setPreviewImage(null)}
                className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center text-[#a1a5b4] hover:text-[#f4f5f7] rounded-md shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewImage}
              alt="Deposit proof"
              className="w-full max-h-[65dvh] object-contain rounded-lg border border-[#16181f]"
            />
          </div>
        </div>
      )}

      {submittedDepositReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Deposit Under Review"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overflow-y-auto flex items-start sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-black rounded-xl shadow-xl overflow-hidden flex flex-col relative my-auto">
            {/* Ambient Glow Decorator */}
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-20 bg-primary-container/10 blur-3xl pointer-events-none rounded-full" />

            {/* Modal Top Header & Status Bar */}
            <div className="flex items-center justify-between px-4 pt-4 pb-2 relative z-10">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#030304]">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-primary-container" />
                </span>
                <span className="text-[11px] leading-[14px] text-primary uppercase tracking-wider font-semibold">
                  DEPOSIT PROCESSING
                </span>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSubmittedDepositReceipt(null)}
                className="w-11 h-11 rounded-full bg-[#030304] flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Hero Pending State Header */}
            <div className="flex flex-col items-center text-center px-4 pt-3 pb-4 relative z-10">
              <div className="relative mb-3">
                <div className="w-16 h-16 rounded-full bg-gradient-to-b from-primary/20 to-primary-container/5 flex items-center justify-center shadow-md">
                  <span className="material-symbols-outlined text-primary text-[32px] animate-pulse">
                    hourglass_top
                  </span>
                </div>
                <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-surface-highest flex items-center justify-center shadow">
                  <span className="material-symbols-outlined text-primary text-[14px]">sync</span>
                </div>
              </div>
              <h2 className="text-[18px] leading-[24px] text-on-surface font-bold tracking-tight">
                Deposit Under Review
              </h2>
              <p className="text-[12px] leading-[16px] text-on-surface-variant mt-1 max-w-xs">
                Your deposit request has been submitted. Our financial team is verifying your payment details and will
                credit USDT to your main balance.
              </p>
            </div>

            {/* Transaction Summary Card */}
            <div className="mx-4 bg-[#030304] rounded-lg p-4 shadow-sm flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] leading-[16px] text-on-surface-variant">Deposit Amount</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-[24px] leading-[32px] text-primary font-bold font-mono-tabular">
                    ${formatUsd(submittedDepositReceipt.amount)}
                  </span>
                  <span className="text-[14px] leading-[20px] text-primary font-semibold">USDT</span>
                </div>
              </div>

              <div className="h-px bg-surface-variant/40 w-full" />

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Method</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-primary-container shrink-0" />
                    <span className="text-[12px] leading-[16px] text-on-surface font-medium">
                      {submittedDepositReceipt.gateway === 'Binance' ? 'Binance Pay' : 'Bybit UID'}
                    </span>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant font-mono-tabular truncate">
                      ({submittedDepositReceipt.officeId})
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Reference / TxID</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(submittedDepositReceipt.trxId);
                        setCopiedReceiptTxId(true);
                        setTimeout(() => setCopiedReceiptTxId(false), 1500);
                      } catch {
                        // ignore clipboard errors
                      }
                    }}
                    className="flex items-center gap-1 group min-w-0"
                  >
                    <span className="text-[12px] leading-[16px] text-on-surface font-mono group-hover:text-primary transition-colors truncate">
                      {copiedReceiptTxId ? 'Copied!' : submittedDepositReceipt.trxId}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-on-surface-variant group-hover:text-primary transition-colors shrink-0">
                      {copiedReceiptTxId ? 'check' : 'content_copy'}
                    </span>
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Destination</span>
                  <div className="flex items-center gap-1 text-secondary">
                    <span
                      className="material-symbols-outlined text-[15px]"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      verified
                    </span>
                    <span className="text-[12px] leading-[16px] text-on-surface font-medium">Main Spot Wallet</span>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Submitted At</span>
                  <span className="text-[12px] leading-[16px] text-on-surface">
                    {formatDateTime(submittedDepositReceipt.submittedAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Est. Credit</span>
                  <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/15 text-secondary">
                    <span className="material-symbols-outlined text-[14px]">schedule</span>
                    <span className="text-[11px] leading-[14px] font-semibold">5 - 15 Minutes</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Verification Progress Stepper Card */}
            <div className="mx-4 mt-3 bg-[#030304] rounded-lg p-4 shadow-sm flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <span className="text-[11px] leading-[14px] text-on-surface-variant font-semibold tracking-wider uppercase">
                  VERIFICATION PROGRESS
                </span>
                <span className="text-[11px] leading-[14px] text-primary font-medium">Step 2 of 3</span>
              </div>

              <div className="relative flex flex-col gap-4">
                <div className="absolute left-4 top-4 bottom-4 w-0.5 bg-surface-variant/70 -translate-x-1/2 z-0" />
                <div className="absolute left-4 top-4 h-[35%] w-0.5 bg-secondary-container -translate-x-1/2 z-0" />

                {/* Step 1: Completed */}
                <div className="relative z-10 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-secondary-container flex items-center justify-center shrink-0 shadow-sm">
                    <span className="material-symbols-outlined text-on-secondary-container text-[18px] font-bold">
                      check
                    </span>
                  </div>
                  <div className="flex flex-col min-w-0 pt-0.5">
                    <span className="text-[16px] leading-tight font-semibold text-on-surface">Request Submitted</span>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">
                      Details and payment screenshot uploaded.
                    </span>
                  </div>
                </div>

                {/* Step 2: In Progress */}
                <div className="relative z-10 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-surface-highest flex items-center justify-center shrink-0 shadow-md">
                    <span className="material-symbols-outlined text-primary text-[18px] animate-spin">refresh</span>
                  </div>
                  <div className="flex flex-col min-w-0 pt-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[16px] leading-tight text-primary font-semibold">
                        Financial Team Verification
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-primary-container/20 text-primary rounded">
                        ACTIVE
                      </span>
                    </div>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">
                      Verifying TxID and payment screenshot.
                    </span>
                  </div>
                </div>

                {/* Step 3: Pending */}
                <div className="relative z-10 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-surface-variant flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-on-surface-variant text-[18px]">
                      account_balance_wallet
                    </span>
                  </div>
                  <div className="flex flex-col min-w-0 pt-0.5 opacity-60">
                    <span className="text-[16px] leading-tight font-semibold text-on-surface">
                      USDT Credited to Wallet
                    </span>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">
                      Balance added to your main account.
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Notification Advisory Box */}
            <div className="mx-4 mt-3 p-3 rounded-lg bg-[#030304]/60 flex items-start gap-2">
              <div className="p-1 rounded bg-primary-container/10 shrink-0 mt-0.5">
                <span
                  className="material-symbols-outlined text-primary text-[18px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  notifications_active
                </span>
              </div>
              <p className="text-[12px] leading-relaxed text-on-surface-variant">
                You will receive an in-app alert and push notification once your deposit is approved and USDT has been
                credited.
              </p>
            </div>

            {/* Action Buttons */}
            <div className="px-4 pt-4 pb-6 flex flex-col gap-2 mt-1">
              <button
                type="button"
                onClick={() => {
                  setSubmittedDepositReceipt(null);
                  setMobileWalletTab('HOME');
                  setTimeout(() => {
                    openMobileHistory();
                  }, 100);
                }}
                className="w-full h-12 bg-primary-container hover:bg-primary text-on-primary text-[14px] leading-[20px] font-bold rounded-lg flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.99]"
              >
                <span className="material-symbols-outlined text-[20px]">receipt_long</span>
                <span>View Deposit History</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubmittedDepositReceipt(null);
                  setMobileWalletTab('HOME');
                }}
                className="w-full h-11 bg-transparent hover:bg-[#030304] text-on-surface-variant hover:text-on-surface text-[14px] leading-[20px] font-medium rounded-lg flex items-center justify-center transition-colors"
              >
                <span>Back to Wallet / Done</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {submittedWithdrawReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Withdrawal Under Review"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm overflow-y-auto flex items-start sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-black rounded-xl shadow-xl overflow-hidden flex flex-col relative my-auto">
            {/* Ambient Glow Decorator */}
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-48 h-20 bg-primary-container/10 blur-3xl pointer-events-none rounded-full" />

            {/* Modal Top Header & Status Bar */}
            <div className="flex items-center justify-between px-4 pt-4 pb-2 relative z-10">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#030304]">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-primary-container" />
                </span>
                <span className="text-[11px] leading-[14px] text-primary uppercase tracking-wider font-semibold">
                  WITHDRAWAL PROCESSING
                </span>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setSubmittedWithdrawReceipt(null)}
                className="w-11 h-11 rounded-full bg-[#030304] flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {/* Hero Pending State Header */}
            <div className="flex flex-col items-center text-center px-4 pt-3 pb-4 relative z-10">
              <div className="relative mb-3">
                <div className="w-16 h-16 rounded-full bg-gradient-to-b from-primary/20 to-primary-container/5 flex items-center justify-center shadow-md">
                  <span className="material-symbols-outlined text-primary text-[32px] animate-pulse">
                    hourglass_top
                  </span>
                </div>
                <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-surface-highest flex items-center justify-center shadow">
                  <span className="material-symbols-outlined text-primary text-[14px]">sync</span>
                </div>
              </div>
              <h2 className="text-[18px] leading-[24px] text-on-surface font-bold tracking-tight">
                Withdrawal Under Review
              </h2>
              <p className="text-[12px] leading-[16px] text-on-surface-variant mt-1 max-w-xs">
                Your withdrawal request has been submitted. Our financial team is verifying your payment details and will
                transfer USDT directly to your recipient account.
              </p>
            </div>

            {/* Transaction Summary Card */}
            <div className="mx-4 bg-[#030304] rounded-lg p-4 shadow-sm flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] leading-[16px] text-on-surface-variant">Withdraw Amount</span>
                <div className="flex items-baseline gap-1">
                  <span className="text-[24px] leading-[32px] text-primary font-bold font-mono-tabular">
                    ${formatUsd(submittedWithdrawReceipt.amount)}
                  </span>
                  <span className="text-[14px] leading-[20px] text-primary font-semibold">USDT</span>
                </div>
              </div>

              <div className="h-px bg-surface-variant/40 w-full" />

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Method</span>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-primary-container shrink-0" />
                    <span className="text-[12px] leading-[16px] text-on-surface font-medium">
                      {submittedWithdrawReceipt.gateway === 'Binance' ? 'Binance Pay' : 'Bybit UID'}
                    </span>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant font-mono-tabular truncate">
                      ({submittedWithdrawReceipt.destination})
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Reference / TxID</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(submittedWithdrawReceipt.refId);
                        setCopiedWithdrawRef(true);
                        setTimeout(() => setCopiedWithdrawRef(false), 1500);
                      } catch {
                        // ignore clipboard errors
                      }
                    }}
                    className="flex items-center gap-1 group min-w-0"
                  >
                    <span className="text-[12px] leading-[16px] text-on-surface font-mono group-hover:text-primary transition-colors truncate">
                      {copiedWithdrawRef ? 'Copied!' : submittedWithdrawReceipt.refId}
                    </span>
                    <span className="material-symbols-outlined text-[16px] text-on-surface-variant group-hover:text-primary transition-colors shrink-0">
                      {copiedWithdrawRef ? 'check' : 'content_copy'}
                    </span>
                  </button>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Target Account</span>
                  <div className="flex items-center gap-1 text-secondary">
                    <span
                      className="material-symbols-outlined text-[15px]"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      verified
                    </span>
                    <span className="text-[12px] leading-[16px] text-on-surface font-medium">
                      Bybit / Binance UID Verified
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Submitted At</span>
                  <span className="text-[12px] leading-[16px] text-on-surface">
                    {formatDateTime(submittedWithdrawReceipt.submittedAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Est. Transfer</span>
                  <div className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/15 text-secondary">
                    <span className="material-symbols-outlined text-[14px]">schedule</span>
                    <span className="text-[11px] leading-[14px] font-semibold">5 - 15 Minutes</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Verification Progress Stepper Card */}
            <div className="mx-4 mt-3 bg-[#030304] rounded-lg p-4 shadow-sm flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <span className="text-[11px] leading-[14px] text-on-surface-variant font-semibold tracking-wider uppercase">
                  VERIFICATION PROGRESS
                </span>
                <span className="text-[11px] leading-[14px] text-primary font-medium">Step 2 of 3</span>
              </div>

              <div className="relative flex flex-col gap-4">
                <div className="absolute left-4 top-4 bottom-4 w-0.5 bg-surface-variant/70 -translate-x-1/2 z-0" />
                <div className="absolute left-4 top-4 h-[35%] w-0.5 bg-secondary-container -translate-x-1/2 z-0" />

                {/* Step 1: Completed */}
                <div className="relative z-10 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-secondary-container flex items-center justify-center shrink-0 shadow-sm">
                    <span className="material-symbols-outlined text-on-secondary-container text-[18px] font-bold">
                      check
                    </span>
                  </div>
                  <div className="flex flex-col min-w-0 pt-0.5">
                    <span className="text-[16px] leading-tight font-semibold text-on-surface">Request Submitted</span>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">
                      Details and withdrawal request recorded.
                    </span>
                  </div>
                </div>

                {/* Step 2: In Progress */}
                <div className="relative z-10 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-surface-highest flex items-center justify-center shrink-0 shadow-md">
                    <span className="material-symbols-outlined text-primary text-[18px] animate-spin">refresh</span>
                  </div>
                  <div className="flex flex-col min-w-0 pt-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[16px] leading-tight text-primary font-semibold">
                        Financial Team Verification
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-primary-container/20 text-primary rounded">
                        ACTIVE
                      </span>
                    </div>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">
                      Verifying recipient Pay ID / Bybit UID accuracy.
                    </span>
                  </div>
                </div>

                {/* Step 3: Pending */}
                <div className="relative z-10 flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-surface-variant flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-on-surface-variant text-[18px]">
                      account_balance_wallet
                    </span>
                  </div>
                  <div className="flex flex-col min-w-0 pt-0.5 opacity-60">
                    <span className="text-[16px] leading-tight font-semibold text-on-surface">
                      USDT Transferred to Recipient
                    </span>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">
                      Direct transfer to your designated wallet.
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Notification Advisory Box */}
            <div className="mx-4 mt-3 p-3 rounded-lg bg-[#030304]/60 flex items-start gap-2">
              <div className="p-1 rounded bg-primary-container/10 shrink-0 mt-0.5">
                <span
                  className="material-symbols-outlined text-primary text-[18px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  notifications_active
                </span>
              </div>
              <p className="text-[12px] leading-relaxed text-on-surface-variant">
                You will receive an in-app alert and push notification once your withdrawal is approved and USDT has
                been sent.
              </p>
            </div>

            {/* Action Buttons */}
            <div className="px-4 pt-4 pb-6 flex flex-col gap-2 mt-1">
              <button
                type="button"
                onClick={() => {
                  setSubmittedWithdrawReceipt(null);
                  setMobileWalletTab('HOME');
                  setTimeout(() => {
                    openMobileHistory();
                  }, 100);
                }}
                className="w-full h-12 bg-primary-container hover:bg-primary text-on-primary text-[14px] leading-[20px] font-bold rounded-lg flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.99]"
              >
                <span className="material-symbols-outlined text-[20px]">receipt_long</span>
                <span>View Withdrawal History</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubmittedWithdrawReceipt(null);
                  setMobileWalletTab('HOME');
                }}
                className="w-full h-11 bg-transparent hover:bg-[#030304] text-on-surface-variant hover:text-on-surface text-[14px] leading-[20px] font-medium rounded-lg flex items-center justify-center transition-colors"
              >
                <span>Back to Wallet / Done</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {submittedSendReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="USDT Sent Successfully"
          className="fixed inset-0 z-50 bg-surface text-on-surface flex flex-col justify-between overflow-y-auto"
        >
          <div className="w-full max-w-md mx-auto min-h-dvh flex flex-col justify-between px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {/* Top Header */}
            <header className="flex items-center justify-between w-full pt-1 pb-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary-container/15 border border-secondary-container/30 text-secondary text-[11px] leading-[14px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary-container" />
                <span>TRANSFER COMPLETED</span>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setSubmittedSendReceipt(null)}
                className="w-11 h-11 rounded-full bg-black border border-[#16181f] flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-[#030304] transition-all duration-150 active:scale-95"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </header>

            {/* Main Content */}
            <div className="flex-1 flex flex-col justify-center py-4 space-y-6">
              {/* Hero Section */}
              <section className="flex flex-col items-center text-center space-y-3">
                <div className="relative flex items-center justify-center w-20 h-20">
                  <div className="absolute inset-0 rounded-full bg-secondary-container/20 animate-ping opacity-75" />
                  <div className="relative w-14 h-14 rounded-full bg-secondary-container flex items-center justify-center shadow-lg shadow-secondary-container/25">
                    <span
                      className="material-symbols-outlined text-on-secondary-fixed text-[32px]"
                      style={{ fontVariationSettings: "'FILL' 1, 'wght' 700" }}
                    >
                      check
                    </span>
                  </div>
                </div>
                <div className="space-y-1 max-w-xs">
                  <h2 className="text-[24px] leading-[32px] font-bold tracking-[-0.015em] text-on-surface">
                    USDT Sent Successfully
                  </h2>
                  <p className="text-[14px] leading-[20px] text-on-surface-variant">
                    Your instant transfer has been credited to the recipient&apos;s account.
                  </p>
                </div>
              </section>

              {/* Transaction Summary Card */}
              <section className="bg-black border border-[#16181f] rounded-xl p-4 space-y-3">
                <div className="flex items-baseline justify-between pb-3 border-b border-[#16181f]">
                  <span className="text-[14px] leading-[20px] text-on-surface-variant">Amount Sent</span>
                  <span className="text-[20px] leading-[28px] font-semibold text-on-surface tabular-nums font-mono-tabular">
                    ${formatUsd(submittedSendReceipt.amount)} USDT
                  </span>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-[16px] text-on-surface-variant">Recipient</span>
                    <span className="text-[14px] leading-[20px] font-semibold text-on-surface text-right truncate">
                      {submittedSendReceipt.recipientLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-[16px] text-on-surface-variant">Method</span>
                    <span className="text-[14px] leading-[20px] font-semibold text-on-surface text-right">
                      Nepefy Pay (Instant)
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-[16px] text-on-surface-variant">Network Fee</span>
                    <span className="text-[14px] leading-[20px] font-semibold text-secondary text-right font-mono-tabular">
                      {submittedSendReceipt.fee <= 0
                        ? '$0.00 USDT (Free)'
                        : `$${formatUsd(submittedSendReceipt.fee)} USDT`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-[16px] text-on-surface-variant">Transaction ID</span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(submittedSendReceipt.referenceId);
                          setCopiedSendTxId(true);
                          setTimeout(() => setCopiedSendTxId(false), 1500);
                        } catch {
                          // ignore clipboard errors
                        }
                      }}
                      className="inline-flex items-center gap-1.5 text-[14px] leading-[20px] font-semibold text-on-surface hover:text-primary-container transition-colors active:scale-95 font-mono"
                    >
                      <span>{copiedSendTxId ? 'Copied!' : submittedSendReceipt.referenceId}</span>
                      <span
                        className={`material-symbols-outlined text-[16px] ${
                          copiedSendTxId ? 'text-secondary' : 'text-on-surface-variant'
                        }`}
                      >
                        {copiedSendTxId ? 'check' : 'content_copy'}
                      </span>
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-[16px] text-on-surface-variant">Time</span>
                    <span className="text-[12px] leading-[16px] text-on-surface-variant text-right">
                      {formatDateTime(submittedSendReceipt.sentAt)}
                    </span>
                  </div>
                </div>
              </section>
            </div>

            {/* Bottom Actions */}
            <footer className="w-full pt-3 pb-2 space-y-3">
              <button
                type="button"
                onClick={() => {
                  setSubmittedSendReceipt(null);
                  setMobileWalletTab('HOME');
                }}
                className="w-full h-12 rounded-lg bg-primary-container text-on-primary-fixed text-[14px] leading-[20px] font-semibold flex items-center justify-center transition-all duration-150 hover:bg-primary-fixed-dim active:scale-95"
              >
                Done / Back to Wallet
              </button>
              <button
                type="button"
                onClick={() => {
                  setSubmittedSendReceipt(null);
                  setMobileWalletTab('HOME');
                  setTimeout(() => {
                    openMobileHistory();
                  }, 100);
                }}
                className="w-full h-12 rounded-lg bg-black border border-[#16181f] text-on-surface text-[14px] leading-[20px] font-semibold flex items-center justify-center transition-all duration-150 hover:bg-[#030304] active:scale-95"
              >
                View Send History
              </button>
            </footer>
          </div>
        </div>
      )}

      <QrScannerModal
        open={sendQrScannerOpen}
        title="Scan Recipient QR"
        subtitle={
          sendMethodTab === 'onchain'
            ? "Point your camera at the recipient's wallet QR code."
            : "Point your camera at another user's Nepefy QR code."
        }
        onClose={() => setSendQrScannerOpen(false)}
        onResult={handleScannedRecipient}
      />

      <ErrorPopupModal
        open={notice?.type === 'err'}
        message={notice?.text || ''}
        onClose={() => setNotice(null)}
      />

      <SecurityConfirmModal
        open={pendingAction !== null}
        title={
          pendingAction === 'DEPOSIT'
            ? 'Authorize Deposit Request'
            : pendingAction === 'WITHDRAW'
            ? 'Authorize Withdrawal Request'
            : 'Authorize Send USDT Transfer'
        }
        description={
          pendingAction === 'DEPOSIT'
            ? `Verify with your ${
                user.two_fa_enabled ? '6-digit Authenticator code' : 'Account Password'
              } to submit $${formatUsd(Number(depAmount) || 0)} USDT via ${depGateway}.`
            : pendingAction === 'WITHDRAW'
            ? `Verify with your ${
                user.two_fa_enabled ? '6-digit Authenticator code' : 'Account Password'
              } to withdraw $${formatUsd(Number(wdrAmount) || 0)} USDT (+ $${formatUsd(withdrawFeeUsd)} fee) via ${wdrGateway}.`
            : `Verify with your ${
                user.two_fa_enabled ? '6-digit Authenticator code' : 'Account Password'
              } to send $${formatUsd(recipientReceivesAmount)} USDT (fee $${formatUsd(sendFeeUsd)} deducted) to ${sendRecipient}.`
        }
        authenticatorEnabled={Boolean(user.two_fa_enabled)}
        onClose={() => setPendingAction(null)}
        onAuthorize={authorizeAction}
      />
    </div>
  );
};
