import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  Coins,
  Copy,
  Eye,
  EyeOff,
  Gift,
  Layers,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { apiFetch, formatUsd, getPriceDecimals, getQtyDecimals } from '../lib/api';
import { getCountryShortCode } from '../lib/countries';
import { formatFiatAmount, getCurrencyMeta } from '../lib/currencies';
import type {
  CoinHolding,
  LedgerEntry,
  MarketPair,
  SpotTrade,
  StakingDailyLog,
  StakingPosition,
  UserProfile,
} from '../types';
import { CryptoIcon } from './CryptoIcon';
import { TransactionHistoryTable } from './TransactionHistoryTable';

interface OverviewViewProps {
  user: UserProfile;
  holdings: CoinHolding[];
  ledger: LedgerEntry[];
  markets: MarketPair[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string, symbol?: string) => void;
}

type EquityRange = '24H' | '7D' | '30D';
type HoldingsTab = 'HOLDINGS' | 'POSITIONS';
type MarketWatchFilter = 'TOP' | 'GAINERS' | 'LOSERS';

const toLocalDayKey = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// Ledger types representing external / non-trade / non-staking equity flows
// (Trading PnL, staking accruals/penalties & open unrealized PnL are computed directly from trades & staking logs)
const EQUITY_IMPACTING_TX_TYPES = new Set([
  'DEPOSIT',
  'WITHDRAW_HOLD',
  'SEND_IN',
  'SEND_OUT',
  'SEND_FEE',
  'P2P_ESCROW_LOCK',
  'P2P_RELEASE',
  'REFERRAL_BONUS',
  'REFERRAL_MILESTONE',
  'ADMIN_ADJUST',
  'LUCKY_DRAW',
  'JACKPOT_BUY',
  'PRESALE_BUY',
  'PRESALE_WIN',
  'PRESALE_REFUND',
]);

