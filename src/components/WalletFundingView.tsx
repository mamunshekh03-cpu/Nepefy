import React, { useEffect, useMemo, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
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
import { TransactionHistoryTable } from './TransactionHistoryTable';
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
    officeId: '904182775',
    trxLabel: 'Binance TrxID',
    trxPlaceholder: 'BN9948201190X',
    destinationLabel: 'Binance Pay ID / UID or TRC20',
    withdrawPlaceholder: 'e.g. BINANCE-UID-449102 or TRC20 address',
    eta: '5–15 min review',
  },
  Bybit: {
    depositChannelLabel: 'Bybit Internal · Zero Fee',
    officeLabel: 'Official Bybit UID',
    officeId: '55109283',
    trxLabel: 'Bybit TrxID',
    trxPlaceholder: 'BYB883920145',
    destinationLabel: 'Bybit UID or TRC20',
    withdrawPlaceholder: 'e.g. BYBIT-UID-882104 or TRC20 address',
    eta: '5–15 min review',
  },
};

// Mobile-only presentation class tokens (reference Obsidian wallet styling).
const M_INPUT_CLASS =
  'w-full h-11 px-3 text-sm font-mono-tabular text-[#f8fafc] placeholder:text-[#64748b] bg-[#080808] border border-[#1f1f1f] rounded-md focus:outline-none focus:border-[#f0b90b]';
const M_AMOUNT_CLASS =
  'w-full h-11 pl-7 pr-16 text-lg font-bold font-mono-tabular text-[#f8fafc] bg-[#080808] border border-[#1f1f1f] rounded-md focus:outline-none focus:border-[#f0b90b]';
const M_FORM_CARD_CLASS = 'rounded-lg border border-[#111111] bg-[#0d0d0d] p-3.5 space-y-3';
const M_LABEL_CLASS = 'block text-xs font-semibold text-[#94a3b8]';