export const OverviewView: React.FC<OverviewViewProps> = ({
  user,
  holdings,
  ledger,
  markets,
  onRefresh,
  onNavigate,
}) => {
  const [claiming, setClaiming] = useState(false);
  const [claimMessage, setClaimMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [trades, setTrades] = useState<SpotTrade[]>([]);
  const [stakingPositions, setStakingPositions] = useState<StakingPosition[]>([]);
  const [stakingDailyLogs, setStakingDailyLogs] = useState<StakingDailyLog[]>([]);
  const [chartRange, setChartRange] = useState<EquityRange>('7D');
  const [hoverPointIdx, setHoverPointIdx] = useState<number | null>(null);
  const [mobileMode, setMobileMode] = useState<'PORTFOLIO' | 'MARKETS'>('PORTFOLIO');
  const [mobileSearch, setMobileSearch] = useState('');
  const [hideBalance, setHideBalance] = useState(false);
  const [holdingsTab, setHoldingsTab] = useState<HoldingsTab>('HOLDINGS');
  const [marketWatchFilter, setMarketWatchFilter] = useState<MarketWatchFilter>('TOP');
  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const [chartWidth, setChartWidth] = useState(560);

  useEffect(() => {
    const el = chartWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateWidth = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 120) setChartWidth(next);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ trades?: SpotTrade[] }>('/api/trades').catch(() => ({ trades: [] })),
      apiFetch<{ positions?: StakingPosition[]; dailyLogs?: StakingDailyLog[] }>('/api/staking/positions').catch(() => ({
        positions: [],
        dailyLogs: [],
      })),
    ]).then(([tRes, sRes]) => {
      if (!active) return;
      setTrades(Array.isArray(tRes?.trades) ? tRes.trades : []);
      setStakingPositions(Array.isArray(sRes?.positions) ? sRes.positions : []);
      setStakingDailyLogs(Array.isArray(sRes?.dailyLogs) ? sRes.dailyLogs : []);
    });
    return () => {
      active = false;
    };
  }, [user.id, ledger.length]);

  const accountId = user.uid || user.id;
  const countryShortCode = getCountryShortCode(user.country);
  const isVerified = user.kyc_status === 'VERIFIED' || Boolean(user.verification?.verified);

  const handleCopyId = () => {
    navigator.clipboard?.writeText(accountId).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1600);
  };

  const handleClaim = async () => {
    setClaiming(true);
    setClaimMessage(null);
    try {
      const res = await apiFetch<{ claimedAmount: number }>('/api/wallet/claim', { method: 'POST' });
      setClaimMessage(`Successfully moved $${formatUsd(res.claimedAmount)} from Claimable Wallet to Main Balance.`);
      await onRefresh();
    } catch (err: any) {
      setClaimMessage(err.message || 'Unable to claim funds');
    } finally {
      setClaiming(false);
    }
  };

  const priceByAsset = new Map<string, number>();
  const priceBySymbol = new Map<string, number>();
  const marketByAsset = new Map<string, MarketPair>();
  markets.forEach((m) => {
    priceByAsset.set(m.base_asset, m.current_price);
    priceBySymbol.set(m.symbol, m.current_price);
    marketByAsset.set(m.base_asset, m);
  });

  const portfolioValue = holdings.reduce((acc, h) => {
    const livePrice = priceByAsset.get(h.asset) ?? h.avg_entry_price;
    return acc + Number((h.quantity * livePrice).toFixed(2));
  }, 0);

  const holdingsUnrealizedPnl = holdings.reduce((acc, h) => {
    const livePrice = priceByAsset.get(h.asset) ?? h.avg_entry_price;
    const val = Number((h.quantity * livePrice).toFixed(2));
    const costBasis = Number((h.quantity * h.avg_entry_price).toFixed(2));
    return acc + Number((val - costBasis).toFixed(2));
  }, 0);

  const computePositionPnl = (t: SpotTrade): number => {
    if (t.admin_override === 'FORCE_WIN') return Number((t.amount_usd * 0.35).toFixed(2));
    if (t.admin_override === 'FORCE_LOSS') return Number((-t.amount_usd * 0.45).toFixed(2));
    const marketPrice = priceBySymbol.get(t.symbol) ?? t.entry_price;
    if (!t.entry_price) return 0;
    const priceMovePct = (marketPrice - t.entry_price) / t.entry_price;
    const directional = t.side === 'LONG' ? priceMovePct : -priceMovePct;
    const rawPnl = t.amount_usd * directional * 5;
    return Number(Math.max(-t.amount_usd, rawPnl).toFixed(2));
  };

  const escrowedLimitSellOrders = trades.filter(
    (t) => t.order_mode === 'LIMIT' && t.side === 'SELL' && t.status === 'OPEN'
  );
  const escrowedLimitSellValue = escrowedLimitSellOrders.reduce((acc, t) => {
    const livePrice = priceBySymbol.get(t.symbol) ?? t.entry_price;
    return acc + Number(t.quantity || 0) * livePrice;
  }, 0);
  const escrowedLimitSellPnl = escrowedLimitSellOrders.reduce((acc, t) => {
    const livePrice = priceBySymbol.get(t.symbol) ?? t.entry_price;
    return acc + Number(t.quantity || 0) * (livePrice - Number(t.entry_price || 0));
  }, 0);

  const openPositions = trades.filter((t) => t.order_mode === 'POSITION' && t.status === 'OPEN');
  const openPositionCollateral = openPositions.reduce((acc, t) => acc + Number(t.amount_usd || 0), 0);
  const openPositionsPnl = openPositions.reduce((acc, t) => acc + computePositionPnl(t), 0);

  const nowDate = new Date();
  const startOfTodayMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const getSettledTradePnl = (t: SpotTrade): number | null => {
    if (t.status !== 'SETTLED') return null;
    if (t.order_mode === 'POSITION') {
      return t.is_liquidated === 1 ? -Number(t.amount_usd || 0) : Number(t.pnl_usd || 0);
    }
    if ((t.order_mode === 'SPOT' || t.order_mode === 'LIMIT') && t.side === 'SELL') {
      return Number(t.pnl_usd || 0);
    }
    return null;
  };

  const realizedTodayPnl = trades.reduce((acc, t) => {
    const pnl = getSettledTradePnl(t);
    if (pnl === null) return acc;
    const settledTs = Date.parse(t.settled_at || t.created_at);
    return Number.isFinite(settledTs) && settledTs >= startOfTodayMs ? acc + pnl : acc;
  }, 0);

  const rawUnrealizedPnl = holdingsUnrealizedPnl + escrowedLimitSellPnl + openPositionsPnl;
  const roundedUnrealized = Number(rawUnrealizedPnl.toFixed(2));
  const roundedRealizedToday = Number(realizedTodayPnl.toFixed(2));
  const unrealizedPnl = Math.abs(roundedUnrealized) < 0.005 ? 0 : roundedUnrealized;
  const cleanRealizedTodayPnl = Math.abs(roundedRealizedToday) < 0.005 ? 0 : roundedRealizedToday;
  const rawTodayPnl = Number((unrealizedPnl + cleanRealizedTodayPnl).toFixed(2));
  const todayPnl = Math.abs(rawTodayPnl) < 0.005 ? 0 : rawTodayPnl;

  const activeStakedPrincipal = stakingPositions
    .filter((p) => p.status === 'ACTIVE')
    .reduce((acc, p) => acc + Number(p.principal_amount || 0), 0);

  const openPositionEquity = openPositionCollateral + openPositionsPnl;
  const totalOpenExposure = portfolioValue + escrowedLimitSellValue + openPositionEquity;
  const cashAndClaimable = user.main_balance + user.claimable_balance + Number(user.profit_balance || 0);
  const totalEquity =
    cashAndClaimable +
    user.locked_balance +
    activeStakedPrincipal +
    portfolioValue +
    escrowedLimitSellValue +
    openPositionEquity;
  const baseEquity = totalEquity - todayPnl;
  const todayPnlPct = baseEquity > 0 ? (todayPnl / baseEquity) * 100 : 0;

  const formatSignedUsd = (val: number) =>
    val >= 0 ? `+$${formatUsd(val)}` : `-$${formatUsd(Math.abs(val))}`;

  // Build accurate equity trajectory grounded in external cashflows, realized/unrealized trade PnL & staking accruals
  const chartSeries = useMemo(() => {
    const now = new Date();
    const createdMs = Date.parse(user.created_at || '');
    const createdDayKey = Number.isFinite(createdMs) ? toLocalDayKey(new Date(createdMs)) : '';
    const validEntries = ledger.filter((entry) => {
      const st = (entry.status || '').toUpperCase();
      const tx = (entry.tx_type || '').toUpperCase();
      if (st === 'REJECTED' || st === 'FAILED') return false;
      if (st === 'PENDING' && (tx === 'WITHDRAW_HOLD' || tx === 'P2P_ESCROW_LOCK')) return false;
      return EQUITY_IMPACTING_TX_TYPES.has(tx);
    });

    const equityEvents: { ts: number; delta: number }[] = [];
    for (const e of validEntries) {
      const ts = Date.parse(e.created_at);
      if (Number.isFinite(ts)) {
        equityEvents.push({ ts, delta: Number(e.amount || 0) });
      }
    }
    for (const t of trades) {
      const pnl = getSettledTradePnl(t);
      if (pnl === null) continue;
      const ts = Date.parse(t.settled_at || t.created_at);
      if (Number.isFinite(ts)) {
        equityEvents.push({ ts, delta: pnl });
      }
    }
    for (const log of stakingDailyLogs) {
      const ts = Date.parse(log.credited_at);
      const amt = Number(log.daily_amount || 0);
      if (Number.isFinite(ts) && amt !== 0) {
        equityEvents.push({ ts, delta: amt });
      }
    }
    for (const pos of stakingPositions) {
      if (pos.status === 'EMERGENCY_WITHDRAWN' && Number(pos.penalty_amount || 0) > 0) {
        const ts = Date.parse(pos.emergency_payout_at || pos.created_at);
        if (Number.isFinite(ts)) {
          equityEvents.push({ ts, delta: -Number(pos.penalty_amount || 0) });
        }
      }
    }

    if (chartRange === '24H') {
      const slots = 12;
      const twoHoursMs = 2 * 60 * 60 * 1000;
      const nowMs = now.getTime();
      const bucketStarts = Array.from({ length: slots }, (_, idx) => nowMs - (slots - 1 - idx) * twoHoursMs);

      const values = new Array<number>(slots);
      let running = Math.max(0, totalEquity);
      values[slots - 1] = Number(running.toFixed(2));

      for (let idx = slots - 1; idx >= 1; idx--) {
        const winEnd = bucketStarts[idx];
        const winStart = bucketStarts[idx - 1];
        let delta = 0;
        for (const ev of equityEvents) {
          if (ev.ts > winStart && ev.ts <= winEnd) {
            delta += ev.delta;
          }
        }
        if (idx === slots - 1) {
          delta += unrealizedPnl;
        }
        running = Math.max(0, running - delta);
        if (Number.isFinite(createdMs) && winStart < createdMs - twoHoursMs) {
          values[idx - 1] = 0;
        } else {
          values[idx - 1] = Number(running.toFixed(2));
        }
      }

      const points = bucketStarts.map((ts, idx) => ({
        key: String(ts),
        label:
          idx === slots - 1
            ? 'Now'
            : new Date(ts).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        value: values[idx],
      }));
      const minVal = Math.min(...values);
      const maxVal = Math.max(...values);
      const startVal = values[0] ?? totalEquity;
      const endVal = values[values.length - 1] ?? totalEquity;
      const periodDelta = endVal - startVal;
      const periodPct = startVal > 0 ? (periodDelta / startVal) * 100 : endVal > 0 ? 100 : 0;

      return { points, minVal, maxVal, startVal, endVal, periodDelta, periodPct };
    }

    const totalDays = chartRange === '7D' ? 7 : 30;
    const dayKeys: string[] = [];
    const labels: string[] = [];
    for (let i = totalDays - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      dayKeys.push(toLocalDayKey(d));
      labels.push(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
    }

    const dailyNet = new Map<string, number>();
    for (const ev of equityEvents) {
      const k = toLocalDayKey(new Date(ev.ts));
      dailyNet.set(k, (dailyNet.get(k) || 0) + ev.delta);
    }

    const values = new Array<number>(dayKeys.length);
    let running = Math.max(0, totalEquity);
    for (let i = dayKeys.length - 1; i >= 0; i--) {
      const k = dayKeys[i];
      if (createdDayKey && k < createdDayKey) {
        values[i] = 0;
        continue;
      }
      values[i] = Number(running.toFixed(2));
      let netDelta = dailyNet.get(k) || 0;
      if (i === dayKeys.length - 1) {
        netDelta += unrealizedPnl;
      }
      running = Math.max(0, running - netDelta);
    }

    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const startVal = values[0] ?? totalEquity;
    const endVal = values[values.length - 1] ?? totalEquity;
    const periodDelta = endVal - startVal;
    const periodPct = startVal > 0 ? (periodDelta / startVal) * 100 : endVal > 0 ? 100 : 0;

    return {
      points: dayKeys.map((key, idx) => ({ key, label: labels[idx], value: values[idx] })),
      minVal,
      maxVal,
      startVal,
      endVal,
      periodDelta,
      periodPct,
    };
  }, [chartRange, ledger, trades, stakingPositions, stakingDailyLogs, totalEquity, unrealizedPnl, user.created_at]);

  const allocationItems = useMemo(() => {
    const stakingTotal = Math.max(0, activeStakedPrincipal + Number(user.profit_balance || 0));
    const items = [
      { key: 'main', label: 'Main USDT', amount: Math.max(0, user.main_balance), barClass: 'bg-[#F7A600]' },
      { key: 'spot', label: 'Spot Assets', amount: Math.max(0, portfolioValue + escrowedLimitSellValue), barClass: 'bg-sky-500' },
      {
        key: 'profit',
        label: activeStakedPrincipal > 0 ? 'Staking & Profit' : 'Staking Profit',
        amount: stakingTotal,
        barClass: 'bg-[#0ECB81]',
      },
      { key: 'other', label: 'Escrow & Claimable', amount: Math.max(0, user.locked_balance + user.claimable_balance + openPositionEquity), barClass: 'bg-[#474D57]' },
    ];
    const sum = items.reduce((s, it) => s + it.amount, 0);
    return items.map((it) => ({
      ...it,
      pct: sum > 0 ? (it.amount / sum) * 100 : 0,
    }));
  }, [user.main_balance, user.profit_balance, user.locked_balance, user.claimable_balance, activeStakedPrincipal, portfolioValue, escrowedLimitSellValue, openPositionEquity]);

  const desktopWatchMarkets = useMemo(() => {
    const list = [...markets];
    if (marketWatchFilter === 'GAINERS') {
      list.sort((a, b) => b.change_24h_pct - a.change_24h_pct);
    } else if (marketWatchFilter === 'LOSERS') {
      list.sort((a, b) => a.change_24h_pct - b.change_24h_pct);
    }
    return list.slice(0, 5);
  }, [markets, marketWatchFilter]);

  const mobileSearchTerm = mobileSearch.trim().toLowerCase();
  const filteredMobileHoldings = holdings.filter(
    (h) => !mobileSearchTerm || h.asset.toLowerCase().includes(mobileSearchTerm)
  );
  const filteredMobileMarkets = markets.filter(
    (m) =>
      !mobileSearchTerm ||
      m.base_asset.toLowerCase().includes(mobileSearchTerm) ||
      m.symbol.toLowerCase().includes(mobileSearchTerm)
  );

  const maskBalance = (text: string) => (hideBalance ? '••••••' : text);

  return (
    <>
      {/* MOBILE RESPONSIVE CRYPTO WALLET HOME (< 1024px) */}
      <div className="lg:hidden space-y-4">
        {/* Top Segmented Switcher: Portfolio | Markets */}
        <div className="flex items-center justify-center">
          <div className="inline-grid grid-cols-2 p-1 bg-[#161A1E] border border-[#2B3139] rounded-xl w-full max-w-[260px]">
            <button
              type="button"
              onClick={() => setMobileMode('PORTFOLIO')}
              className={`min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mobileMode === 'PORTFOLIO'
                  ? 'bg-[#1E2329] text-[#EAECEF]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Portfolio
            </button>
            <button
              type="button"
              onClick={() => setMobileMode('MARKETS')}
              className={`min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                mobileMode === 'MARKETS'
                  ? 'bg-[#1E2329] text-[#EAECEF]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Markets
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#848E9C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={mobileSearch}
            onChange={(e) => setMobileSearch(e.target.value)}
            placeholder="Search coin, pair, or symbol..."
            className="w-full h-11 pl-10 pr-4 text-sm bg-[#161A1E] border border-[#2B3139] rounded-xl text-[#EAECEF] placeholder:text-[#707A8A] focus:outline-none focus:border-[#F7A600]"
          />
        </div>

        {/* Hero Dark Wallet Card */}
        <section className="rounded-2xl bg-[#161A1E] border border-[#2B3139] text-[#EAECEF] p-5 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-medium text-[#B7BDC6] truncate">Main Wallet</span>
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-lg text-[#848E9C] hover:text-[#EAECEF] hover:bg-[#1E2329] transition-colors"
              >
                {hideBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopyId}
                title={`Copy UID: ${accountId}`}
                className="h-8 px-2.5 rounded-lg bg-[#1E2329] border border-[#2B3139] hover:border-[#474D57] inline-flex items-center gap-1.5 text-[11px] font-mono-tabular text-[#EAECEF] transition-colors"
              >
                {copiedId ? (
                  <Check className="w-3.5 h-3.5 text-[#0ECB81]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#848E9C]" />
                )}
                <span>{copiedId ? 'Copied' : accountId}</span>
              </button>
              {!isVerified && (
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  className="h-8 px-2.5 rounded-lg bg-[#F7A600]/15 border border-[#F7A600]/35 text-[11px] font-semibold text-[#F7A600] whitespace-nowrap"
                >
                  Verify KYC
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[32px] font-bold tracking-tight font-mono-tabular leading-none text-[#EAECEF]">
              {maskBalance(`$${formatUsd(totalEquity)}`)}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
              <span
                className={`inline-flex items-center gap-1 font-semibold font-mono-tabular ${
                  todayPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                }`}
              >
                {todayPnl >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                <span>
                  {hideBalance
                    ? '••••'
                    : `${formatSignedUsd(todayPnl)} (${todayPnlPct >= 0 ? '+' : ''}${todayPnlPct.toFixed(2)}%)`}
                </span>
              </span>
              <span className="text-[#848E9C]">Today&apos;s PnL</span>
              {!hideBalance && countryShortCode && countryShortCode !== 'USD' && (
                <span className="text-[#848E9C] font-mono-tabular">
                  · ≈ {formatFiatAmount(totalEquity * getCurrencyMeta(countryShortCode).referenceRatePerUsdt, countryShortCode)} {countryShortCode}
                </span>
              )}
            </div>
          </div>

          {/* 4 Circular Quick Action Buttons */}
          <div className="grid grid-cols-4 gap-2 pt-1">
            {(
              [
                { label: 'Deposit', icon: ArrowDownLeft, tab: 'funding', primary: true },
                { label: 'Send', icon: ArrowUpRight, tab: 'funding', primary: false },
                { label: 'Trade', icon: ArrowLeftRight, tab: 'spot', primary: false },
                { label: 'P2P', icon: Users, tab: 'p2p', primary: false },
              ] as const
            ).map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  type="button"
                  onClick={() => onNavigate(act.tab)}
                  className="flex flex-col items-center gap-1.5 group"
                >
                  <span
                    className={`w-12 h-12 rounded-full group-active:scale-95 transition-transform flex items-center justify-center ${
                      act.primary
                        ? 'bg-[#F7A600] text-[#0B0E11]'
                        : 'bg-[#1E2329] text-[#EAECEF] border border-[#2B3139]'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </span>
                  <span className="text-xs font-medium text-[#B7BDC6]">{act.label}</span>
                </button>
              );
            })}
          </div>

          {/* Compact Balance Breakdown Footer Strip */}
          <div className="pt-3 border-t border-[#2B3139] grid grid-cols-3 gap-2 text-left">
            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="rounded-xl bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] px-2.5 py-2 transition-colors"
            >
              <div className="text-[10px] text-[#848E9C]">Main USDT</div>
              <div className="text-xs font-bold font-mono-tabular text-[#EAECEF] mt-0.5 truncate">
                {hideBalance ? '••••' : `$${formatUsd(user.main_balance)}`}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('staking')}
              className="rounded-xl bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] px-2.5 py-2 transition-colors"
            >
              <div className="text-[10px] text-[#848E9C]">Staked &amp; Profit</div>
              <div className="text-xs font-bold font-mono-tabular text-[#0ECB81] mt-0.5 truncate">
                {hideBalance ? '••••' : `$${formatUsd(activeStakedPrincipal + Number(user.profit_balance || 0))}`}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('spot')}
              className="rounded-xl bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] px-2.5 py-2 transition-colors"
            >
              <div className="text-[10px] text-[#848E9C]">Spot Value</div>
              <div className="text-xs font-bold font-mono-tabular text-[#EAECEF] mt-0.5 truncate">
                {hideBalance ? '••••' : `$${formatUsd(portfolioValue + escrowedLimitSellValue)}`}
              </div>
            </button>
          </div>
        </section>

        {user.claimable_balance > 0 && (
          <div className="rounded-2xl border border-[#F7A600]/30 bg-[#F7A600]/10 p-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#EAECEF]">
                ${formatUsd(user.claimable_balance)} Claimable Rewards
              </div>
              <div className="text-[11px] text-[#B7BDC6]">Move funds into Main Balance anytime</div>
            </div>
            <button
              type="button"
              onClick={handleClaim}
              disabled={claiming}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold whitespace-nowrap shrink-0"
            >
              {claiming ? 'Claiming...' : 'Claim'}
            </button>
          </div>
        )}

        {claimMessage && (
          <div className="border border-[#0ECB81]/30 bg-[#0ECB81]/12 text-[#0ECB81] text-xs px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2">
            <span>{claimMessage}</span>
            <button onClick={() => setClaimMessage(null)} className="text-[#EAECEF] font-semibold shrink-0 hover:underline">
              Dismiss
            </button>
          </div>
        )}

        {mobileMode === 'PORTFOLIO' ? (
          <>
            {/* Crypto Holdings Section */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h2 className="text-sm font-bold text-[#EAECEF]">
                  Crypto <span className="text-[#848E9C] font-normal">({filteredMobileHoldings.length})</span>
                </h2>
                <button
                  type="button"
                  onClick={() => setMobileMode('MARKETS')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#F7A600]"
                >
                  <span>All Markets</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="rounded-2xl border border-[#2B3139] bg-[#161A1E] divide-y divide-[#2B3139] overflow-hidden">
                {filteredMobileHoldings.length === 0 ? (
                  <div className="p-5 text-center space-y-2.5">
                    <div className="text-xs text-[#848E9C]">
                      {mobileSearchTerm
                        ? 'No matching coin holdings found.'
                        : 'No active coin holdings yet. Tap Trade to buy BTC, ETH, or SOL.'}
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('spot', 'BTC/USDT')}
                      className="min-h-[40px] px-4 rounded-xl bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold"
                    >
                      Trade Spot Crypto
                    </button>
                  </div>
                ) : (
                  filteredMobileHoldings.map((h) => {
                    const market = marketByAsset.get(h.asset);
                    const mark = market ? market.current_price : h.avg_entry_price;
                    const changePct = market ? market.change_24h_pct : 0;
                    const costBasis = Number((h.quantity * h.avg_entry_price).toFixed(2));
                    const val = Number((h.quantity * mark).toFixed(2));
                    const pnlUsd = Number((val - costBasis).toFixed(2));
                    const sym = market ? market.symbol : `${h.asset}/USDT`;

                    return (
                      <button
                        key={`mob-h-${h.asset}`}
                        type="button"
                        onClick={() => onNavigate('spot', sym)}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#1E2329] active:bg-[#252A32] transition-colors min-h-[64px]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <CryptoIcon symbol={h.asset} className="w-9 h-9" />
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-[#EAECEF]">{h.asset}</div>
                            <div className="text-[11px] font-mono-tabular text-[#848E9C] flex items-center gap-1.5">
                              <span>${formatUsd(mark, getPriceDecimals(mark))}</span>
                              <span className={changePct >= 0 ? 'text-[#0ECB81] font-semibold' : 'text-[#F6465D] font-semibold'}>
                                {changePct >= 0 ? '+' : ''}
                                {changePct.toFixed(2)}%
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-mono-tabular shrink-0">
                          <div className="text-sm font-bold text-[#EAECEF]">
                            {hideBalance ? '••••' : h.quantity.toFixed(getQtyDecimals(mark))}
                          </div>
                          <div className="text-[11px] text-[#848E9C]">
                            {hideBalance ? '••••' : (
                              <>
                                ${formatUsd(val)}{' '}
                                <span className={pnlUsd >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                                  ({formatSignedUsd(pnlUsd)})
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Quick Explore & Earn Tiles */}
            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-[#EAECEF] px-0.5">Earn &amp; Ecosystem</h2>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    {
                      title: 'Staking Vaults',
                      sub: 'Up to 18% APY yield',
                      icon: Layers,
                      tone: 'text-[#0ECB81] bg-[#0ECB81]/12 border border-[#0ECB81]/25',
                      tab: 'staking',
                    },
                    {
                      title: 'Coin Presale',
                      sub: 'Early token allocations',
                      icon: Coins,
                      tone: 'text-[#F7A600] bg-[#F7A600]/12 border border-[#F7A600]/25',
                      tab: 'presale',
                    },
                    {
                      title: 'Jackpot Draw',
                      sub: 'Quarterly prize pool',
                      icon: Trophy,
                      tone: 'text-[#F7A600] bg-[#F7A600]/12 border border-[#F7A600]/25',
                      tab: 'rewards',
                    },
                    {
                      title: 'Referrals',
                      sub: 'Earn USDT bonuses',
                      icon: Gift,
                      tone: 'text-sky-400 bg-sky-500/12 border border-sky-500/25',
                      tab: 'referrals',
                    },
                  ] as const
                ).map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.title}
                      type="button"
                      onClick={() => onNavigate(card.tab)}
                      className="rounded-2xl border border-[#2B3139] bg-[#161A1E] p-3.5 text-left hover:bg-[#1E2329] active:scale-[0.99] transition-all flex items-start gap-2.5"
                    >
                      <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${card.tone}`}>
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#EAECEF] truncate">{card.title}</div>
                        <div className="text-[11px] text-[#848E9C] mt-0.5 leading-tight">{card.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        ) : (
          /* Live Markets Directory */
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-sm font-bold text-[#EAECEF]">
                Live Spot Markets <span className="text-[#848E9C] font-normal">({filteredMobileMarkets.length})</span>
              </h2>
              <span className="text-[11px] text-[#848E9C]">Tap coin to trade</span>
            </div>

            <div className="rounded-2xl border border-[#2B3139] bg-[#161A1E] divide-y divide-[#2B3139] overflow-hidden">
              {filteredMobileMarkets.map((m) => {
                const pDec = getPriceDecimals(m.current_price);
                return (
                  <button
                    key={`mob-mkt-${m.symbol}`}
                    type="button"
                    onClick={() => onNavigate('spot', m.symbol)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#1E2329] active:bg-[#252A32] transition-colors min-h-[60px]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <CryptoIcon symbol={m.base_asset} className="w-9 h-9" />
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#EAECEF]">
                          {m.base_asset}
                          <span className="text-xs font-normal text-[#848E9C]">/USDT</span>
                        </div>
                        <div className="text-[11px] text-[#848E9C] truncate">{m.name || m.symbol}</div>
                      </div>
                    </div>

                    <div className="text-right font-mono-tabular shrink-0">
                      <div className="text-sm font-bold text-[#EAECEF]">${formatUsd(m.current_price, pDec)}</div>
                      <div
                        className={`text-[11px] font-semibold ${
                          m.change_24h_pct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                        }`}
                      >
                        {m.change_24h_pct >= 0 ? '+' : ''}
                        {m.change_24h_pct.toFixed(2)}%
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <TransactionHistoryTable ledger={ledger} title="Recent Activity" />
      </div>

      {/* REDESIGNED DESKTOP OVERVIEW (>= 1024px): 3-COLUMN (3 / 6 / 3) INSTITUTIONAL COMMAND WORKSPACE */}
      <div className="hidden lg:block space-y-5">
        {/* Top Command Header */}
        <header className="flex items-center justify-between gap-6 pb-4 border-b border-[#2B3139]">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#EAECEF]">Portfolio Overview</h1>
            <div className="text-xs text-[#848E9C] mt-1 flex items-center gap-2 flex-wrap">
              <span>
                UID <span className="font-mono-tabular font-semibold text-[#B7BDC6]">{accountId}</span>
              </span>
              <button
                type="button"
                onClick={handleCopyId}
                aria-label="Copy Account ID"
                title="Copy Account ID"
                className="inline-flex items-center text-[#848E9C] hover:text-[#F7A600] transition-colors"
              >
                {copiedId ? <Check className="w-3.5 h-3.5 text-[#0ECB81]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <span aria-hidden="true">·</span>
              <span className="truncate">{user.email}</span>
              {countryShortCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span title={user.country} className="font-mono-tabular font-medium text-[#B7BDC6]">
                    {countryShortCode}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              {isVerified ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[#0ECB81] whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Verified</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  title="Complete account verification in Profile & KYC"
                  className="inline-flex items-center gap-1 font-semibold text-[#F7A600] hover:underline transition-colors whitespace-nowrap"
                >
                  <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  <span>Verify KYC</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setHideBalance((v) => !v)}
              className="h-9 px-3.5 inline-flex items-center gap-1.5 text-xs font-medium border border-[#2B3139] bg-[#161A1E] hover:bg-[#1E2329] text-[#EAECEF] rounded-lg transition-colors whitespace-nowrap shrink-0"
              aria-label={hideBalance ? 'Show balances' : 'Hide balances'}
            >
              {hideBalance ? <Eye className="w-3.5 h-3.5 text-[#848E9C]" /> : <EyeOff className="w-3.5 h-3.5 text-[#848E9C]" />}
              <span>{hideBalance ? 'Show Balances' : 'Hide Balances'}</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="h-9 px-4 text-xs font-medium border border-[#2B3139] bg-[#161A1E] hover:bg-[#1E2329] text-[#EAECEF] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Deposit &amp; Withdraw
            </button>
            <button
              type="button"
              onClick={() => onNavigate('spot')}
              className="h-9 px-4 text-xs font-bold bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              <span>Trade Spot</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {claimMessage && (
          <div className="border border-[#0ECB81]/30 bg-[#0ECB81]/12 text-[#0ECB81] text-xs px-4 py-3 rounded-xl flex items-center justify-between">
            <span>{claimMessage}</span>
            <button onClick={() => setClaimMessage(null)} className="text-[#EAECEF] font-semibold hover:underline">
              Dismiss
            </button>
          </div>
        )}

        {/* 3-COLUMN ASYMMETRIC COMMAND WORKSPACE (3 / 6 / 3) */}
        <div className="grid grid-cols-12 gap-5 items-start">
          {/* LEFT RAIL (3 COLS): TOTAL EQUITY VAULT + QUICK ACTIONS + CUSTODY BALANCES */}
          <aside className="col-span-3 space-y-4">
            {/* Equity Summary + 2x2 Quick Actions */}
            <section className="rounded-xl bg-[#161A1E] border border-[#2B3139] p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#848E9C]">Estimated Total Equity</div>
                <div className="text-3xl font-bold tracking-tight font-mono-tabular leading-tight text-[#EAECEF]">
                  {maskBalance(`$${formatUsd(totalEquity)}`)}
                </div>
                {!hideBalance && countryShortCode && countryShortCode !== 'USD' && (
                  <div className="text-xs font-mono-tabular text-[#848E9C]">
                    ≈ {formatFiatAmount(totalEquity * getCurrencyMeta(countryShortCode).referenceRatePerUsdt, countryShortCode)}{' '}
                    {countryShortCode}
                  </div>
                )}
                <div className="pt-1 flex items-center gap-1.5 text-xs">
                  <span className="text-[#848E9C]">24H PnL</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold font-mono-tabular ${
                      todayPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                    }`}
                  >
                    {todayPnl >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                    <span>
                      {hideBalance
                        ? '••••'
                        : `${formatSignedUsd(todayPnl)} (${todayPnlPct >= 0 ? '+' : ''}${todayPnlPct.toFixed(2)}%)`}
                    </span>
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#2B3139]">
                <button
                  type="button"
                  onClick={() => onNavigate('funding')}
                  className="h-9 px-3 rounded-lg bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold transition-colors whitespace-nowrap"
                >
                  Deposit
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('funding')}
                  className="h-9 px-3 rounded-lg bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] text-[#EAECEF] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Withdraw
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('p2p')}
                  className="h-9 px-3 rounded-lg bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] text-[#EAECEF] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  P2P Escrow
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('spot')}
                  className="h-9 px-3 rounded-lg bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] text-[#EAECEF] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Spot Trade
                </button>
              </div>
            </section>

            {/* Custody Wallets Breakdown */}
            <section className="rounded-xl border border-[#2B3139] bg-[#161A1E] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2B3139] flex items-center justify-between gap-2 bg-[#12161C]">
                <h2 className="text-xs font-bold text-[#EAECEF]">Custody Wallets</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('funding')}
                  className="text-[11px] font-semibold text-[#F7A600] hover:underline whitespace-nowrap"
                >
                  Manage →
                </button>
              </div>

              <div className="divide-y divide-[#2B3139]">
                {/* Main Balance */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CryptoIcon symbol="USDT" size="xs" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#EAECEF] truncate">Main (USDT)</div>
                      <div className="text-[10.5px] text-[#848E9C] truncate">Spot &amp; P2P liquidity</div>
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#EAECEF] shrink-0">
                    {maskBalance(`$${formatUsd(user.main_balance)}`)}
                  </div>
                </div>

                {/* Staking & Profit */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#EAECEF] truncate">
                      {activeStakedPrincipal > 0 ? 'Staking & Profit' : 'Profit Balance'}
                    </div>
                    <div className="text-[10.5px] text-[#848E9C] truncate">
                      {activeStakedPrincipal > 0
                        ? `$${formatUsd(activeStakedPrincipal)} staked`
                        : 'Daily staking yield'}
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#0ECB81] shrink-0">
                    {maskBalance(`$${formatUsd(activeStakedPrincipal + Number(user.profit_balance || 0))}`)}
                  </div>
                </div>

                {/* Spot Holdings Value */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#EAECEF] truncate">Spot Holdings</div>
                    <div className="text-[10.5px] text-[#848E9C] truncate">
                      {holdings.length} active asset{holdings.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#EAECEF] shrink-0">
                    {maskBalance(`$${formatUsd(portfolioValue + escrowedLimitSellValue)}`)}
                  </div>
                </div>

                {/* Claimable Wallet */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#EAECEF] truncate">Claimable Wallet</div>
                    <div className="text-[10.5px] text-[#848E9C] truncate">Yield &amp; referral payouts</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold font-mono-tabular text-[#EAECEF]">
                      {maskBalance(`$${formatUsd(user.claimable_balance)}`)}
                    </span>
                    <button
                      type="button"
                      onClick={handleClaim}
                      disabled={claiming || user.claimable_balance <= 0}
                      className="h-6 px-2 bg-[#F7A600] hover:bg-[#FFB82E] disabled:bg-[#1E2329] disabled:text-[#707A8A] text-[#0B0E11] text-[11px] font-bold rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ArrowDownToLine className="w-3 h-3" />
                      <span>{claiming ? '...' : 'Claim'}</span>
                    </button>
                  </div>
                </div>

                {/* Escrow & Hold */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#EAECEF] truncate">Escrow Hold</div>
                    <div className="text-[10.5px] text-[#848E9C] truncate">Pending P2P / withdraw</div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#B7BDC6] shrink-0">
                    {maskBalance(`$${formatUsd(user.locked_balance)}`)}
                  </div>
                </div>
              </div>

              {/* Allocation Bar Footer */}
              <div className="px-4 py-3 bg-[#12161C] border-t border-[#2B3139] space-y-2">
                <div className="h-1.5 w-full rounded-full bg-[#2B3139] overflow-hidden flex">
                  {allocationItems.map((it) =>
                    it.pct > 0.5 ? (
                      <div
                        key={it.key}
                        className={`${it.barClass} h-full transition-all duration-300`}
                        style={{ width: `${it.pct}%` }}
                      />
                    ) : null
                  )}
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10.5px]">
                  {allocationItems.map((it) => (
                    <div key={it.key} className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1 text-[#848E9C] truncate">
                        <span className={`w-2 h-1.5 rounded-xs shrink-0 ${it.barClass}`} />
                        <span className="truncate">{it.label}</span>
                      </span>
                      <span className="font-mono-tabular font-semibold text-[#EAECEF] shrink-0">
                        {it.pct.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </aside>

          {/* CENTER STAGE (6 COLS): INTERACTIVE EQUITY TRAJECTORY + TABBED HOLDINGS & POSITIONS */}
          <div className="col-span-6 space-y-5 min-w-0">
            {/* Equity Trajectory Chart Card */}
            <section className="rounded-xl bg-[#161A1E] border border-[#2B3139] p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-bold text-[#EAECEF]">Equity Trajectory</h2>
                  <div className="text-xs font-mono-tabular text-[#848E9C] mt-0.5">
                    {chartRange} Change{' '}
                    <strong className={chartSeries.periodDelta >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}>
                      {hideBalance
                        ? '••••'
                        : `${formatSignedUsd(chartSeries.periodDelta)} (${chartSeries.periodDelta >= 0 ? '+' : ''}${chartSeries.periodPct.toFixed(1)}%)`}
                    </strong>
                  </div>
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#12161C] border border-[#2B3139] rounded-lg shrink-0">
                  {(['24H', '7D', '30D'] as const).map((range) => (
                    <button
                      key={range}
                      type="button"
                      onClick={() => {
                        setChartRange(range);
                        setHoverPointIdx(null);
                      }}
                      className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        chartRange === range
                          ? 'bg-[#F7A600] text-[#0B0E11] font-bold'
                          : 'text-[#848E9C] hover:text-[#EAECEF]'
                      }`}
                    >
                      {range}
                    </button>
                  ))}
                </div>
              </div>

              {/* Interactive Dark Equity Trajectory */}
              {(() => {
                const w = Math.max(320, chartWidth);
                const h = 164;
                const yAxisPad = 52;
                const padLeft = 4;
                const padRight = w - yAxisPad;
                const padTop = 12;
                const padBottom = 14;
                const pts = chartSeries.points;
                const rawSpan = chartSeries.maxVal - chartSeries.minVal;
                const span = rawSpan > 0.01 ? rawSpan : Math.max(10, chartSeries.maxVal * 0.1 || 10);
                const yLow = Math.max(0, chartSeries.minVal - span * 0.08);
                const yHigh = chartSeries.maxVal + span * 0.1;
                const yMid = (yLow + yHigh) / 2;
                const strokeColor = chartSeries.periodDelta >= 0 ? '#0ECB81' : '#F6465D';

                const coords = pts.map((p, idx) => {
                  const x =
                    pts.length <= 1
                      ? (padLeft + padRight) / 2
                      : padLeft + (idx / (pts.length - 1)) * (padRight - padLeft);
                  const y =
                    padTop +
                    (1 - (p.value - yLow) / Math.max(1e-6, yHigh - yLow)) * (h - padTop - padBottom);
                  return { ...p, x, y };
                });

                const linePath = coords
                  .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
                  .join(' ');
                const areaPath =
                  coords.length > 0
                    ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(h - padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(h - padBottom).toFixed(1)} Z`
                    : '';

                const hoveredPt = hoverPointIdx !== null && coords[hoverPointIdx] ? coords[hoverPointIdx] : null;
                const activePt = hoveredPt || coords[coords.length - 1];
                const yTicks = [
                  { val: yHigh, y: padTop },
                  { val: yMid, y: padTop + (h - padTop - padBottom) / 2 },
                  { val: yLow, y: h - padBottom },
                ];
                const formatCompactUsd = (v: number) =>
                  v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toFixed(0)}`;

                return (
                  <div className="space-y-1.5">
                    <div ref={chartWrapRef} className="relative w-full select-none">
                      {hoveredPt && (
                        <div
                          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] px-2.5 py-1 text-[11px] font-mono-tabular shadow-md whitespace-nowrap"
                          style={{
                            left: `${Math.min(Math.max((hoveredPt.x / w) * 100, 12), 82)}%`,
                          }}
                        >
                          <span className="text-[#848E9C] mr-1.5">{hoveredPt.label}</span>
                          <span className="font-bold">
                            {hideBalance ? '••••' : `$${formatUsd(hoveredPt.value)}`}
                          </span>
                        </div>
                      )}
                      <svg
                        viewBox={`0 0 ${w} ${h}`}
                        width={w}
                        height={h}
                        className="w-full h-[164px] block overflow-visible"
                        onMouseLeave={() => setHoverPointIdx(null)}
                      >
                        <defs>
                          <linearGradient id="overview-equity-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
                          </linearGradient>
                        </defs>

                        {yTicks.map((tk, i) => (
                          <g key={i}>
                            <line
                              x1={padLeft}
                              y1={tk.y}
                              x2={padRight}
                              y2={tk.y}
                              stroke={i === yTicks.length - 1 ? '#2B3139' : '#1E2329'}
                              strokeDasharray={i === yTicks.length - 1 ? undefined : '3 3'}
                              strokeWidth="1"
                            />
                            <text
                              x={w}
                              y={tk.y + 3}
                              textAnchor="end"
                              className="fill-[#848E9C] text-[10.5px] font-mono-tabular"
                            >
                              {hideBalance ? '•••' : formatCompactUsd(tk.val)}
                            </text>
                          </g>
                        ))}

                        {hoveredPt && (
                          <line
                            x1={hoveredPt.x}
                            y1={padTop}
                            x2={hoveredPt.x}
                            y2={h - padBottom}
                            stroke="#707A8A"
                            strokeDasharray="2 2"
                            strokeWidth="1"
                          />
                        )}

                        {areaPath && <path d={areaPath} fill="url(#overview-equity-grad)" />}
                        {linePath && (
                          <path
                            d={linePath}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {activePt && (
                          <circle
                            cx={activePt.x}
                            cy={activePt.y}
                            r="4"
                            fill={strokeColor}
                            stroke="#161A1E"
                            strokeWidth="2"
                          />
                        )}

                        {coords.map((c, idx) => (
                          <rect
                            key={c.key}
                            x={c.x - (padRight - padLeft) / Math.max(2, coords.length * 2)}
                            y={0}
                            width={(padRight - padLeft) / Math.max(1, coords.length)}
                            height={h}
                            fill="transparent"
                            className="cursor-crosshair"
                            onMouseEnter={() => setHoverPointIdx(idx)}
                          />
                        ))}
                      </svg>
                    </div>

                    <div
                      className="flex items-center justify-between text-[11px] font-mono-tabular text-[#848E9C]"
                      style={{ paddingRight: '52px' }}
                    >
                      <span>{pts[0]?.label}</span>
                      <span>
                        High {hideBalance ? '••••' : `$${formatUsd(chartSeries.maxVal)}`} · Low{' '}
                        {hideBalance ? '••••' : `$${formatUsd(chartSeries.minVal)}`}
                      </span>
                      <span>{pts[pts.length - 1]?.label}</span>
                    </div>
                  </div>
                );
              })()}

              {/* Performance Strip Footer */}
              <div className="pt-3.5 border-t border-[#2B3139] grid grid-cols-3 gap-4">
                <div>
                  <div className="text-[11px] text-[#848E9C]">Unrealized PnL</div>
                  <div
                    className={`mt-0.5 text-sm font-semibold font-mono-tabular ${
                      unrealizedPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                    }`}
                  >
                    {hideBalance ? '••••' : formatSignedUsd(unrealizedPnl)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#848E9C]">Realized Today</div>
                  <div
                    className={`mt-0.5 text-sm font-semibold font-mono-tabular ${
                      cleanRealizedTodayPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                    }`}
                  >
                    {hideBalance ? '••••' : formatSignedUsd(cleanRealizedTodayPnl)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[#848E9C]">Open Exposure</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono-tabular text-[#EAECEF]">
                    {hideBalance ? '••••' : `$${formatUsd(totalOpenExposure)}`}
                  </div>
                </div>
              </div>
            </section>

            {/* Tabbed Spot Holdings & 5x Margin Positions */}
            <section className="rounded-xl border border-[#2B3139] bg-[#161A1E] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#0B0E11] border border-[#2B3139] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setHoldingsTab('HOLDINGS')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      holdingsTab === 'HOLDINGS'
                        ? 'bg-[#1E2329] text-[#F7A600]'
                        : 'text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    Spot Holdings ({holdings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHoldingsTab('POSITIONS')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      holdingsTab === 'POSITIONS'
                        ? 'bg-[#1E2329] text-[#F7A600]'
                        : 'text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    5x Positions ({openPositions.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate('spot')}
                  className="text-xs font-semibold text-[#F7A600] hover:underline whitespace-nowrap shrink-0"
                >
                  Open Terminal →
                </button>
              </div>

              {holdingsTab === 'HOLDINGS' ? (
                holdings.length === 0 ? (
                  <div className="px-6 py-10 flex flex-col items-center justify-center text-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#1E2329] border border-[#2B3139] flex items-center justify-center text-[#F7A600]">
                      <Coins className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 max-w-xs">
                      <div className="text-sm font-semibold text-[#EAECEF]">No active spot coin holdings</div>
                      <div className="text-xs text-[#848E9C]">
                        Buy BTC, ETH, SOL, or 25+ listed pairs to track live valuation and P&amp;L here.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('spot', 'BTC/USDT')}
                      className="h-9 px-4 rounded-lg bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold transition-colors whitespace-nowrap"
                    >
                      Buy First Asset
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#2B3139] text-[11px] font-medium text-[#848E9C] bg-[#1E2329]">
                          <th className="py-2.5 px-4">Asset</th>
                          <th className="py-2.5 px-3 text-right">Quantity</th>
                          <th className="py-2.5 px-3 text-right">Entry / Mark</th>
                          <th className="py-2.5 px-3 text-right">Value &amp; PnL</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2B3139] text-xs">
                        {holdings.map((h) => {
                          const market = marketByAsset.get(h.asset);
                          const mark = market ? market.current_price : h.avg_entry_price;
                          const changePct = market ? market.change_24h_pct : 0;
                          const sym = market ? market.symbol : `${h.asset}/USDT`;
                          const costBasis = Number((h.quantity * h.avg_entry_price).toFixed(2));
                          const val = Number((h.quantity * mark).toFixed(2));
                          const pnlUsd = Number((val - costBasis).toFixed(2));
                          const pnlPct = costBasis > 0 ? (pnlUsd / costBasis) * 100 : 0;

                          return (
                            <tr
                              key={h.asset}
                              onClick={() => onNavigate('spot', sym)}
                              className="hover:bg-[#1E2329]/70 transition-colors cursor-pointer group"
                            >
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2.5">
                                  <CryptoIcon symbol={h.asset} size="sm" />
                                  <div>
                                    <div className="font-bold text-[#EAECEF] flex items-center gap-1.5">
                                      <span>{h.asset}</span>
                                      <span
                                        className={`text-[11px] font-mono-tabular font-semibold ${
                                          changePct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                                        }`}
                                      >
                                        {changePct >= 0 ? '+' : ''}
                                        {changePct.toFixed(2)}%
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-[#848E9C]">{market?.name || sym}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#EAECEF] whitespace-nowrap">
                                {hideBalance ? '••••' : h.quantity.toFixed(getQtyDecimals(mark))}
                              </td>
                              <td className="py-3 px-3 text-right font-mono-tabular whitespace-nowrap">
                                <div className="font-semibold text-[#EAECEF]">
                                  ${formatUsd(mark, getPriceDecimals(mark))}
                                </div>
                                <div className="text-[11px] text-[#848E9C]">
                                  Entry ${formatUsd(h.avg_entry_price, getPriceDecimals(h.avg_entry_price))}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono-tabular whitespace-nowrap">
                                <div className="font-bold text-[#EAECEF]">{maskBalance(`$${formatUsd(val)}`)}</div>
                                <div className={`text-[11px] font-semibold ${pnlUsd >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                                  {hideBalance
                                    ? '••••'
                                    : `${formatSignedUsd(pnlUsd)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F7A600] group-hover:underline">
                                  <span>Trade</span>
                                  <ChevronRight className="w-3.5 h-3.5" />
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              ) : openPositions.length === 0 ? (
                <div className="px-6 py-10 flex flex-col items-center justify-center text-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#1E2329] border border-[#2B3139] flex items-center justify-center text-[#F7A600]">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <div className="text-sm font-semibold text-[#EAECEF]">No open 5x leverage positions</div>
                    <div className="text-xs text-[#848E9C]">
                      Switch to 5x Margin mode inside the Spot Terminal to open Long or Short positions.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('spot', 'BTC/USDT')}
                    className="h-9 px-4 rounded-lg bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold transition-colors whitespace-nowrap"
                  >
                    Open Margin Terminal
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#2B3139] text-[11px] font-medium text-[#848E9C] bg-[#1E2329]">
                        <th className="py-2.5 px-4">Pair &amp; Side</th>
                        <th className="py-2.5 px-3 text-right">Margin</th>
                        <th className="py-2.5 px-3 text-right">Entry / Mark</th>
                        <th className="py-2.5 px-4 text-right">Live PnL</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2B3139] text-xs">
                      {openPositions.map((pos) => {
                        const mark = priceBySymbol.get(pos.symbol) ?? pos.entry_price;
                        const pnl = computePositionPnl(pos);
                        const pnlPct = pos.amount_usd > 0 ? (pnl / pos.amount_usd) * 100 : 0;
                        const baseAsset = pos.symbol.split('/')[0] || 'BTC';
                        return (
                          <tr
                            key={pos.id}
                            onClick={() => onNavigate('spot', pos.symbol)}
                            className="hover:bg-[#1E2329]/70 transition-colors cursor-pointer"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <CryptoIcon symbol={baseAsset} size="sm" />
                                <div>
                                  <div className="font-bold text-[#EAECEF]">{pos.symbol}</div>
                                  <div
                                    className={`text-[11px] font-semibold ${
                                      pos.side === 'LONG' ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                                    }`}
                                  >
                                    {pos.side} 5x
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#EAECEF]">
                              {maskBalance(`$${formatUsd(pos.amount_usd)}`)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular">
                              <div className="font-semibold text-[#EAECEF]">${formatUsd(mark, getPriceDecimals(mark))}</div>
                              <div className="text-[11px] text-[#848E9C]">
                                Entry ${formatUsd(pos.entry_price, getPriceDecimals(pos.entry_price))}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular">
                              <div className={`font-bold ${pnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                                {hideBalance ? '••••' : formatSignedUsd(pnl)}
                              </div>
                              <div className={`text-[11px] ${pnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                                {hideBalance ? '••••' : `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%`}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT RAIL (3 COLS): LIVE MARKET RADAR + ECOSYSTEM LAUNCHER */}
          <aside className="col-span-3 space-y-4">
            {/* Live Market Radar */}
            <section className="rounded-xl border border-[#2B3139] bg-[#161A1E] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-[#EAECEF]">Market Radar</h2>
                <div className="flex items-center gap-0.5 p-0.5 bg-[#0B0E11] border border-[#2B3139] rounded-md">
                  {(
                    [
                      ['TOP', 'Top'],
                      ['GAINERS', 'Gain'],
                      ['LOSERS', 'Lose'],
                    ] as [MarketWatchFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMarketWatchFilter(key)}
                      className={`px-2 py-0.5 text-[10.5px] font-semibold rounded transition-colors whitespace-nowrap ${
                        marketWatchFilter === key
                          ? 'bg-[#1E2329] text-[#F7A600]'
                          : 'text-[#848E9C] hover:text-[#EAECEF]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-[#2B3139]">
                {desktopWatchMarkets.map((m) => {
                  const pDec = getPriceDecimals(m.current_price);
                  return (
                    <button
                      key={m.symbol}
                      type="button"
                      onClick={() => onNavigate('spot', m.symbol)}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#1E2329] transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CryptoIcon symbol={m.base_asset} size="xs" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#EAECEF]">
                            {m.base_asset}
                            <span className="font-normal text-[#848E9C]">/USDT</span>
                          </div>
                          <div className="text-[10.5px] text-[#848E9C] truncate">{m.name || m.symbol}</div>
                        </div>
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className="text-xs font-bold text-[#EAECEF]">${formatUsd(m.current_price, pDec)}</div>
                        <div
                          className={`text-[10.5px] font-semibold ${
                            m.change_24h_pct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'
                          }`}
                        >
                          {m.change_24h_pct >= 0 ? '+' : ''}
                          {m.change_24h_pct.toFixed(2)}%
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Ecosystem Launcher */}
            <section className="rounded-xl border border-[#2B3139] bg-[#161A1E] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C]">
                <h2 className="text-xs font-bold text-[#EAECEF]">Earn &amp; Ecosystem</h2>
              </div>
              <div className="divide-y divide-[#2B3139]">
                {(
                  [
                    { title: 'Staking Vaults', sub: 'Up to 18% APY', icon: Layers, tab: 'staking' },
                    { title: 'Coin Presale', sub: 'Early token lots', icon: Coins, tab: 'presale' },
                    { title: 'Jackpot Draw', sub: 'Quarterly pool', icon: Trophy, tab: 'rewards' },
                    { title: 'Referrals', sub: 'USDT bonuses', icon: Gift, tab: 'referrals' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => onNavigate(item.tab)}
                      className="w-full px-4 py-3 text-left hover:bg-[#1E2329] transition-colors flex items-center justify-between gap-2.5 group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 text-[#F7A600] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#EAECEF] truncate">{item.title}</div>
                          <div className="text-[11px] text-[#848E9C] truncate">{item.sub}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-[#707A8A] group-hover:text-[#F7A600] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </section>
          </aside>
        </div>

        {/* FULL-WIDTH BOTTOM TRANSACTION LEDGER */}
        <TransactionHistoryTable ledger={ledger} />
      </div>
    </>
  );
};