const mChipClass = (active: boolean) =>
  `flex-1 min-h-[40px] rounded-md border text-xs font-mono-tabular font-semibold transition-colors ${
    active
      ? 'border-[#f0b90b] bg-[#f0b90b]/15 text-[#f0b90b]'
      : 'border-[#111111] bg-[#0a0a0a] text-[#94a3b8]'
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
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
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
}) => {
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawRequest[]>([]);
  const [activeTab, setActiveTab] = useState<'DEPOSIT' | 'WITHDRAW' | 'SEND'>(initialMode || 'DEPOSIT');
  const [hideBalance, setHideBalance] = useState(false);
  const [mobileWalletTab, setMobileWalletTab] = useState<
    'HOME' | 'DEPOSIT' | 'WITHDRAW' | 'SEND'
  >(initialMode || 'HOME');
  useHistoryOverlay(mobileWalletTab !== 'HOME', () => setMobileWalletTab('HOME'), 'wallet-subview');

  // Deposit state
  const [depAmount, setDepAmount] = useState('500');
  const [depGateway, setDepGateway] = useState<'Binance' | 'Bybit'>('Binance');
  const [depChannelTab, setDepChannelTab] = useState<'Binance' | 'Bybit' | 'On-Chain'>('Binance');
  const [hideSmallBalances, setHideSmallBalances] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [desktopAssetTab, setDesktopAssetTab] = useState<'OVERVIEW' | 'SPOT' | 'FUNDING' | 'EARN'>('OVERVIEW');
  const [showAllMobileTx, setShowAllMobileTx] = useState(false);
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

  // টাইপ করার সাথে সাথে matched email/name/UID suggestion লোড (250ms debounce)।
  useEffect(() => {
    if (sendMethodTab !== 'internal') {
      setRecipientSuggestions([]);
      return;
    }
    const q = sendRecipient.trim();
    if (q.length < 3) {
      setRecipientSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      apiFetch<{ suggestions: RecipientSuggestion[] }>(
        `/api/transfers/recipient-suggestions?q=${encodeURIComponent(q)}`
      )
        .then((res) => {
          if (!cancelled) setRecipientSuggestions(res.suggestions || []);
        })
        .catch(() => {
          if (!cancelled) setRecipientSuggestions([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [sendRecipient, sendMethodTab]);

  const showRecipientSuggestions =
    sendMethodTab === 'internal' &&
    recipientFocused &&
    sendRecipient.trim().length >= 3 &&
    sendRecipient.trim().toLowerCase() !== suggestionsDismissedFor &&
    recipientSuggestions.length > 0;

  const selectRecipientSuggestion = (suggestion: RecipientSuggestion) => {
    setSendRecipient(suggestion.email);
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

  useEffect(() => {
    if (!initialMode) return;
    setActiveTab(initialMode);
    setMobileWalletTab(initialMode);
  }, [initialMode, initialModeNonce]);

  const openMobileHistory = () => {
    setSubmittedDepositReceipt(null);
    setSubmittedWithdrawReceipt(null);
    setSubmittedSendReceipt(null);
    setMobileWalletTab('HOME');
    window.setTimeout(() => {
      openMobileHistory();
    }, 60);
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
  const parsedDepAmount = Math.max(0, Number(depAmount) || 0);
  const parsedWdrAmount = Math.max(0, Number(wdrAmount) || 0);
  const parsedSendAmount = Math.max(0, Number(sendAmount) || 0);
  const recipientReceivesAmount = Math.max(0, Number((parsedSendAmount - sendFeeUsd).toFixed(2)));
  const totalWithdrawDebit = parsedWdrAmount > 0 ? parsedWdrAmount + withdrawFeeUsd : 0;
  const totalSendDebit = parsedSendAmount > 0 ? parsedSendAmount : 0;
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
    <div className="space-y-4">
      <h1 className="sr-only">Wallet</h1>

      {/* ============================ MOBILE (< 1024px) ============================ */}
      <div className="lg:hidden space-y-4 bg-black">
        {mobileWalletTab === 'HOME' ? (
          <div className="space-y-6 pb-4">
            {notice && notice.type === 'ok' && (
              <div
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  notice.type === 'ok'
                    ? 'border-[#3fe397]/30 bg-[#3fe397]/12 text-[#3fe397]'
                    : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/12 text-[#ff3b3b]'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 text-xs font-semibold text-[#e2e2ea] active:opacity-80"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Available Balance Card */}
            {(() => {
              const profitVal = Number(user.profit_balance || 0);
              return (
                <section className="bg-black rounded-xl p-4 border border-[#1a1a1a]">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[12px] leading-[16px] text-on-surface-variant">Available Balance (USDT)</span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-secondary/15 text-secondary text-[11px] leading-[14px] font-medium tabular-nums font-mono-tabular">
                      <span className="material-symbols-outlined text-[14px]">trending_up</span>
                      {hideBalance ? '••••' : `+$${formatUsd(profitVal)} Profit`}
                    </span>
                  </div>

                  <div className="mb-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[32px] leading-[40px] font-bold tracking-[-0.02em] text-on-surface tabular-nums font-mono-tabular">
                        {hideBalance ? '••••••••' : `$${formatUsd(user.main_balance)}`}
                      </span>
                      <span className="text-[16px] leading-[22px] font-semibold text-on-surface-variant">USDT</span>
                    </div>
                    <p className="text-[14px] leading-[20px] text-on-surface-variant tabular-nums font-mono-tabular">
                      {hideBalance
                        ? '••••••••'
                        : displayCurrency === 'USD'
                          ? `≈ $${formatUsd(user.main_balance)} USD`
                          : `≈ ${formatFiatAmount(user.main_balance * fiatRatePerUsdt, displayCurrency)} ${displayCurrency}`}
                    </p>
                  </div>

                  <div className="grid grid-cols-4 gap-y-3 gap-x-1 px-1 pt-4">
                    {(
                      [
                        {
                          label: 'Deposit',
                          icon: 'download',
                          iconClass: 'text-[#3FE397]',
                          tileClass: 'bg-[#3FE397]/15',
                          onClick: () => {
                            switchMode('DEPOSIT');
                            setMobileWalletTab('DEPOSIT');
                          },
                        },
                        {
                          label: 'Send',
                          icon: 'send',
                          iconClass: 'text-[#F0B90B]',
                          tileClass: 'bg-[#F0B90B]/15',
                          onClick: () => {
                            switchMode('SEND');
                            setMobileWalletTab('SEND');
                          },
                        },
                        {
                          label: 'Withdraw',
                          icon: 'upload',
                          iconClass: 'text-[#ff3b3b]',
                          tileClass: 'bg-[#ff3b3b]/15',
                          onClick: () => {
                            switchMode('WITHDRAW');
                            setMobileWalletTab('WITHDRAW');
                          },
                        },
                        {
                          label: 'P2P',
                          icon: 'swap_horiz',
                          iconClass: 'text-[#38BDF8]',
                          tileClass: 'bg-[#38BDF8]/15',
                          onClick: () => onNavigateTab?.('p2p'),
                        },
                      ]
                    ).map((act) => (
                      <button
                        key={act.label}
                        type="button"
                        aria-label={act.label}
                        onClick={act.onClick}
                        className="group flex flex-col items-center gap-2 focus:outline-none"
                      >
                        <span
                          className={`flex h-12 w-12 items-center justify-center rounded-full ${act.tileClass} transition-transform group-hover:scale-105 active:scale-95`}
                        >
                          <span className={`material-symbols-outlined text-[24px] leading-none ${act.iconClass}`}>
                            {act.icon}
                          </span>
                        </span>
                        <span className="text-[11px] leading-[14px] font-medium text-on-surface">{act.label}</span>
                      </button>
                    ))}
                  </div>
                </section>
              );
            })()}

            {/* My Assets: USDT broken out by account (Available / Stake / IPO / Profit),
                spot coin holdings labelled Spot / Open Order */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-[18px] leading-[24px] font-semibold text-on-surface">My Assets</h3>
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hideSmallBalances}
                    onChange={(e) => setHideSmallBalances(e.target.checked)}
                    className="w-4 h-4 rounded border-[#1a1a1a] bg-[#0a0a0a] text-primary-container focus:ring-primary-container"
                  />
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Hide small balances</span>
                </label>
              </div>

              <div className="relative">
                <span className="material-symbols-outlined text-[18px] text-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                  search
                </span>
                <input
                  type="text"
                  value={assetSearch}
                  onChange={(e) => setAssetSearch(e.target.value)}
                  placeholder="Search coin"
                  className="w-full h-11 pl-10 pr-4 rounded-lg bg-black border border-[#1a1a1a] text-on-surface placeholder:text-on-surface-variant/70 text-[14px] leading-[20px] focus:outline-none focus:border-primary-container transition-colors"
                />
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
                };

                const profitBalance = Number(user.profit_balance || 0);
                const bucket = (
                  key: string,
                  title: string,
                  value: number
                ): AssetRow => ({
                  key,
                  iconSymbol: 'USDT',
                  title,
                  subtitle: 'USDT',
                  qtyText: `${formatUsd(value)} USDT`,
                  usdValue: value,
                  kind: 'bucket',
                });

                const coinItems: AssetRow[] = holdings.map((h) => {
                  const livePrice = livePriceByAsset.get(h.asset) ?? h.avg_entry_price;
                  const mkt = markets.find((m) => m.base_asset === h.asset);
                  return {
                    key: `coin-${h.asset}`,
                    iconSymbol: h.asset,
                    title: h.asset,
                    subtitle: mkt?.name ? `${mkt.name} · Spot / Open Order` : 'Spot / Open Order',
                    qtyText: `${Number(h.quantity || 0).toFixed(4)} ${h.asset}`,
                    usdValue: Number(h.quantity || 0) * Number(livePrice || 0),
                    kind: 'coin' as const,
                  };
                });
                coinItems.sort((a, b) => b.usdValue - a.usdValue);

                // Display order: Available, then Trade coins, then Stake / IPO /
                // Profit. Locked & Claimable appear only while they hold funds.
                const orderedItems: AssetRow[] = [
                  bucket('available', 'Available Balance', user.main_balance),
                  ...coinItems,
                  bucket('stake', 'Fixed Plan', activeStakePrincipal),
                  bucket('ipo', 'Token Launch', presalePrincipal),
                  bucket('profit', 'Profit', profitBalance),
                  ...(user.locked_balance > 0
                    ? [bucket('locked', 'Locked Funds', user.locked_balance)]
                    : []),
                  ...(user.claimable_balance > 0
                    ? [bucket('claimable', 'Claimable', user.claimable_balance)]
                    : []),
                ];

                const q = assetSearch.trim().toLowerCase();
                const visibleAssets = orderedItems.filter((item) => {
                  if (hideSmallBalances && item.usdValue < 10) return false;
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
                    <div className="bg-black rounded-xl px-4 py-6 border border-[#1a1a1a] text-center text-xs text-on-surface-variant">
                      {assetSearch.trim()
                        ? 'No matching assets found.'
                        : 'No assets to show — try turning off "Hide small balances".'}
                    </div>
                  );
                }

                return (
                  <div className="bg-black rounded-xl border border-[#1a1a1a] divide-y divide-[#1a1a1a] overflow-hidden">
                    {visibleAssets.map((item) => (
                      <div key={item.key} className="px-4 py-3.5 flex items-center gap-3">
                        <CryptoIcon symbol={item.iconSymbol} className="w-9 h-9 shrink-0" />
                        <div className="flex-1 min-w-0">
                          <div className="text-[15px] leading-[20px] font-semibold text-on-surface truncate">
                            {item.title}
                          </div>
                          <div className="text-[12px] leading-[16px] text-on-surface-variant truncate">
                            {item.subtitle}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[15px] leading-[20px] font-semibold text-on-surface tabular-nums font-mono-tabular">
                            {hideBalance ? '••••' : `$${formatUsd(item.usdValue)}`}
                          </div>
                          <div className="text-[12px] leading-[16px] text-on-surface-variant tabular-nums font-mono-tabular">
                            {hideBalance ? '••••' : item.qtyText}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </section>

            {/* Recent Transactions */}
            <section
              id="mobile-recent-tx"
              className="bg-black rounded-xl p-4 border border-[#1a1a1a] space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[18px] leading-[24px] font-semibold text-on-surface">Recent Transactions</h3>
                {ledger.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllMobileTx((v) => !v)}
                    className="text-[12px] leading-[16px] font-medium text-primary-container hover:underline flex items-center gap-0.5"
                  >
                    <span>{showAllMobileTx ? 'Show Less' : 'View All'}</span>
                    <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                  </button>
                )}
              </div>

              {ledger.length === 0 ? (
                <div className="py-6 text-center text-xs text-on-surface-variant">
                  No transactions yet. Your activity will appear here.
                </div>
              ) : (
                <div className="divide-y divide-[#1a1a1a]">
                  {ledger.slice(0, showAllMobileTx ? 20 : 5).map((entry) => {
                    const status = entry.status || 'SUCCESS';
                    const isPending = status === 'PENDING';
                    const isNegative = status === 'REJECTED' || status === 'FAILED';
                    const isInflow = entry.amount > 0 && !isNegative;
                    const isOutflow = entry.amount < 0 || isNegative;
                    const amountText =
                      entry.amount > 0
                        ? isNegative
                          ? `$${formatUsd(entry.amount)}`
                          : `+$${formatUsd(entry.amount)}`
                        : entry.amount < 0
                          ? `-$${formatUsd(Math.abs(entry.amount))}`
                          : `$${formatUsd(0)}`;
                    return (
                      <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                              isInflow
                                ? 'bg-secondary/15 text-secondary'
                                : isOutflow
                                  ? 'bg-[#ff3b3b]/12 text-[#ff3b3b]'
                                  : 'bg-[#0a0a0a] text-on-surface-variant'
                            }`}
                          >
                            <span className="material-symbols-outlined text-[18px]">
                              {isInflow ? 'arrow_downward' : entry.tx_type.toUpperCase().includes('SEND') ? 'send' : 'arrow_upward'}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[14px] leading-[20px] text-on-surface font-medium truncate">
                              {mobileTxTitle(entry.tx_type)}
                            </div>
                            <div className="text-[12px] leading-[16px] text-on-surface-variant truncate">
                              {formatDateTime(entry.created_at)}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div
                            className={`text-[16px] leading-[22px] font-semibold tabular-nums font-mono-tabular ${
                              isInflow ? 'text-secondary' : isOutflow ? 'text-error' : 'text-on-surface-variant'
                            }`}
                          >
                            {hideBalance ? '••••' : amountText}
                          </div>
                          <div className="text-[11px] leading-[14px] text-on-surface-variant">
                            {isPending
                              ? 'Under Review'
                              : status === 'REJECTED'
                                ? 'Rejected'
                                : status === 'FAILED'
                                  ? 'Failed'
                                  : 'Completed'}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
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
                  onClick={() => setMobileWalletTab('HOME')}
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
                          : mobileWalletTab === 'WITHDRAW'
                            ? 'Enter your Binance Pay ID or Bybit UID, choose your withdrawal amount, and submit for 5–15 min processing.'
                            : 'Enter a recipient Email or User ID to transfer USDT instantly.',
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
            </div>

            {notice && notice.type === 'ok' && (
              <div
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  notice.type === 'ok'
                    ? 'border-[#3fe397]/30 bg-[#3fe397]/12 text-[#3fe397]'
                    : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/12 text-[#ff3b3b]'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 text-xs font-semibold text-[#e2e2ea] active:opacity-80"
                >
                  Dismiss
                </button>
              </div>
            )}

            {mobileWalletTab === 'DEPOSIT' && (
              <form onSubmit={submitDeposit} className="flex flex-col w-full gap-4 pb-6">
                {/* Platform Selector Tabs */}
                <div className="flex flex-col gap-1">
                  <div className="grid grid-cols-3 gap-1 bg-black p-1 rounded-xl border border-[#1a1a1a]">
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
                              setCopiedOfficeId(false);
                              setNotice(null);
                            } else {
                              setNotice({
                                type: 'ok',
                                text: 'On-Chain direct deposits are coming soon. Use Binance Pay or Bybit UID for 0-fee deposits.',
                              });
                            }
                          }}
                          className={`py-2.5 px-1 rounded-lg text-[12px] leading-[16px] flex items-center justify-center gap-1 transition-all ${
                            active
                              ? 'bg-primary-container text-on-primary-container shadow-sm font-semibold'
                              : 'text-on-surface-variant hover:text-on-surface font-medium'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[16px]">{tab.icon}</span>
                          <span className="truncate">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Step 1: Send USDT */}
                <div className="bg-black rounded-2xl p-4 flex flex-col items-center gap-3 border border-[#1a1a1a] shadow-lg">
                  <h2 className="w-full text-[17px] leading-[22px] font-semibold text-on-surface">
                    Step 1: Send USDT to this ID
                  </h2>
                  <div className="bg-inverse-surface p-3 rounded-2xl shadow-sm flex items-center justify-center relative">
                    <svg
                      aria-label="QR Code"
                      className="w-36 h-36 text-surface-lowest"
                      fill="currentColor"
                      viewBox="0 0 100 100"
                    >
                      <rect height="24" rx="3" width="24" x="6" y="6" />
                      <rect fill="#e2e2ea" height="16" rx="1.5" width="16" x="10" y="10" />
                      <rect height="8" rx="1" width="8" x="14" y="14" />
                      <rect height="24" rx="3" width="24" x="70" y="6" />
                      <rect fill="#e2e2ea" height="16" rx="1.5" width="16" x="74" y="10" />
                      <rect height="8" rx="1" width="8" x="78" y="14" />
                      <rect height="24" rx="3" width="24" x="6" y="70" />
                      <rect fill="#e2e2ea" height="16" rx="1.5" width="16" x="10" y="74" />
                      <rect height="8" rx="1" width="8" x="14" y="78" />
                      <rect height="6" rx="1" width="6" x="36" y="8" />
                      <rect height="6" rx="1" width="6" x="46" y="8" />
                      <rect height="6" rx="1" width="6" x="58" y="8" />
                      <rect height="6" rx="1" width="10" x="36" y="18" />
                      <rect height="6" rx="1" width="12" x="52" y="18" />
                      <rect height="10" rx="1" width="6" x="8" y="36" />
                      <rect height="6" rx="1" width="6" x="18" y="36" />
                      <rect height="6" rx="1" width="10" x="8" y="52" />
                      <rect height="10" rx="1" width="8" x="22" y="48" />
                      <rect height="6" rx="1" width="6" x="36" y="36" />
                      <rect height="6" rx="1" width="6" x="58" y="36" />
                      <rect height="6" rx="1" width="8" x="70" y="36" />
                      <rect height="6" rx="1" width="10" x="84" y="36" />
                      <rect height="12" rx="1" width="6" x="70" y="48" />
                      <rect height="6" rx="1" width="12" x="82" y="48" />
                      <rect height="8" rx="1" width="6" x="88" y="58" />
                      <rect height="6" rx="1" width="8" x="36" y="58" />
                      <rect height="6" rx="1" width="12" x="50" y="58" />
                      <rect height="10" rx="1" width="6" x="36" y="70" />
                      <rect height="6" rx="1" width="6" x="48" y="70" />
                      <rect height="6" rx="1" width="10" x="60" y="70" />
                      <rect height="12" rx="1" width="6" x="76" y="70" />
                      <rect height="6" rx="1" width="6" x="88" y="70" />
                      <rect height="6" rx="1" width="12" x="46" y="82" />
                      <rect height="12" rx="1" width="8" x="64" y="82" />
                      <rect height="8" rx="1" width="12" x="82" y="86" />
                    </svg>
                    <div className="absolute w-7 h-7 rounded-full bg-primary flex items-center justify-center shadow-sm">
                      <span className="material-symbols-outlined text-[16px] text-on-primary font-bold">qr_code</span>
                    </div>
                  </div>
                  <div className="w-full flex items-center justify-between gap-3 bg-black px-4 py-3 rounded-xl border border-[#1a1a1a]">
                    <span className="text-[20px] leading-[28px] text-on-surface font-bold tracking-wider font-mono-tabular truncate">
                      {activeDepInfo.officeId}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyOfficeId(activeDepInfo.officeId)}
                      className="px-4 py-2 rounded-lg bg-primary-container hover:bg-primary text-on-primary-container text-[12px] leading-[16px] font-bold flex items-center gap-1.5 shadow-sm transition-all active:scale-95 shrink-0"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {copiedOfficeId ? 'check' : 'content_copy'}
                      </span>
                      <span>{copiedOfficeId ? 'Copied' : 'Copy ID'}</span>
                    </button>
                  </div>
                </div>

                {/* Step 2: Enter Payment Details */}
                <div className="flex flex-col gap-3 bg-black rounded-2xl p-4 border border-[#1a1a1a] shadow-lg">
                  <h2 className="text-[17px] leading-[22px] font-semibold text-on-surface">
                    Step 2: Enter Payment Details
                  </h2>

                  {/* Amount */}
                  <div className="flex flex-col gap-1">
                    <label className="text-[12px] leading-[16px] font-medium text-on-surface-variant">
                      Amount (Min ${formatUsd(minDepositUsd)} USDT)
                    </label>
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
                        className="w-full h-14 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-16 text-[20px] font-bold border border-[#1a1a1a] focus:outline-none focus:border-primary-container transition-all font-mono-tabular"
                      />
                      <span className="absolute right-4 text-[14px] leading-[20px] text-on-surface-variant font-semibold">
                        USDT
                      </span>
                    </div>

                    {/* Quick Select Chips */}
                    <div className="grid grid-cols-4 gap-2 pt-1">
                      {[50, 100, 500, 1000].map((preset) => {
                        const isActive = Number(depAmount) === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDepAmount(String(preset))}
                            className={`py-2.5 rounded-xl text-[14px] leading-[20px] font-semibold transition-all active:scale-95 ${
                              isActive
                                ? 'bg-primary-container text-on-primary-container'
                                : 'bg-[#0a0a0a] text-on-surface hover:bg-primary-container hover:text-on-primary-container'
                            }`}
                          >
                            {'$' + preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Order ID */}
                  <div className="flex flex-col gap-1 pt-1">
                    <label className="text-[12px] leading-[16px] font-medium text-on-surface-variant">
                      Order ID / TxID
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        required
                        value={depTrxId}
                        onChange={(e) => setDepTrxId(e.target.value)}
                        placeholder="Enter Order ID or TxID"
                        className="w-full h-12 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-20 text-[14px] font-mono border border-[#1a1a1a] focus:outline-none focus:border-primary-container transition-all"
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
                        className="absolute right-2 px-3 py-1.5 rounded-lg bg-[#0a0a0a] text-primary hover:bg-primary hover:text-on-primary text-[12px] leading-[16px] transition-all font-semibold"
                      >
                        Paste
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 3: Upload Screenshot */}
                <div className="flex flex-col gap-3 bg-black rounded-2xl p-4 border border-[#1a1a1a] shadow-lg">
                  <h2 className="text-[17px] leading-[22px] font-semibold text-on-surface">
                    Step 3: Upload Screenshot
                  </h2>
                  <label className="border-2 border-dashed border-[#1a1a1a] hover:border-primary/60 bg-black/70 rounded-2xl py-8 px-4 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-all hover:bg-black group">
                    <div className="w-14 h-14 rounded-full bg-[#0a0a0a] group-hover:bg-primary-container/20 flex items-center justify-center text-primary transition-all">
                      <span className="material-symbols-outlined text-[32px]">cloud_upload</span>
                    </div>
                    <span className="text-[14px] leading-[20px] text-on-surface font-medium">
                      {depScreenshot ? 'Screenshot attached · Tap to replace' : 'Tap here to upload payment screenshot'}
                    </span>
                    <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                  </label>

                  {depScreenshot && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1a1a1a] bg-black px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={depScreenshot}
                          alt="Uploaded deposit receipt"
                          className="h-9 w-14 shrink-0 rounded border border-[#1a1a1a] bg-surface object-cover"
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

                {/* Simple Footer & Submit */}
                <div className="flex flex-col items-center gap-2 pt-1">
                  <p className="text-[12px] leading-[16px] text-on-surface-variant text-center">
                    Your balance will be added in 5–15 minutes.
                  </p>
                  <button
                    type="submit"
                    disabled={depBusy}
                    className="w-full py-3.5 rounded-xl bg-primary-container hover:bg-primary text-on-primary-container text-[16px] leading-[22px] font-bold flex items-center justify-center gap-2 shadow-md transition-all active:scale-95 disabled:opacity-50"
                  >
                    <span>{depBusy ? <LoadingBars /> : 'Submit Deposit'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileWalletTab('HOME')}
                    className="py-2 text-on-surface-variant hover:text-primary text-[12px] leading-[16px] font-medium transition-all"
                  >
                    View Deposit History
                  </button>
                </div>
              </form>
            )}

            {mobileWalletTab === 'WITHDRAW' && (
              <form onSubmit={submitWithdraw} className="flex flex-col w-full gap-4 pb-6">
                {/* Platform Selector Tabs */}
                <div className="flex flex-col gap-1">
                  <div className="grid grid-cols-3 gap-1 bg-black p-1 rounded-xl border border-[#1a1a1a]">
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
                          className={`py-2.5 px-1 rounded-lg text-[12px] leading-[16px] flex items-center justify-center gap-1 transition-all ${
                            active
                              ? 'bg-primary-container text-on-primary-container shadow-sm font-semibold'
                              : 'text-on-surface-variant hover:text-on-surface font-medium'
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
                <div className="bg-black rounded-2xl p-4 flex flex-col gap-3 border border-[#1a1a1a] shadow-lg">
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
                        className="w-full h-12 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-20 text-[14px] font-mono border border-[#1a1a1a] focus:outline-none focus:border-primary-container transition-all"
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
                        className="absolute right-2 px-3 py-1.5 rounded-lg bg-[#0a0a0a] text-primary hover:bg-primary hover:text-on-primary text-[12px] leading-[16px] transition-all font-semibold"
                      >
                        Paste
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 2: Enter Withdraw Amount */}
                <div className="flex flex-col gap-3 bg-black rounded-2xl p-4 border border-[#1a1a1a] shadow-lg">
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
                        className="w-full h-14 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-28 text-[20px] font-bold border border-[#1a1a1a] focus:outline-none focus:border-primary-container transition-all tabular-nums font-mono-tabular"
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
                                : 'bg-[#0a0a0a] text-on-surface hover:bg-primary-container hover:text-on-primary-container'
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
                        className="w-full h-12 bg-black text-on-surface placeholder:text-on-surface-variant/40 rounded-xl px-3 pr-20 text-[14px] font-mono border border-[#1a1a1a] focus:outline-none focus:border-primary-container transition-all"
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
                        className="absolute right-2 px-3 py-1.5 rounded-lg bg-[#0a0a0a] text-primary hover:bg-primary hover:text-on-primary text-[12px] leading-[16px] transition-all font-semibold"
                      >
                        Paste
                      </button>
                    </div>
                  </div>
                </div>

                {/* Step 3: Upload Screenshot */}
                <div className="flex flex-col gap-3 bg-black rounded-2xl p-4 border border-[#1a1a1a] shadow-lg">
                  <h2 className="text-[17px] leading-[22px] font-semibold text-on-surface">
                    Step 3: Upload Screenshot
                  </h2>
                  <label className="border-2 border-dashed border-[#1a1a1a] hover:border-primary/60 bg-black/70 rounded-2xl py-8 px-4 flex flex-col items-center justify-center gap-2 text-center cursor-pointer transition-all hover:bg-black group">
                    <div className="w-14 h-14 rounded-full bg-[#0a0a0a] group-hover:bg-primary-container/20 flex items-center justify-center text-primary transition-all">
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
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1a1a1a] bg-black px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={wdrScreenshot}
                          alt="Uploaded Pay ID screenshot"
                          className="h-9 w-14 shrink-0 rounded border border-[#1a1a1a] bg-surface object-cover"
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
                <div className="bg-black rounded-2xl p-4 flex flex-col gap-2 border border-[#1a1a1a] shadow-lg">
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
                  <div className="h-px bg-[#0a0a0a]/60 my-1" />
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
                    className="py-2 text-on-surface-variant hover:text-primary text-[12px] leading-[16px] font-medium transition-all"
                  >
                    View Withdraw History
                  </button>
                </div>
              </form>
            )}

            {mobileWalletTab === 'SEND' && (
              <form onSubmit={submitSend} className="flex w-full flex-col space-y-3 pb-8 -mt-1">
                {/* Asset & available balance card */}
                <div className="relative flex w-full items-center justify-between overflow-hidden rounded-xl bg-black px-3.5 py-3">
                  <div className="pointer-events-none absolute -bottom-4 -right-4 h-24 w-24 rounded-full bg-[#f0b90b]/5 blur-xl" />
                  <div className="flex items-center gap-2.5">
                    <CryptoIcon symbol="USDT" className="h-10 w-10" />
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[15px] leading-[20px] font-semibold text-on-surface">Tether</span>
                        <span className="rounded bg-[#0a0a0a] px-1.5 py-0.5 text-[10px] leading-[12px] font-semibold tracking-wide text-[#f0b90b]">
                          USDT
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] leading-[16px] text-on-surface-variant">
                        Available:{' '}
                        <span className="font-semibold tabular-nums text-on-surface">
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
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#0a0a0a] text-on-surface-variant transition-colors hover:text-[#f0b90b]"
                  >
                    <span className="material-symbols-outlined text-[18px]">history</span>
                  </button>
                </div>

                {/* Transfer method selector */}
                <div className="flex w-full items-center rounded-xl bg-black p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSendMethodTab('internal');
                      setNotice(null);
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12px] leading-[16px] transition-all duration-200 ${
                      sendMethodTab === 'internal'
                        ? 'bg-black font-semibold text-[#f0b90b] shadow-sm'
                        : 'font-medium text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">bolt</span>
                    <span>Pay ID / Email</span>
                  </button>
                </div>

                {/* Recipient */}
                <div className="w-full space-y-3 rounded-xl bg-black p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-secondary" />
                      <span className="text-[15px] leading-[20px] font-semibold text-on-surface">
                        Recipient Details
                      </span>
                    </span>
                  </div>
                  <label
                    htmlFor="mob-send-recipient"
                    className="block text-[12px] leading-[16px] font-medium text-on-surface-variant"
                  >
                    {sendMethodTab === 'internal'
                      ? 'Send to Pay ID, UID, Email, or Phone'
                      : 'Crypto Wallet Address'}
                  </label>
                  <div className="relative flex h-14 items-center rounded-lg border border-transparent bg-[#0a0a0a] px-3 transition-colors focus-within:border-[#f0b90b]/70">
                    <input
                      id="mob-send-recipient"
                      type="text"
                      required
                      value={sendRecipient}
                      onChange={(e) => setSendRecipient(e.target.value)}
                      onFocus={() => setRecipientFocused(true)}
                      onBlur={() => {
                        setRecipientFocused(false);
                        setRecipientSuggestions([]);
                      }}
                      placeholder={
                        sendMethodTab === 'internal'
                          ? 'e.g. 894120482 or alex@email.com'
                          : 'Enter TRC20, ERC20 or BEP20 address'
                      }
                      className="w-full min-w-0 flex-1 border-0 bg-transparent p-0 pr-14 text-[15px] leading-[22px] text-on-surface outline-none placeholder:text-on-surface-variant/50"
                    />
                    <div className="absolute right-2 flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Scan recipient QR"
                        onClick={() => setSendQrScannerOpen(true)}
                        className="flex h-10 w-10 items-center justify-center rounded-md text-on-surface-variant transition-all hover:text-[#f0b90b] active:scale-95"
                      >
                        <span className="material-symbols-outlined text-[22px]">qr_code_scanner</span>
                      </button>
                    </div>
                    {showRecipientSuggestions && (
                      <div
                        role="listbox"
                        aria-label="Matching recipients"
                        className="absolute inset-x-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-lg border border-[#1a1a1a] bg-black shadow-2xl"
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
                            className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-[#171717]"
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
                            className="flex min-w-0 items-center gap-2 rounded-lg bg-[#0a0a0a] px-2.5 py-2 text-left transition-all hover:bg-[#171717] active:scale-95"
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
                  <div className="flex items-start gap-2 rounded-lg bg-black/30 px-3 py-2.5">
                    <span
                      className={`material-symbols-outlined shrink-0 text-[18px] ${
                        sendMethodTab === 'internal' ? 'text-secondary' : 'text-[#f0b90b]'
                      }`}
                    >
                      shield
                    </span>
                    <p className="text-[11px] leading-[16px] text-on-surface-variant">
                      {sendMethodTab === 'internal'
                        ? 'Internal transfers credit receiver accounts in under 1 second without on-chain delay.'
                        : 'On-chain transfers are coming soon'}
                    </p>
                  </div>
                </div>

                {/* Amount */}
                <div className="w-full space-y-3 rounded-xl bg-black p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] leading-[16px] font-medium text-on-surface-variant">
                      Withdrawal Amount
                    </span>
                    <span className="text-[10px] leading-[14px] tabular-nums text-on-surface-variant">
                      Available: {formatUsd(user.main_balance)} USDT
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 py-1">
                    <input
                      type="text"
                      min="0.01"
                      step="0.01"
                      required
                      inputMode="decimal"
                      value={sendAmount}
                      onChange={(e) => setSendAmount(e.target.value)}
                      placeholder="0.00"
                      className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[32px] leading-[40px] font-bold tracking-[-0.02em] tabular-nums text-on-surface outline-none [appearance:textfield] placeholder:text-on-surface-variant/40 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSendAmount(String(maxSendable))}
                        className="rounded-lg bg-[#0a0a0a] px-2.5 py-1.5 text-[12px] leading-[16px] font-bold text-[#f0b90b] transition-colors hover:bg-[#171717] active:scale-95"
                      >
                        MAX
                      </button>
                    </div>
                  </div>
                  <div className="-mx-4 -mb-4 flex items-center justify-between rounded-b-xl bg-black/50 p-3">
                    <div className="flex items-center gap-1 text-[12px] leading-[16px] text-on-surface-variant">
                      <span>≈</span>
                      <span className="font-semibold tabular-nums text-on-surface">
                        ${formatUsd(parsedSendAmount)}
                      </span>
                      <span>USD</span>
                    </div>
                    <div
                      className={`flex items-center gap-1 text-[10px] leading-[14px] ${
                        sendMethodTab === 'internal' ? 'text-secondary' : 'text-on-surface-variant'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[14px]">savings</span>
                      <span>
                        {sendMethodTab === 'internal'
                          ? sendFeeUsd <= 0
                            ? 'Zero Fee'
                            : `Fee $${formatUsd(sendFeeUsd)}`
                          : 'Network Fee 1.00 USDT'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Optional note */}
                <div className="flex w-full items-center gap-2 rounded-xl bg-black px-3 py-2.5">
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
                <div className="w-full space-y-2 rounded-xl bg-black p-4">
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
                          '0.00 USDT (Free)'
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
                          sendMethodTab === 'internal' ? 'bg-secondary' : 'bg-[#f0b90b]'
                        }`}
                      />
                      {sendMethodTab === 'internal' ? 'Instant' : 'Coming soon'}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between border-t border-[#1a1a1a] pt-2 text-[14px] leading-[20px] font-semibold">
                    <span className="text-on-surface-variant">Recipient Receives</span>
                    <div className="text-right">
                      <span className="font-bold tabular-nums text-[#f0b90b]">
                        {formatUsd(recipientReceivesAmount)}
                      </span>{' '}
                      <span className="text-[10px] text-[#f0b90b]">USDT</span>
                    </div>
                  </div>
                </div>

                {/* Submit */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={sendBusy || sendMethodTab === 'onchain'}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#f0b90b] text-[14px] leading-[20px] font-bold text-[#251a00] shadow-lg transition-transform active:scale-[0.98] disabled:opacity-50"
                  >
                    <span
                      className="material-symbols-outlined text-[20px]"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      send
                    </span>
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
                    className="material-symbols-outlined text-[16px] text-[#f0b90b]"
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
        const totalWalletEquity =
          user.main_balance +
          spotTradingBalance +
          presalePrincipal +
          activeStakePrincipal +
          Number(user.profit_balance || 0) +
          user.locked_balance +
          user.claimable_balance;
        const fundingVal = user.main_balance + user.locked_balance + user.claimable_balance;
        const earnVal = activeStakePrincipal + Number(user.profit_balance || 0);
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
          switchMode(mode);
          document.getElementById('desktop-funding-terminal')?.scrollIntoView({ behavior: 'smooth' });
        };

        return (
          <div className="hidden lg:flex flex-col gap-5">
            {/* Page Header */}
            <section className="bg-[#0a0a0a] border border-[#262626] rounded-xl p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-6">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-[32px] leading-[40px] font-bold tracking-[-0.02em] text-[#E2E2EA]">
                    Wallet &amp; Asset Vault
                  </h1>
                  <span
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0d0d0d] border border-[#262626] text-[11px] leading-[14px] font-medium ${
                      user.kyc_status === 'VERIFIED' ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        user.kyc_status === 'VERIFIED' ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'
                      }`}
                    />
                    {user.kyc_status === 'VERIFIED' ? 'KYC Verified' : 'Standard Account'}
                  </span>
                </div>
                <p className="text-sm text-[#D3C5AC] text-pretty">
                  Unified custody across Main Wallet, Spot Trading, Token Launch, and Fixed Plan Vaults.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => jumpToTerminal('DEPOSIT')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#F0B90B] text-[#000000] text-sm font-bold hover:bg-[#FFD87F] transition-colors"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>Deposit</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToTerminal('WITHDRAW')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#171717] border border-[#262626] text-[#E2E2EA] text-sm font-semibold hover:bg-[#262626] transition-colors"
                >
                  <ArrowUpRight className="w-4 h-4 text-[#ff3b3b]" />
                  <span>Withdraw</span>
                </button>
                <button
                  type="button"
                  onClick={() => jumpToTerminal('SEND')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#171717] border border-[#262626] text-[#E2E2EA] text-sm font-semibold hover:bg-[#262626] transition-colors"
                >
                  <Send className="w-4 h-4 text-[#3FE397]" />
                  <span>Send UID</span>
                </button>
              </div>
            </section>

            {/* Top Summary Grid: Balance + Wallet Allocation + Limits & Security */}
            <section className="grid grid-cols-12 gap-4 items-stretch">
              {/* Available Balance Card */}
              <div className="col-span-4 bg-[#0a0a0a] border border-[#262626] rounded-xl p-5 flex flex-col justify-between gap-4 h-full">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[#D3C5AC]">Available Balance (USDT)</span>
                      <button
                        type="button"
                        onClick={() => setHideBalance((v) => !v)}
                        aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                        className="text-[#9B8F79] hover:text-[#E2E2EA] transition-colors"
                      >
                        {hideBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <div className="flex items-baseline gap-2 font-mono-tabular">
                      <span className="text-[32px] leading-[40px] font-bold tracking-[-0.02em] text-[#E2E2EA]">
                        {hideBalance ? '••••••••' : `$${formatUsd(user.main_balance)}`}
                      </span>
                      <span className="text-xs font-semibold text-[#9B8F79]">USDT</span>
                    </div>
                    <div className="text-xs text-[#9B8F79] font-mono-tabular">
                      {hideBalance
                        ? '••••••••'
                        : displayCurrency === 'USD'
                          ? `≈ $${formatUsd(user.main_balance)} USD`
                          : `≈ ${formatFiatAmount(user.main_balance * fiatRatePerUsdt, displayCurrency)} ${displayCurrency}`}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] leading-[14px] font-medium font-mono-tabular shrink-0 ${
                      todayNet >= 0
                        ? 'bg-[#3FE397]/15 text-[#3FE397]'
                        : 'bg-[#ff3b3b]/15 text-[#ff3b3b]'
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

                <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#0d0d0d] border border-[#262626] font-mono-tabular text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#9B8F79]">24h In:</span>
                    <span className="font-semibold text-[#3FE397]">
                      {hideBalance ? '••••' : `+$${formatUsd(in24h)}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#9B8F79]">24h Out:</span>
                    <span className="font-semibold text-[#ff3b3b]">
                      {hideBalance ? '••••' : `-$${formatUsd(out24h)}`}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#262626] font-mono-tabular">
                  <div>
                    <div className="text-[11px] text-[#9B8F79]">Total Equity</div>
                    <div className="text-sm font-semibold text-[#E2E2EA] mt-0.5">
                      {hideBalance ? '••••••' : `$${formatUsd(totalWalletEquity)}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#9B8F79]">Locked / Escrow</div>
                    <div className="text-sm font-semibold text-[#F0B90B] mt-0.5">
                      {hideBalance ? '••••••' : `$${formatUsd(user.locked_balance)}`}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#9B8F79]">Claimable</div>
                    <div className="text-sm font-semibold text-[#3FE397] mt-0.5">
                      {hideBalance ? '••••••' : `+$${formatUsd(user.claimable_balance)}`}
                    </div>
                  </div>
                </div>
              </div>

              {/* Wallet Allocation Breakdown */}
              <div className="col-span-4 bg-[#0a0a0a] border border-[#262626] rounded-xl p-5 flex flex-col justify-between gap-4 h-full">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#E2E2EA]">Wallet Allocation</h2>
                  <span className="text-[11px] text-[#9B8F79]">4 Accounts</span>
                </div>

                <div className="w-full h-2.5 rounded-full bg-[#0d0d0d] overflow-hidden flex gap-0.5">
                  <div className="h-full bg-[#F0B90B]" style={{ width: `${pctFunding}%` }} />
                  <div className="h-full bg-[#3FE397]" style={{ width: `${pctSpot}%` }} />
                  <div className="h-full bg-[#FFD87F]" style={{ width: `${pctEarn}%` }} />
                  <div className="h-full bg-[#9B8F79]" style={{ width: `${pctIpo}%` }} />
                </div>

                <div className="grid grid-cols-2 gap-3 font-mono-tabular">
                  <div className="p-3 rounded-lg bg-[#0d0d0d] border border-[#262626]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9B8F79]">Main &amp; Funding</span>
                      <span className="text-[#F0B90B]">{pctFunding.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#E2E2EA] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(fundingVal)}`}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0d0d0d] border border-[#262626]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9B8F79]">Spot Trading</span>
                      <span className="text-[#3FE397]">{pctSpot.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#E2E2EA] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(spotTradingBalance)}`}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0d0d0d] border border-[#262626]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9B8F79]">Earn &amp; Fixed Plan</span>
                      <span className="text-[#FFD87F]">{pctEarn.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#E2E2EA] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(earnVal)}`}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-[#0d0d0d] border border-[#262626]">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9B8F79]">Token Launch</span>
                      <span className="text-[#9B8F79]">{pctIpo.toFixed(1)}%</span>
                    </div>
                    <div className="text-sm font-semibold text-[#E2E2EA] mt-1">
                      {hideBalance ? '••••' : `$${formatUsd(presalePrincipal)}`}
                    </div>
                  </div>
                </div>
              </div>

              {/* Limits & Security Card */}
              <div className="col-span-4 bg-[#0a0a0a] border border-[#262626] rounded-xl p-5 flex flex-col justify-between gap-4 h-full">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-semibold text-[#E2E2EA]">Limits &amp; Security</h2>
                  <ShieldCheck className="w-5 h-5 text-[#3FE397]" />
                </div>

                <div className="space-y-2.5 font-mono-tabular">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#9B8F79]">Daily Used / Limit</span>
                    <span className="text-[#E2E2EA]">
                      ${formatUsd(dailyUsedUsd, 0)} / ${formatUsd(dailyLimitUsd, 0)}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[#0d0d0d] overflow-hidden">
                    <div
                      className="h-full bg-[#3FE397] rounded-full"
                      style={{ width: `${Math.max(dailyUsedPct, dailyUsedUsd > 0 ? 2 : 0)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-[#9B8F79]">
                    Withdraw Fee ${formatUsd(withdrawFeeUsd)} · Internal Send Fee ${formatUsd(sendFeeUsd)}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#262626] space-y-2 text-xs font-mono-tabular">
                  <div className="flex items-center justify-between">
                    <span className="text-[#9B8F79]">2FA Authenticator</span>
                    <span
                      className={`inline-flex items-center gap-1 font-medium ${
                        user.two_fa_enabled ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          user.two_fa_enabled ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'
                        }`}
                      />
                      {user.two_fa_enabled ? 'Active' : 'Not Enabled'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#9B8F79]">KYC Verification</span>
                    <span
                      className={`font-medium ${
                        user.kyc_status === 'VERIFIED' ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                      }`}
                    >
                      {user.kyc_status === 'VERIFIED' ? 'Verified' : 'Pending'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#9B8F79]">Account UID</span>
                    <span className="font-medium text-[#E2E2EA]">{user.uid || user.id}</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Asset Holdings Table */}
            <section className="bg-[#0a0a0a] border border-[#262626] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#262626] flex items-center justify-between gap-4">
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
                            ? 'bg-[#171717] border border-[#F0B90B]/40 text-[#F0B90B]'
                            : 'text-[#9B8F79] hover:text-[#E2E2EA]'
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
                  className="px-3.5 py-1.5 rounded-lg bg-[#0d0d0d] border border-[#262626] text-[#E2E2EA] placeholder:text-[#9B8F79] text-xs focus:outline-none focus:border-[#F0B90B] w-60"
                />
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#262626] bg-[#0d0d0d] text-xs font-medium text-[#9B8F79]">
                      <th className="px-5 py-3">Coin / Account</th>
                      <th className="px-5 py-3 text-right">Total Balance</th>
                      <th className="px-5 py-3 text-right">Available</th>
                      <th className="px-5 py-3 text-right">Locked / Fixed Plan</th>
                      <th className="px-5 py-3 text-right">USD Valuation</th>
                      <th className="px-5 py-3 text-right">24h Change</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626] text-xs">
                    {filteredDeskRows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-8 text-center text-[#9B8F79]">
                          No matching assets found.
                        </td>
                      </tr>
                    ) : (
                      filteredDeskRows.map((row) => (
                        <tr key={row.key} className="hover:bg-[#0d0d0d] transition-colors">
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-3">
                              <CryptoIcon symbol={row.symbol} className="w-8 h-8 shrink-0" />
                              <div>
                                <div className="font-semibold text-[#E2E2EA] text-sm">{row.symbol}</div>
                                <div className="text-[11px] text-[#9B8F79]">{row.network}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#E2E2EA]">
                            {hideBalance ? '••••' : row.total}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#E2E2EA]">
                            {hideBalance ? '••••' : row.available}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular text-[#9B8F79]">
                            {hideBalance ? '••••' : row.locked}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular font-semibold text-[#E2E2EA]">
                            {hideBalance ? '••••' : `$${formatUsd(row.usdValue)}`}
                          </td>
                          <td
                            className={`px-5 py-3.5 text-right font-mono-tabular font-medium ${
                              row.changePct === null
                                ? 'text-[#9B8F79]'
                                : row.changePct > 0
                                  ? 'text-[#3FE397]'
                                  : row.changePct < 0
                                    ? 'text-[#ff3b3b]'
                                    : 'text-[#9B8F79]'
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
                                className="px-2.5 py-1 rounded bg-[#171717] hover:bg-[#262626] text-[#F0B90B] text-[11px] font-semibold transition-colors"
                              >
                                Deposit
                              </button>
                              <button
                                type="button"
                                onClick={() => jumpToTerminal('WITHDRAW')}
                                className="px-2.5 py-1 rounded bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] text-[11px] font-semibold transition-colors"
                              >
                                Withdraw
                              </button>
                              <button
                                type="button"
                                onClick={() => jumpToTerminal('SEND')}
                                className="px-2.5 py-1 rounded bg-[#171717] hover:bg-[#262626] text-[#9B8F79] hover:text-[#E2E2EA] text-[11px] font-semibold transition-colors"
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
              ? 'border-[#3FE397]/30 bg-[#3FE397]/12 text-[#3FE397]'
              : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/12 text-[#ff3b3b]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold text-[#E2E2EA] hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Two-column wallet terminal and settlement overview */}
      <div id="desktop-funding-terminal" className="hidden lg:grid lg:grid-cols-12 gap-4 items-start">
        {/* Funding terminal */}
        <section className="lg:col-span-7 border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d] gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                  activeTab === 'DEPOSIT'
                    ? 'bg-[#3FE397]/15 border-[#3FE397]/40 text-[#3FE397]'
                    : activeTab === 'WITHDRAW'
                      ? 'bg-[#ff3b3b]/15 border-[#ff3b3b]/40 text-[#ff3b3b]'
                      : 'bg-[#F0B90B]/15 border-[#F0B90B]/40 text-[#F0B90B]'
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
                <div className="text-sm font-bold text-[#E2E2EA]">
                  {activeTab === 'DEPOSIT'
                    ? 'Deposit USDT'
                    : activeTab === 'WITHDRAW'
                      ? 'Withdraw USDT'
                      : 'Internal Send USDT'}
                </div>
                <div className="text-[11px] text-[#9B8F79] truncate">
                  {activeTab === 'DEPOSIT'
                    ? 'Instant custody credit · Zero platform deposit fee'
                    : activeTab === 'WITHDRAW'
                      ? `Flat $${formatUsd(withdrawFeeUsd)} network fee · 2FA secured`
                      : 'Zero-fee instant transfer to a Nepefy UID'}
                </div>
              </div>
            </div>

            <div
              className="inline-flex items-center gap-1 p-1 bg-[#000000] border border-[#262626] rounded-md"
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
                    ? 'bg-[#171717] text-[#E2E2EA] border border-[#262626]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] border border-transparent'
                }`}
              >
                <ArrowDownLeft
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'DEPOSIT' ? 'text-[#3FE397]' : 'text-[#9B8F79]'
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
                    ? 'bg-[#171717] text-[#E2E2EA] border border-[#262626]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] border border-transparent'
                }`}
              >
                <ArrowUpRight
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'WITHDRAW' ? 'text-[#ff3b3b]' : 'text-[#9B8F79]'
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
                    ? 'bg-[#171717] text-[#E2E2EA] border border-[#262626]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] border border-transparent'
                }`}
              >
                <Send
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'SEND' ? 'text-[#F0B90B]' : 'text-[#9B8F79]'
                  }`}
                />
                <span>Send</span>
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-[#D3C5AC] shrink-0">
              <CryptoIcon symbol="USDT" size="sm" />
              <span>USDT</span>
            </div>
          </div>

          {activeTab === 'DEPOSIT' ? (
            <form onSubmit={submitDeposit} className="flex flex-col">
              <div className="p-5 space-y-4">
                {/* 3-Step Flow Indicator */}
                <div className="grid grid-cols-3 gap-2">
                  {['Select Channel', 'Pay ID & QR', 'Amount & Proof'].map((label, index) => {
                    const active = index === 0;
                    return (
                      <div
                        key={`dep-step-${label}`}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0d0d0d] border ${
                          active ? 'border-[#F0B90B]/40' : 'border-[#262626]'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                            active ? 'bg-[#F0B90B] text-[#000000]' : 'bg-[#262626] text-[#F0B90B]'
                          }`}
                        >
                          {index + 1}
                        </span>
                        <span
                          className={`text-[11px] truncate ${active ? 'text-[#E2E2EA]' : 'text-[#9B8F79]'}`}
                        >
                          {label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* 1. Transfer Channel */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E2E2EA]">1. Transfer Channel</span>
                    <span className="text-[11px] text-[#3FE397]">Recommended: Binance Pay</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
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
                          className={`text-left p-3 rounded-xl bg-[#0d0d0d] transition-colors ${
                            active
                              ? 'border-2 border-[#F0B90B]'
                              : 'border border-[#262626] hover:border-[#F0B90B]/60'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <GatewayLogo gateway={gw} size="sm" showText={false} />
                            <span className="px-2 py-0.5 rounded bg-[#3FE397]/15 text-[#3FE397] text-[11px] font-medium">
                              Zero Fee
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-[#E2E2EA]">
                            {gw === 'Binance' ? 'Binance Pay' : 'Bybit Internal'}
                          </div>
                          <div className="text-[11px] text-[#9B8F79]">
                            {gw === 'Binance' ? 'Instant UID credit' : 'Internal UID transfer'}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Pay ID + QR */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E2E2EA]">
                      2. {activeDepInfo.officeLabel}
                    </span>
                    <span className="text-[11px] text-[#9B8F79]">{activeDepInfo.eta}</span>
                  </div>
                  <div className="bg-[#0d0d0d] border border-[#262626] rounded-xl p-4 flex flex-col sm:flex-row items-center gap-4">
                    <div className="bg-white p-2 rounded-lg shrink-0 shadow-sm">
                      <svg
                        aria-label="Deposit QR Code"
                        className="w-[72px] h-[72px] text-[#0c0e14]"
                        fill="currentColor"
                        viewBox="0 0 100 100"
                      >
                        <rect height="24" rx="3" width="24" x="6" y="6" />
                        <rect fill="#ffffff" height="16" rx="1.5" width="16" x="10" y="10" />
                        <rect height="8" rx="1" width="8" x="14" y="14" />
                        <rect height="24" rx="3" width="24" x="70" y="6" />
                        <rect fill="#ffffff" height="16" rx="1.5" width="16" x="74" y="10" />
                        <rect height="8" rx="1" width="8" x="78" y="14" />
                        <rect height="24" rx="3" width="24" x="6" y="70" />
                        <rect fill="#ffffff" height="16" rx="1.5" width="16" x="10" y="74" />
                        <rect height="8" rx="1" width="8" x="14" y="78" />
                        <rect height="6" rx="1" width="6" x="36" y="8" />
                        <rect height="6" rx="1" width="6" x="46" y="8" />
                        <rect height="6" rx="1" width="6" x="58" y="8" />
                        <rect height="6" rx="1" width="10" x="36" y="18" />
                        <rect height="6" rx="1" width="12" x="52" y="18" />
                        <rect height="10" rx="1" width="6" x="8" y="36" />
                        <rect height="6" rx="1" width="6" x="18" y="36" />
                        <rect height="6" rx="1" width="10" x="8" y="52" />
                        <rect height="10" rx="1" width="8" x="22" y="48" />
                        <rect height="6" rx="1" width="6" x="36" y="36" />
                        <rect height="6" rx="1" width="6" x="58" y="36" />
                        <rect height="6" rx="1" width="8" x="70" y="36" />
                        <rect height="6" rx="1" width="10" x="84" y="36" />
                        <rect height="12" rx="1" width="6" x="70" y="48" />
                        <rect height="6" rx="1" width="12" x="82" y="48" />
                        <rect height="8" rx="1" width="6" x="88" y="58" />
                        <rect height="6" rx="1" width="8" x="36" y="58" />
                        <rect height="6" rx="1" width="12" x="50" y="58" />
                        <rect height="10" rx="1" width="6" x="36" y="70" />
                        <rect height="6" rx="1" width="6" x="48" y="70" />
                        <rect height="6" rx="1" width="10" x="60" y="70" />
                        <rect height="12" rx="1" width="6" x="76" y="70" />
                        <rect height="6" rx="1" width="6" x="88" y="70" />
                        <rect height="6" rx="1" width="12" x="46" y="82" />
                        <rect height="12" rx="1" width="8" x="64" y="82" />
                        <rect height="8" rx="1" width="12" x="82" y="86" />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0 w-full space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#9B8F79]">
                          Custody Merchant: <strong className="text-[#E2E2EA]">Nepefy Vault</strong>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#3FE397]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#3FE397]" />
                          Online
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-3 bg-[#171717] border border-[#262626] rounded-lg px-3.5 py-2">
                        <span className="font-mono-tabular text-sm font-bold text-[#E2E2EA] tracking-wide truncate">
                          {activeDepInfo.officeId}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyOfficeId(activeDepInfo.officeId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-[11px] font-bold transition-colors whitespace-nowrap shrink-0"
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
                  </div>
                </div>

                {/* 3. Amount & Proof */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#E2E2EA]">
                      3. Amount &amp; Proof
                    </label>
                    <div className="flex items-center gap-1.5">
                      {DEPOSIT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDepAmount(String(preset))}
                          className={`px-2.5 py-1 text-[11px] font-mono-tabular font-semibold rounded-md border transition-colors ${
                            Number(depAmount) === preset
                              ? 'border-[#F0B90B] bg-[#F0B90B] text-[#000000]'
                              : 'border-[#262626] bg-[#171717] text-[#D3C5AC] hover:text-[#E2E2EA]'
                          }`}
                        >
                          ${preset}
                        </button>
                      ))}
                    </div>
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
                      className="w-full h-12 pl-4 pr-24 text-base font-bold font-mono-tabular text-[#E2E2EA] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                    <span className="absolute right-3 inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#9B8F79] pointer-events-none">
                      <CryptoIcon symbol="USDT" size="sm" />
                      USDT
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9B8F79] font-mono-tabular">
                    <span>Min: ${formatUsd(minDepositUsd)} USDT</span>
                    {parsedDepAmount > 0 && (
                      <span className="text-[#F0B90B] font-semibold">
                        {displayCurrency === 'USD'
                          ? `≈ $${formatUsd(parsedDepAmount)} USD`
                          : `≈ ${formatFiatAmount(parsedDepAmount * fiatRatePerUsdt, displayCurrency)} ${displayCurrency}`}
                      </span>
                    )}
                    <span>Max: ${formatUsd(maxDepositUsd)} USDT</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-[#9B8F79]">
                        {activeDepInfo.trxLabel}
                      </label>
                      <div className="relative flex items-center">
                        <span className="material-symbols-outlined text-[16px] text-[#9B8F79] absolute left-3 pointer-events-none">
                          tag
                        </span>
                        <input
                          type="text"
                          required
                          value={depTrxId}
                          onChange={(e) => setDepTrxId(e.target.value)}
                          placeholder={activeDepInfo.trxPlaceholder}
                          className="w-full h-10 pl-9 pr-3 text-sm font-mono-tabular text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[11px] text-[#9B8F79]">Receipt Proof (PNG / JPG)</label>
                      <label className="h-10 px-3 flex items-center justify-between border border-dashed border-[#4A4D55] bg-[#171717] rounded-lg cursor-pointer hover:border-[#F0B90B] transition-colors">
                        <span className="inline-flex items-center gap-2 text-xs text-[#9B8F79] truncate">
                          <span className="material-symbols-outlined text-[16px] text-[#F0B90B]">
                            cloud_upload
                          </span>
                          {depScreenshot ? 'Attached' : 'Upload Screenshot'}
                        </span>
                        <span className="text-[10px] text-[#9B8F79] shrink-0 ml-1.5">Max 5MB</span>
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
                  <div className="flex items-center justify-between gap-2 border border-[#262626] rounded-lg px-3 py-2 bg-[#171717]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={depScreenshot}
                        alt="Uploaded deposit receipt"
                        className="h-8 w-12 object-cover rounded border border-[#262626] bg-[#000000] shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => setPreviewImage(depScreenshot)}
                        className="text-xs font-medium text-[#F0B90B] hover:underline truncate"
                      >
                        Preview Receipt
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDepScreenshot('')}
                      className="text-xs font-medium text-[#9B8F79] hover:text-[#ff3b3b]"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="p-5 bg-[#0d0d0d] border-t border-[#262626] space-y-3">
                <button
                  type="submit"
                  disabled={depBusy}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-sm font-bold rounded-lg transition-colors"
                >
                  <span>
                    {depBusy
                      ? <LoadingBars />
                      : `Submit $${formatUsd(parsedDepAmount)} USDT Deposit`}
                  </span>
                  {!depBusy && <ArrowUpRight className="w-4 h-4" />}
                </button>
                <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-[11px] text-[#9B8F79]">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#3FE397]" />
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-[14px] text-[#F0B90B]">lock</span>
                    Escrow Custody
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#3FE397]" />
                    24/7 Verification
                  </span>
                </div>
              </div>
            </form>
          ) : activeTab === 'WITHDRAW' ? (
            <form onSubmit={submitWithdraw} className="divide-y divide-[#262626]">
              {/* 1. Payout Channel */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#E2E2EA]">1. Payout Channel</span>
                  <span className="text-xs text-[#9B8F79] font-mono-tabular">Flat ${formatUsd(withdrawFeeUsd)} fee</span>
                </div>
                <SelectDropdown
                  value={wdrGateway}
                  onChange={(gw) => setWdrGateway(gw)}
                  options={(['Binance', 'Bybit'] as const).map((gw) => ({
                    value: gw,
                    label: gw,
                    icon: <GatewayLogo gateway={gw} size="sm" showText={false} />,
                  }))}
                  buttonClassName="w-full h-10 px-3 text-sm font-semibold bg-[#171717] border border-[#262626] rounded-lg hover:border-[#4A4D55] focus:outline-none focus:border-[#F0B90B] text-[#E2E2EA]"
                  menuClassName="w-full"
                />
              </div>

              {/* 2. Amount */}
              <div className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-[#E2E2EA]">
                    2. Withdrawal Amount
                  </label>
                  <div className="flex items-center gap-1.5">
                    {WITHDRAW_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWdrAmount(String(preset))}
                        className={`px-2 py-1 text-xs font-mono-tabular font-semibold rounded-md border transition-colors ${
                          Number(wdrAmount) === preset
                            ? 'border-[#F0B90B] bg-[#F0B90B]/15 text-[#F0B90B]'
                            : 'border-[#262626] bg-[#171717] text-[#D3C5AC] hover:text-[#E2E2EA]'
                        }`}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setWdrAmount(String(maxWithdrawable))}
                      className="px-2 py-1 text-xs font-semibold text-[#F0B90B] bg-[#F0B90B]/12 hover:bg-[#F0B90B]/20 rounded-md transition-colors"
                    >
                      Max
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <span className="absolute left-3 text-sm font-bold font-mono-tabular text-[#9B8F79] pointer-events-none">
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
                    className="w-full h-11 pl-7 pr-14 text-base font-bold font-mono-tabular text-[#E2E2EA] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                  <span className="absolute right-3 text-xs font-semibold text-[#9B8F79] pointer-events-none">
                    USDT
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B8F79]">
                  <span className="font-mono-tabular">Min: ${formatUsd(minWithdrawUsd)} USDT</span>
                  {displayCurrency !== 'USD' && parsedWdrAmount > 0 && (
                    <span className="font-mono-tabular text-[#D3C5AC] font-medium">
                      ≈ {formatFiatAmount(parsedWdrAmount * fiatRatePerUsdt, displayCurrency)} {displayCurrency}
                    </span>
                  )}
                  <span className="font-mono-tabular">Max: ${formatUsd(maxWithdrawable)}</span>
                </div>
              </div>

              {/* 3. Destination & Note */}
              <div className="p-5 space-y-3.5">
                <div>
                  <label className="block text-sm font-semibold text-[#E2E2EA] mb-1.5">
                    3. {GATEWAY_INFO[wdrGateway].destinationLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={wdrDest}
                    onChange={(e) => setWdrDest(e.target.value)}
                    placeholder={GATEWAY_INFO[wdrGateway].withdrawPlaceholder}
                    className="w-full h-10 px-3 text-sm font-mono-tabular text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                    Settlement Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={wdrNote}
                    onChange={(e) => setWdrNote(e.target.value)}
                    placeholder="Optional network or verification note"
                    className="w-full h-10 px-3 text-sm text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
              </div>

              {/* Action Footer */}
              <div className="p-5 bg-[#0d0d0d] space-y-2">
                <button
                  type="submit"
                  disabled={wdrBusy}
                  className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-sm font-bold rounded-lg transition-colors"
                >
                  {wdrBusy
                    ? <LoadingBars />
                    : `Submit $${formatUsd(parsedWdrAmount)} USDT Withdrawal`}
                </button>
                <div className="flex items-center justify-center gap-1.5 text-xs text-[#9B8F79]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#9B8F79]" />
                  <span>
                    Authorized via{' '}
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                </div>
              </div>
            </form>
          ) : (
            <form onSubmit={submitSend} className="divide-y divide-[#262626]">
              {/* 1. Recipient */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#E2E2EA]">1. Recipient Email or ID</span>
                  <span className="text-xs text-[#3FE397]">Instant internal</span>
                </div>
                <input
                  type="text"
                  required
                  value={sendRecipient}
                  onChange={(e) => setSendRecipient(e.target.value)}
                  placeholder="Enter recipient email or User ID"
                  className="w-full h-10 px-3 text-sm font-mono-tabular text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
              </div>

              {/* 2. Amount */}
              <div className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-[#E2E2EA]">
                    2. Send Amount
                  </label>
                  <div className="flex items-center gap-1.5">
                    {SEND_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSendAmount(String(preset))}
                        className={`px-2 py-1 text-xs font-mono-tabular font-semibold rounded-md border transition-colors ${
                          Number(sendAmount) === preset
                            ? 'border-[#F0B90B] bg-[#F0B90B]/15 text-[#F0B90B]'
                            : 'border-[#262626] bg-[#171717] text-[#D3C5AC] hover:text-[#E2E2EA]'
                        }`}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSendAmount(String(maxSendable))}
                      className="px-2 py-1 text-xs font-semibold text-[#F0B90B] bg-[#F0B90B]/12 hover:bg-[#F0B90B]/20 rounded-md transition-colors"
                    >
                      Max
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <span className="absolute left-3 text-sm font-bold font-mono-tabular text-[#9B8F79] pointer-events-none">
                    $
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={sendAmount}
                    onChange={(e) => setSendAmount(e.target.value)}
                    className="w-full h-11 pl-7 pr-14 text-base font-bold font-mono-tabular text-[#E2E2EA] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                  <span className="absolute right-3 text-xs font-semibold text-[#9B8F79] pointer-events-none">
                    USDT
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B8F79]">
                  <span className="font-mono-tabular">Flat fee: ${formatUsd(sendFeeUsd)} USDT</span>
                  {displayCurrency !== 'USD' && parsedSendAmount > 0 && (
                    <span className="font-mono-tabular text-[#D3C5AC] font-medium">
                      ≈ {formatFiatAmount(parsedSendAmount * fiatRatePerUsdt, displayCurrency)} {displayCurrency}
                    </span>
                  )}
                  <span className="font-mono-tabular">Max: ${formatUsd(maxSendable)}</span>
                </div>
              </div>

              {/* 3. Note */}
              <div className="p-5 space-y-2">
                <label className="block text-sm font-semibold text-[#E2E2EA]">
                  3. Reference Note (Optional)
                </label>
                <input
                  type="text"
                  value={sendNote}
                  onChange={(e) => setSendNote(e.target.value)}
                  placeholder="Invoice or desk settlement"
                  className="w-full h-10 px-3 text-sm text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
              </div>

              {/* Action Footer */}
              <div className="p-5 bg-[#0d0d0d] space-y-2">
                <button
                  type="submit"
                  disabled={sendBusy}
                  className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-sm font-bold rounded-lg transition-colors"
                >
                  {sendBusy ? 'Sending USDT...' : `Send $${formatUsd(recipientReceivesAmount)} USDT`}
                </button>
                <div className="flex items-center justify-center gap-1.5 text-xs text-[#9B8F79]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#9B8F79]" />
                  <span>
                    Authorized via{' '}
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                </div>
              </div>
            </form>
          )}
        </section>

        {/* Right 5-Col: Live Settlement Summary + Unified Deposit & Withdrawal Queue */}
        <aside className="lg:col-span-5 space-y-4">
          <div className="border border-[#262626] rounded-lg bg-[#0a0a0a] p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-[#262626] pb-3">
              <h2 className="text-sm font-bold text-[#E2E2EA]">Settlement Summary</h2>
              <span className="text-xs font-medium text-[#9B8F79]">
                {activeTab === 'DEPOSIT'
                  ? `${depGateway} Rail`
                  : activeTab === 'WITHDRAW'
                  ? `${wdrGateway} Rail`
                  : 'Internal Instant Transfer'}
              </span>
            </div>

            {activeTab === 'DEPOSIT' ? (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Deposit Amount</span>
                  <span className="font-mono-tabular font-medium text-[#E2E2EA]">
                    ${formatUsd(parsedDepAmount)} USDT
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Treasury Fee</span>
                  <span className="font-mono-tabular font-semibold text-[#3FE397]">
                    $0.00 USDT
                  </span>
                </div>
                <div className="pt-3 border-t border-[#262626] flex items-center justify-between">
                  <span className="font-semibold text-[#E2E2EA]">Net Credit to Main Balance</span>
                  <span className="text-base font-bold font-mono-tabular text-[#3FE397]">
                    +${formatUsd(parsedDepAmount)} USDT
                  </span>
                </div>
              </div>
            ) : activeTab === 'WITHDRAW' ? (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Net Payout Sent</span>
                  <span className="font-mono-tabular font-medium text-[#E2E2EA]">
                    ${formatUsd(parsedWdrAmount)} USDT
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Network Fee · Projected Balance</span>
                  <span className="font-mono-tabular font-medium text-[#D3C5AC]">
                    ${formatUsd(withdrawFeeUsd)} · ${formatUsd(projectedBalanceAfterWithdraw)}
                  </span>
                </div>
                <div className="pt-3 border-t border-[#262626] flex items-center justify-between">
                  <span className="font-semibold text-[#E2E2EA]">Total Deducted</span>
                  <span className="text-base font-bold font-mono-tabular text-[#ff3b3b]">
                    -${formatUsd(totalWithdrawDebit)} USDT
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Recipient Receives</span>
                  <span className="font-mono-tabular font-medium text-[#E2E2EA]">
                    ${formatUsd(recipientReceivesAmount)} USDT
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Send Fee · Projected Balance</span>
                  <span className="font-mono-tabular font-medium text-[#D3C5AC]">
                    ${formatUsd(sendFeeUsd)} · ${formatUsd(projectedBalanceAfterSend)}
                  </span>
                </div>
                <div className="pt-3 border-t border-[#262626] flex items-center justify-between">
                  <span className="font-semibold text-[#E2E2EA]">Total Deducted</span>
                  <span className="text-base font-bold font-mono-tabular text-[#ff3b3b]">
                    -${formatUsd(totalSendDebit)} USDT
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Unified Deposit & Withdrawal Queue */}
          <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#262626]">
              <h2 className="text-sm font-bold text-[#E2E2EA]">
                Deposit &amp; Withdrawal Queue
              </h2>
              <span className="text-[11px] text-[#F0B90B] font-mono-tabular">
                {unifiedQueue.length} request{unifiedQueue.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="divide-y divide-[#262626] max-h-[308px] overflow-y-auto">
              {unifiedQueue.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                  No deposit or withdrawal requests submitted yet.
                </div>
              ) : (
                unifiedQueue.map((item) => {
                  const isDeposit = item.kind === 'DEPOSIT';
                  const statusColor =
                    item.status === 'APPROVED'
                      ? 'text-[#3FE397]'
                      : item.status === 'REJECTED'
                        ? 'text-[#ff3b3b]'
                        : 'text-[#F0B90B]';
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
                      ? 'text-[#ff3b3b]'
                      : isDeposit
                        ? 'text-[#3FE397]'
                        : 'text-[#E2E2EA]';

                  return (
                    <div
                      key={`d-q-${item.id}`}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#0d0d0d]/70 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#E2E2EA] truncate">
                          {isDeposit ? 'Deposit' : 'Withdraw'} • {item.gateway}
                        </div>
                        <div className="text-[11px] text-[#9B8F79] font-mono-tabular truncate mt-0.5">
                          Ref #{item.ref} • {formatDateTime(item.created_at)}
                        </div>
                        {isDeposit && item.screenshot_data && (
                          <button
                            type="button"
                            onClick={() => setPreviewImage(item.screenshot_data!)}
                            className="inline-flex items-center gap-1 text-[11px] text-[#F0B90B] hover:underline mt-0.5"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Proof attached</span>
                          </button>
                        )}
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className={`text-xs font-bold ${amtColor}`}>
                          {isDeposit
                            ? item.status === 'REJECTED'
                              ? `$${formatUsd(item.amount)}`
                              : `+$${formatUsd(item.amount)}`
                            : `-$${formatUsd(item.amount)}`}
                        </div>
                        <span
                          className={`inline-block mt-1 px-2 py-0.5 rounded bg-[#171717] border border-[#262626] text-[10px] font-semibold tracking-wide ${statusColor}`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-3 border-t border-[#262626] flex items-center justify-between gap-2 text-[11px] text-[#9B8F79]">
              <span>
                Avg. Settlement Time:{' '}
                {avgSettlementMins === null ? '—' : `${avgSettlementMins} min`}
              </span>
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById('desktop-tx-history')
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
                className="font-semibold text-[#F0B90B] hover:text-[#FFD87F] transition-colors"
              >
                View All →
              </button>
            </div>
          </section>
        </aside>
      </div>

      {/* Full-Width Transaction History at Bottom (desktop; mobile uses the Recent Transactions list above) */}
      <div id="desktop-tx-history" className="hidden lg:block scroll-mt-24">
        <TransactionHistoryTable ledger={ledger} />
      </div>

      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0a0a0a] border border-[#1a1a1a] rounded-xl max-w-lg w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#1a1a1a] pb-3">
              <h3 className="text-sm font-semibold text-[#E2E2EA]">Deposit Screenshot Proof</h3>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewImage}
              alt="Deposit proof"
              className="w-full max-h-96 object-contain rounded-lg border border-[#1a1a1a]"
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
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0a0a0a]">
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
                className="w-8 h-8 rounded-full bg-[#0a0a0a] flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors"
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
            <div className="mx-4 bg-[#0a0a0a] rounded-lg p-4 shadow-sm flex flex-col gap-3">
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
            <div className="mx-4 mt-3 bg-[#0a0a0a] rounded-lg p-4 shadow-sm flex flex-col">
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
            <div className="mx-4 mt-3 p-3 rounded-lg bg-[#0a0a0a]/60 flex items-start gap-2">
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
                className="w-full h-11 bg-transparent hover:bg-[#0a0a0a] text-on-surface-variant hover:text-on-surface text-[14px] leading-[20px] font-medium rounded-lg flex items-center justify-center transition-colors"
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
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#0a0a0a]">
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
                className="w-8 h-8 rounded-full bg-[#0a0a0a] flex items-center justify-center text-on-surface-variant hover:text-on-surface transition-colors"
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
            <div className="mx-4 bg-[#0a0a0a] rounded-lg p-4 shadow-sm flex flex-col gap-3">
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
            <div className="mx-4 mt-3 bg-[#0a0a0a] rounded-lg p-4 shadow-sm flex flex-col">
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
            <div className="mx-4 mt-3 p-3 rounded-lg bg-[#0a0a0a]/60 flex items-start gap-2">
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
                className="w-full h-11 bg-transparent hover:bg-[#0a0a0a] text-on-surface-variant hover:text-on-surface text-[14px] leading-[20px] font-medium rounded-lg flex items-center justify-center transition-colors"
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
          <div className="w-full max-w-md mx-auto min-h-screen flex flex-col justify-between px-4 py-4">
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
                className="w-9 h-9 rounded-full bg-black border border-[#1a1a1a] flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-[#0a0a0a] transition-all duration-150 active:scale-95"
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
              <section className="bg-black border border-[#1a1a1a] rounded-xl p-4 space-y-3">
                <div className="flex items-baseline justify-between pb-3 border-b border-[#1a1a1a]">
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
                className="w-full h-12 rounded-lg bg-black border border-[#1a1a1a] text-on-surface text-[14px] leading-[20px] font-semibold flex items-center justify-center transition-all duration-150 hover:bg-[#0a0a0a] active:scale-95"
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
