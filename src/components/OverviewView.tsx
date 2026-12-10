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
type MarketWatchFilter = 'TOP' | 'GAINERS' | 'LOSERS' | 'VOL';

const formatCompactVolume = (val?: number): string => {
  const n = Number(val || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 Vol';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B Vol`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(0)}M Vol`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K Vol`;
  return `${n.toFixed(0)} Vol`;
};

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
  const [liveJackpotPool, setLiveJackpotPool] = useState<number | null>(null);
  const [chartRange, setChartRange] = useState<EquityRange>('7D');
  const [chartView, setChartView] = useState<'EQUITY' | 'VOLUME'>('EQUITY');
  const [hoverPointIdx, setHoverPointIdx] = useState<number | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [usdtBdtRate, setUsdtBdtRate] = useState<number>(() => getCurrencyMeta('BDT').referenceRatePerUsdt);
  const [mobileMarketTab, setMobileMarketTab] = useState<'HOT' | 'GAINERS' | 'LOSERS' | 'VOL'>('HOT');
  const [showAllMobileMarkets, setShowAllMobileMarkets] = useState(false);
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
      apiFetch<{ activeDraw?: { prize_pool?: number } | null }>('/api/jackpot/overview').catch(() => ({
        activeDraw: null,
      })),
    ]).then(([tRes, sRes, jRes]) => {
      if (!active) return;
      setTrades(Array.isArray(tRes?.trades) ? tRes.trades : []);
      setStakingPositions(Array.isArray(sRes?.positions) ? sRes.positions : []);
      setStakingDailyLogs(Array.isArray(sRes?.dailyLogs) ? sRes.dailyLogs : []);
      const pool = Number(jRes?.activeDraw?.prize_pool || 0);
      setLiveJackpotPool(Number.isFinite(pool) && pool > 0 ? pool : null);
    });
    return () => {
      active = false;
    };
  }, [user.id, ledger.length]);

  // Binance P2P USDT/BDT reference rate, refreshed every few minutes.
  useEffect(() => {
    let active = true;
    const loadRate = () => {
      apiFetch<{ rate?: number }>('/api/rates/usdt-bdt')
        .then((res) => {
          const rate = Number(res?.rate || 0);
          if (active && Number.isFinite(rate) && rate > 0) {
            setUsdtBdtRate(rate);
          }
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
  const bdtEquivalent = totalEquity * usdtBdtRate;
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

  const volumeSeries = useMemo(() => {
    const nowMs = Date.now();
    const durationMs =
      chartRange === '24H' ? 24 * 60 * 60 * 1000 : chartRange === '7D' ? 7 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
    const bucketMs = chartRange === '30D' ? 6 * 60 * 60 * 1000 : 60 * 60 * 1000;
    const startTime = nowMs - durationMs;
    const points = Array.from({ length: durationMs / bucketMs }, (_, index) => ({
      key: String(startTime + index * bucketMs),
      volume: 0,
      tradeCount: 0,
    }));
    if (points.length === 0) {
      const emptyLabel = new Date(nowMs).toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
      return {
        points,
        total: 0,
        max: 0,
        tradeCount: 0,
        axisMax: 1,
        startLabel: emptyLabel,
        middleLabel: emptyLabel,
        endLabel: emptyLabel,
      };
    }

    let tradeCount = 0;

    for (const trade of trades) {
      const executed =
        trade.order_mode === 'POSITION'
          ? trade.status === 'OPEN' || trade.status === 'SETTLED'
          : trade.status === 'SETTLED';
      if (!executed) continue;

      const timestamp = Date.parse(trade.created_at);
      const amount = Number(trade.amount_usd || 0);
      if (
        !Number.isFinite(timestamp) ||
        !Number.isFinite(amount) ||
        amount <= 0 ||
        timestamp < startTime ||
        timestamp > nowMs
      ) continue;

      const pointIndex = Math.min(points.length - 1, Math.floor((timestamp - startTime) / bucketMs));
      const notional = amount * (trade.order_mode === 'POSITION' ? 5 : 1);
      points[pointIndex].volume += notional;
      points[pointIndex].tradeCount += 1;
      tradeCount += 1;
    }

    const total = points.reduce((sum, point) => sum + point.volume, 0);
    const max = points.reduce((largest, point) => Math.max(largest, point.volume), 0);
    const scale = max > 0 ? 10 ** Math.floor(Math.log10(max / 4)) : 1;
    const tickStep = max > 0 ? Math.ceil(max / 4 / scale) * scale : 1;
    const dateLabel = (timestamp: number) =>
      chartRange === '24H'
        ? new Date(timestamp).toLocaleTimeString('en-US', { hour: 'numeric' })
        : new Date(timestamp).toLocaleDateString('en-US', { month: 'short', day: '2-digit' });
    return {
      points,
      total,
      max,
      tradeCount,
      axisMax: tickStep * 4,
      startLabel: dateLabel(startTime),
      middleLabel: dateLabel(startTime + durationMs / 2),
      endLabel: dateLabel(nowMs),
    };
  }, [chartRange, trades]);

  const allocationItems = useMemo(() => {
    const stakingTotal = Math.max(0, activeStakedPrincipal + Number(user.profit_balance || 0));
    const items = [
      { key: 'main', label: 'Main USDT', amount: Math.max(0, user.main_balance), barClass: 'bg-[#F0B90B]' },
      { key: 'spot', label: 'Spot Assets', amount: Math.max(0, portfolioValue + escrowedLimitSellValue), barClass: 'bg-sky-500' },
      {
        key: 'profit',
        label: activeStakedPrincipal > 0 ? 'Staking & Profit' : 'Staking Profit',
        amount: stakingTotal,
        barClass: 'bg-[#3FE397]',
      },
      { key: 'other', label: 'Escrow & Claimable', amount: Math.max(0, user.locked_balance + user.claimable_balance + openPositionEquity), barClass: 'bg-[#4A4D55]' },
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
    } else if (marketWatchFilter === 'VOL') {
      list.sort((a, b) => Number(b.turnover_24h || 0) - Number(a.turnover_24h || 0));
    }
    return list.slice(0, 10);
  }, [markets, marketWatchFilter]);

  const mobileMarkets = useMemo(() => {
    const list = [...markets];
    if (mobileMarketTab === 'GAINERS') {
      list.sort((a, b) => b.change_24h_pct - a.change_24h_pct);
    } else if (mobileMarketTab === 'LOSERS') {
      list.sort((a, b) => a.change_24h_pct - b.change_24h_pct);
    } else if (mobileMarketTab === 'VOL') {
      list.sort((a, b) => Number(b.turnover_24h || 0) - Number(a.turnover_24h || 0));
    }
    return showAllMobileMarkets ? list : list.slice(0, 10);
  }, [markets, mobileMarketTab, showAllMobileMarkets]);

  const maskBalance = (text: string) => (hideBalance ? '••••••' : text);

  return (
    <>
      {/* MOBILE RESPONSIVE CRYPTO WALLET HOME (< 1024px) */}
      <div className="lg:hidden flex flex-col w-full gap-4">
        {/* Available Balance Hero Card */}
        <section className="relative overflow-hidden rounded-2xl border border-[#F0B90B]/25 bg-gradient-to-br from-[#1a1508] via-[#0d0d0d] to-[#0d0d0d] px-4 pb-3.5 pt-3.5 shadow-[0_14px_34px_-20px_rgba(240,185,11,0.55)]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-16 h-44 w-44 rounded-full bg-[#F0B90B]/20 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-10 h-40 w-40 rounded-full bg-[#00C77E]/10 blur-3xl"
          />

          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] leading-none text-[#F0B90B]" aria-hidden="true">
                  account_balance_wallet
                </span>
                <span className="truncate text-[11px] font-bold uppercase tracking-[0.14em] text-[#D3C5AC]">
                  Available Balance
                </span>
                <button
                  type="button"
                  onClick={() => setHideBalance((v) => !v)}
                  aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                  className="flex items-center justify-center p-0.5 text-[#9B8F79] transition-colors hover:text-primary"
                >
                  <span className="material-symbols-outlined text-[16px]">
                    {hideBalance ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('funding')}
                className="flex shrink-0 items-center gap-0.5 rounded-full border border-white/[0.08] bg-black/30 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#D3C5AC] transition-colors hover:border-[#F0B90B]/40 hover:text-primary"
              >
                <span>Wallet</span>
                <span className="material-symbols-outlined text-[13px] leading-none">chevron_right</span>
              </button>
            </div>

            <div className="mt-1.5 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-end gap-2">
                  <span className="min-w-0 truncate text-[34px] font-bold leading-[40px] tracking-[-0.02em] text-[#F8FAFC] font-mono-tabular">
                    {maskBalance(`$${formatUsd(user.main_balance)}`)}
                  </span>
                  <span className="pb-1.5 text-[12px] font-medium text-[#9B8F79]">USDT</span>
                </div>

                <div className="mt-0.5 flex items-center gap-1 text-[12px] leading-[16px]">
                  <span className="text-[#9B8F79]">≈</span>
                  <span className="font-semibold font-mono-tabular text-[#D3C5AC]">
                    {hideBalance
                      ? '••••'
                      : `${(user.main_balance * usdtBdtRate).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })} BDT`}
                  </span>
                </div>
              </div>

              <div className="shrink-0 pb-0.5 text-right">
                <div className="text-[10px] uppercase tracking-wider text-[#9B8F79]">Today&apos;s PnL</div>
                <div
                  className={`mt-0.5 text-[15px] font-bold leading-[18px] font-mono-tabular ${
                    todayPnl >= 0 ? 'text-secondary' : 'text-error'
                  }`}
                >
                  {hideBalance ? '••••' : formatSignedUsd(todayPnl)}
                </div>
                <div className="mt-1 flex justify-end">
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold font-mono-tabular ${
                      todayPnlPct >= 0
                        ? 'bg-[#3FE397]/10 text-secondary'
                        : 'bg-[#ff3b3b]/10 text-error'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[11px] leading-none">
                      {todayPnlPct >= 0 ? 'arrow_drop_up' : 'arrow_drop_down'}
                    </span>
                    {hideBalance
                      ? '••'
                      : `${todayPnlPct >= 0 ? '+' : ''}${todayPnlPct.toFixed(2)}%`}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-black/25 px-3 py-2">
              <div className="flex min-w-0 items-center gap-1 text-[10px] uppercase tracking-wider text-[#9B8F79]">
                <span className="material-symbols-outlined text-[12px] leading-none">pie_chart</span>
                <span className="truncate">Total Portfolio</span>
              </div>
              <div className="shrink-0 text-[14px] font-bold font-mono-tabular text-[#E2E2EA]">
                {maskBalance(`$${formatUsd(totalEquity)}`)}
              </div>
            </div>
          </div>
        </section>

        {/* Quick Actions Grid (8 Services) */}
        <div className="grid grid-cols-4 gap-y-3 gap-x-1 px-1">
          {(
            [
              { label: 'Deposit', icon: 'download', tab: 'funding', arg: 'DEPOSIT', iconClass: 'text-secondary' },
              { label: 'Send', icon: 'send', tab: 'funding', arg: 'SEND', iconClass: 'text-primary' },
              { label: 'Withdraw', icon: 'upload', tab: 'funding', arg: 'WITHDRAW', iconClass: 'text-[#ff3b3b]' },
              { label: 'P2P', icon: 'swap_horiz', tab: 'p2p', iconClass: 'text-on-surface' },
              { label: 'Spot', icon: 'candlestick_chart', tab: 'spot', iconClass: 'text-on-surface' },
              { label: 'Earn', icon: 'savings', tab: 'staking', iconClass: 'text-secondary' },
              { label: 'Jackpot', icon: 'casino', tab: 'rewards', iconClass: 'text-primary-container', dot: true },
              { label: 'Referral', icon: 'group_add', tab: 'referrals', iconClass: 'text-on-surface' },
            ] as Array<{
              label: string;
              icon: string;
              tab: string;
              arg?: string;
              iconClass: string;
              dot?: boolean;
            }>
          ).map((act) => (
            <button
              key={act.label}
              type="button"
              onClick={() => onNavigate(act.tab, act.arg)}
              className="flex flex-col items-center gap-2 group focus:outline-none"
            >
              <div
                className={`relative flex items-center justify-center ${act.iconClass} group-hover:scale-105 transition-transform active:scale-95`}
              >
                {act.label === 'Spot' ? (
                  <svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none">
                    <line x1="6" y1="2.5" x2="6" y2="21.5" stroke="#3FE397" strokeWidth="1.7" />
                    <rect x="2.8" y="6.5" width="6.4" height="10" rx="1" fill="#3FE397" />
                    <line x1="18" y1="2.5" x2="18" y2="21.5" stroke="#ff3b3b" strokeWidth="1.7" />
                    <rect x="14.8" y="9" width="6.4" height="10" rx="1" fill="#ff3b3b" />
                  </svg>
                ) : act.label === 'P2P' ? (
                  <svg aria-hidden="true" width="38" height="38" viewBox="0 0 24 24" fill="none">
                    <path d="M3 8h15" stroke="#3FE397" strokeWidth="2.2" strokeLinecap="round" />
                    <path d="M14 4l4 4-4 4" stroke="#3FE397" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M21 16H6" stroke="#ff3b3b" strokeWidth="2.2" strokeLinecap="round" />
                    <path d="M10 12l-4 4 4 4" stroke="#ff3b3b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <span className="material-symbols-outlined text-[38px] leading-none">{act.icon}</span>
                )}
                {act.dot && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-primary animate-pulse" />
                )}
              </div>
              <span className="text-[11px] leading-[14px] text-on-surface font-medium">{act.label}</span>
            </button>
          ))}
        </div>

        {/* Campaign / Feature Banner */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('rewards')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate('rewards');
            }
          }}
          className="relative overflow-hidden rounded-xl bg-gradient-to-r from-[#F0B90B]/12 via-surface-container to-surface-container border border-[#F0B90B]/25 px-3.5 py-2.5 shadow-sm cursor-pointer active:scale-[0.99] transition-all"
        >
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-[#F0B90B]/15 border border-[#F0B90B]/25 flex items-center justify-center shrink-0 text-primary">
                <span className="material-symbols-outlined text-[24px] leading-none">workspace_premium</span>
              </div>
              <div className="min-w-0 flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-[15px] leading-[20px] text-on-surface font-bold truncate">
                    Lucky Jackpot Draw
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#F0B90B]/20 text-primary text-[10px] leading-none uppercase font-bold tracking-wider shrink-0">
                    Live
                  </span>
                </div>
                <span className="text-[12px] leading-[16px] text-on-surface-variant truncate">
                  {liveJackpotPool
                    ? `Win rewards up to ${formatUsd(liveJackpotPool, 0)} USDT`
                    : 'Join live provably fair prize draws'}
                </span>
              </div>
            </div>
            <span className="px-3.5 py-1.5 rounded-full bg-primary-container text-on-primary text-[11px] leading-[14px] font-semibold shrink-0 shadow-sm">
              Join
            </span>
          </div>
        </div>

        {/* Market Watchlist Header & Tabs */}
        <section className="flex flex-col gap-2 pt-1">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4 overflow-x-auto no-scrollbar min-w-0">
              {(
                [
                  { key: 'HOT', label: 'Hot' },
                  { key: 'GAINERS', label: 'Gainers' },
                  { key: 'LOSERS', label: 'Losers' },
                  { key: 'VOL', label: '24h Vol' },
                ] as const
              ).map((tab) => {
                const active = mobileMarketTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setMobileMarketTab(tab.key)}
                    className={`relative shrink-0 pb-1 text-[12px] leading-[16px] transition-colors ${
                      active
                        ? 'font-semibold text-primary'
                        : 'font-medium text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span className="absolute left-0 right-0 -bottom-0.5 h-0.5 rounded-full bg-primary" />
                    )}
                  </button>
                );
              })}
            </div>

            {markets.length > 10 && (
              <button
                type="button"
                onClick={() => setShowAllMobileMarkets((v) => !v)}
                className="text-on-surface-variant hover:text-primary flex items-center gap-0.5 transition-colors shrink-0"
              >
                <span className="text-[11px] leading-[14px] font-medium">
                  {showAllMobileMarkets ? 'Show Less' : 'View All'}
                </span>
                <span
                  className={`material-symbols-outlined text-[14px] transition-transform ${
                    showAllMobileMarkets ? 'rotate-90' : ''
                  }`}
                >
                  arrow_forward
                </span>
              </button>
            )}
          </div>

          {/* Watchlist Rows (flat) */}
          <div className="flex flex-col">
            {mobileMarkets.map((m) => {
              const pDec = getPriceDecimals(m.current_price);
              const isUp = m.change_24h_pct >= 0;
              return (
                <button
                  key={`mob-mkt-${m.symbol}`}
                  type="button"
                  onClick={() => onNavigate('spot', m.symbol)}
                  className="w-full flex items-center justify-between py-3 border-b border-white/[0.06] last:border-b-0 transition-opacity text-left active:opacity-80"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <CryptoIcon symbol={m.base_asset} className="w-9 h-9 shrink-0" />
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-baseline gap-1">
                        <span className="text-[16px] leading-[22px] text-on-surface font-bold">
                          {m.base_asset}
                        </span>
                        <span className="text-[12px] leading-[16px] text-on-surface-variant">/ USDT</span>
                      </div>
                      <span className="text-[12px] leading-[16px] text-on-surface-variant truncate">
                        {m.name || m.symbol}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="flex flex-col items-end">
                      <span className="text-[16px] leading-[22px] text-on-surface font-semibold tracking-tight font-mono-tabular">
                        ${formatUsd(m.current_price, pDec)}
                      </span>
                      <span className="text-[12px] leading-[16px] text-on-surface-variant font-mono-tabular">
                        {formatCompactVolume(m.turnover_24h)}
                      </span>
                    </div>
                    <div
                      className={`min-w-[70px] text-right text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                        isUp ? 'text-secondary' : 'text-error'
                      }`}
                    >
                      {isUp ? '+' : ''}
                      {m.change_24h_pct.toFixed(2)}%
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* REDESIGNED DESKTOP OVERVIEW (>= 1024px): 3-COLUMN (3 / 6 / 3) INSTITUTIONAL COMMAND WORKSPACE */}
      <div className="hidden lg:block space-y-5">
        {/* Top Command Header */}
        <header className="flex items-center justify-between gap-6 pb-4 border-b border-[#262626]">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#E2E2EA]">Portfolio Overview</h1>
            <div className="text-xs text-[#9B8F79] mt-1 flex items-center gap-2 flex-wrap">
              <span>
                UID <span className="font-mono-tabular font-semibold text-[#D3C5AC]">{accountId}</span>
              </span>
              <button
                type="button"
                onClick={handleCopyId}
                aria-label="Copy Account ID"
                title="Copy Account ID"
                className="inline-flex items-center text-[#9B8F79] hover:text-[#F0B90B] transition-colors"
              >
                {copiedId ? <Check className="w-3.5 h-3.5 text-[#3FE397]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <span aria-hidden="true">·</span>
              <span className="truncate">{user.email}</span>
              {countryShortCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span title={user.country} className="font-mono-tabular font-medium text-[#D3C5AC]">
                    {countryShortCode}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              {isVerified ? (
                <span className="inline-flex items-center gap-1 font-semibold text-[#3FE397] whitespace-nowrap">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Verified</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('profile')}
                  title="Complete account verification in Profile & KYC"
                  className="inline-flex items-center gap-1 font-semibold text-[#F0B90B] hover:underline transition-colors whitespace-nowrap"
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
              onClick={() => onNavigate('funding')}
              className="h-9 px-4 text-xs font-medium border border-[#262626] bg-[#0a0a0a] hover:bg-[#171717] text-[#E2E2EA] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Deposit &amp; Withdraw
            </button>
            <button
              type="button"
              onClick={() => onNavigate('spot')}
              className="h-9 px-4 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
            >
              <span>Trade Spot</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {claimMessage && (
          <div className="border border-[#3FE397]/30 bg-[#3FE397]/12 text-[#3FE397] text-xs px-4 py-3 rounded-xl flex items-center justify-between">
            <span>{claimMessage}</span>
            <button onClick={() => setClaimMessage(null)} className="text-[#E2E2EA] font-semibold hover:underline">
              Dismiss
            </button>
          </div>
        )}

        {/* 3-COLUMN ASYMMETRIC COMMAND WORKSPACE (3 / 6 / 3) */}
        <div className="grid grid-cols-12 gap-5 items-stretch">
          {/* LEFT RAIL (3 COLS): TOTAL EQUITY VAULT + QUICK ACTIONS + CUSTODY BALANCES */}
          <aside className="col-span-3 flex flex-col gap-4">
            {/* Equity Summary + 2x2 Quick Actions */}
            <section className="rounded-xl bg-[#0a0a0a] border border-[#262626] p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium text-[#9B8F79]">Estimated Total Equity</span>
                  <button
                    type="button"
                    onClick={() => setHideBalance((v) => !v)}
                    aria-label={hideBalance ? 'Show balances' : 'Hide balances'}
                    title={hideBalance ? 'Show balances' : 'Hide balances'}
                    className="p-1 rounded-md text-[#9B8F79] hover:text-[#F0B90B] hover:bg-[#171717] transition-colors cursor-pointer"
                  >
                    {hideBalance ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <div className="text-3xl font-bold tracking-tight font-mono-tabular leading-tight text-[#E2E2EA]">
                  {maskBalance(`$${formatUsd(totalEquity)}`)}
                  <span className="ml-1.5 text-sm font-semibold text-[#9B8F79]">USDT</span>
                </div>
                {!hideBalance && countryShortCode && countryShortCode !== 'USD' && (
                  <div className="text-xs font-mono-tabular text-[#9B8F79]">
                    ≈{' '}
                    {formatFiatAmount(
                      totalEquity *
                        (countryShortCode === 'BDT'
                          ? usdtBdtRate
                          : getCurrencyMeta(countryShortCode).referenceRatePerUsdt),
                      countryShortCode
                    )}{' '}
                    {countryShortCode}
                  </div>
                )}
                <div className="pt-1 flex items-center gap-1.5 text-xs">
                  <span className="text-[#9B8F79]">24H PnL</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold font-mono-tabular ${
                      todayPnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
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

              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#262626]">
                <button
                  type="button"
                  onClick={() => onNavigate('funding')}
                  className="h-9 px-3 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold transition-colors whitespace-nowrap"
                >
                  Deposit
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('funding')}
                  className="h-9 px-3 rounded-lg bg-[#171717] hover:bg-[#262626] border border-[#262626] text-[#E2E2EA] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Withdraw
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('p2p')}
                  className="h-9 px-3 rounded-lg bg-[#171717] hover:bg-[#262626] border border-[#262626] text-[#E2E2EA] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  P2P Escrow
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('spot')}
                  className="h-9 px-3 rounded-lg bg-[#171717] hover:bg-[#262626] border border-[#262626] text-[#E2E2EA] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  Spot Trade
                </button>
              </div>
            </section>

            {/* Custody Wallets Breakdown */}
            <section className="rounded-xl border border-[#262626] bg-[#0a0a0a] overflow-hidden flex-1 flex flex-col">
              <div className="px-4 py-3 border-b border-[#262626] flex items-center justify-between gap-2 bg-[#0d0d0d]">
                <h2 className="text-xs font-bold text-[#E2E2EA]">Custody Wallets</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('funding')}
                  className="text-xs font-semibold text-[#F0B90B] hover:underline whitespace-nowrap"
                >
                  Manage →
                </button>
              </div>

              <div className="divide-y divide-[#262626]">
                {/* Main Balance */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CryptoIcon symbol="USDT" size="xs" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#E2E2EA] truncate">Main (USDT)</div>
                      <div className="text-xs text-[#9B8F79] truncate">Spot &amp; P2P liquidity</div>
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#E2E2EA] shrink-0">
                    {maskBalance(`$${formatUsd(user.main_balance)}`)}
                  </div>
                </div>

                {/* Staking & Profit */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E2E2EA] truncate">
                      {activeStakedPrincipal > 0 ? 'Staking & Profit' : 'Profit Balance'}
                    </div>
                    <div className="text-xs text-[#9B8F79] truncate">
                      {activeStakedPrincipal > 0
                        ? `$${formatUsd(activeStakedPrincipal)} staked`
                        : 'Daily staking yield'}
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#3FE397] shrink-0">
                    {maskBalance(`$${formatUsd(activeStakedPrincipal + Number(user.profit_balance || 0))}`)}
                  </div>
                </div>

                {/* Spot Holdings Value */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E2E2EA] truncate">Spot Holdings</div>
                    <div className="text-xs text-[#9B8F79] truncate">
                      {holdings.length} active asset{holdings.length === 1 ? '' : 's'}
                    </div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#E2E2EA] shrink-0">
                    {maskBalance(`$${formatUsd(portfolioValue + escrowedLimitSellValue)}`)}
                  </div>
                </div>

                {/* Claimable Wallet */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E2E2EA] truncate">Claimable Wallet</div>
                    <div className="text-xs text-[#9B8F79] truncate">Yield &amp; referral payouts</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold font-mono-tabular text-[#E2E2EA]">
                      {maskBalance(`$${formatUsd(user.claimable_balance)}`)}
                    </span>
                    <button
                      type="button"
                      onClick={handleClaim}
                      disabled={claiming || user.claimable_balance <= 0}
                      className="h-6 px-2 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:bg-[#171717] disabled:text-[#9B8F79] text-[#000000] text-xs font-bold rounded transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <ArrowDownToLine className="w-3 h-3" />
                      <span>{claiming ? '...' : 'Claim'}</span>
                    </button>
                  </div>
                </div>

                {/* Escrow & Hold */}
                <div className="px-4 py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#E2E2EA] truncate">Escrow Hold</div>
                    <div className="text-xs text-[#9B8F79] truncate">Pending P2P / withdraw</div>
                  </div>
                  <div className="text-sm font-bold font-mono-tabular text-[#D3C5AC] shrink-0">
                    {maskBalance(`$${formatUsd(user.locked_balance)}`)}
                  </div>
                </div>
              </div>

              {/* Allocation Bar Footer */}
              <div className="px-4 py-3 bg-[#0d0d0d] border-t border-[#262626] space-y-2">
                <div className="h-1.5 w-full rounded-full bg-[#262626] overflow-hidden flex">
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
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                  {allocationItems.map((it) => (
                    <div key={it.key} className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1 text-[#9B8F79] truncate">
                        <span className={`w-2 h-1.5 rounded-xs shrink-0 ${it.barClass}`} />
                        <span className="truncate">{it.label}</span>
                      </span>
                      <span className="font-mono-tabular font-semibold text-[#E2E2EA] shrink-0">
                        {it.pct.toFixed(0)}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </aside>

          {/* CENTER STAGE (6 COLS): INTERACTIVE EQUITY TRAJECTORY + TABBED HOLDINGS & POSITIONS */}
          <div className="col-span-6 flex flex-col gap-4 min-w-0">
            {/* Equity Trajectory Chart Card */}
            <section className="rounded-xl bg-[#0a0a0a] border border-[#262626] p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div role="tablist" aria-label="Portfolio chart" className="flex items-center gap-1 p-1 bg-[#0d0d0d] border border-[#262626] rounded-lg">
                  {([
                    { key: 'EQUITY', label: 'Equity Trajectory' },
                    { key: 'VOLUME', label: 'Volume' },
                  ] as const).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={chartView === tab.key}
                      onClick={() => {
                        setChartView(tab.key);
                        setHoverPointIdx(null);
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        chartView === tab.key
                          ? 'bg-[#171717] text-[#F0B90B]'
                          : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#0d0d0d] border border-[#262626] rounded-lg shrink-0">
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
                          ? 'bg-[#F0B90B] text-[#000000] font-bold'
                          : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                      }`}
                    >
                      {range}
                    </button>
                  ))}
                </div>
              </div>
              <div className="text-xs font-mono-tabular text-[#9B8F79]">
                {chartView === 'EQUITY' ? (
                  <>
                    {chartRange} Change{' '}
                    <strong className={chartSeries.periodDelta >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}>
                      {hideBalance
                        ? '••••'
                        : `${formatSignedUsd(chartSeries.periodDelta)} (${chartSeries.periodDelta >= 0 ? '+' : ''}${chartSeries.periodPct.toFixed(1)}%)`}
                    </strong>
                  </>
                ) : (
                  <>
                    Trade volume · {hideBalance ? '••••' : `$${formatUsd(volumeSeries.total)} USDT`} ·{' '}
                    {volumeSeries.tradeCount} trades in the latest 50 records
                  </>
                )}
              </div>

              {/* Interactive Equity and Volume Charts */}
              <div ref={chartWrapRef} className="w-full min-w-0">
              {chartView === 'EQUITY' ? (() => {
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
                const strokeColor = chartSeries.periodDelta >= 0 ? '#3FE397' : '#ff3b3b';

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
                  <div className="relative space-y-1.5">
                      {hoveredPt && (
                        <div
                          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-md bg-[#171717] border border-[#262626] text-[#E2E2EA] px-2.5 py-1 text-xs font-mono-tabular shadow-md whitespace-nowrap"
                          style={{
                            left: `${Math.min(Math.max((hoveredPt.x / w) * 100, 12), 82)}%`,
                          }}
                        >
                          <span className="text-[#9B8F79] mr-1.5">{hoveredPt.label}</span>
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
                              stroke={i === yTicks.length - 1 ? '#262626' : '#171717'}
                              strokeDasharray={i === yTicks.length - 1 ? undefined : '3 3'}
                              strokeWidth="1"
                            />
                            <text
                              x={w}
                              y={tk.y + 3}
                              textAnchor="end"
                              className="fill-[#9B8F79] text-xs font-mono-tabular"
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
                            stroke="#9B8F79"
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
                            stroke="#0a0a0a"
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

                    <div
                      className="flex items-center justify-between text-xs font-mono-tabular text-[#9B8F79]"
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
              })() : (() => {
                const w = Math.max(320, chartWidth);
                const h = 224;
                const padLeft = 58;
                const padRight = 8;
                const padTop = 10;
                const padBottom = 30;
                const plotWidth = w - padLeft - padRight;
                const plotHeight = h - padTop - padBottom;
                const step = plotWidth / volumeSeries.points.length;
                const barWidth = Math.max(1, Math.min(8, step * 0.72));
                const tickValues = Array.from({ length: 5 }, (_, index) =>
                  (volumeSeries.axisMax / 4) * index,
                );
                const formatVolumeTick = (value: number) =>
                  value >= 1000 ? `$${(value / 1000).toFixed(1)}k` : `$${value.toFixed(value < 10 ? 1 : 0)}`;

                return (
                  <div>
                    <svg
                      viewBox={`0 0 ${w} ${h}`}
                      width={w}
                      height={h}
                      className="w-full h-[224px] block"
                      role="img"
                      aria-label="Trading volume over selected time range"
                    >
                      {tickValues.map((value, index) => {
                        const y = padTop + plotHeight * (1 - index / 4);
                        return (
                          <g key={index}>
                            <line
                              x1={padLeft}
                              y1={y}
                              x2={w - padRight}
                              y2={y}
                              stroke="#2e2e2e"
                              strokeDasharray="4 4"
                              strokeWidth="1"
                            />
                            <text
                              x={padLeft - 8}
                              y={y + 4}
                              textAnchor="end"
                              className="fill-[#9B8F79] text-[11px] font-mono-tabular"
                            >
                              {hideBalance ? '•••' : formatVolumeTick(value)}
                            </text>
                          </g>
                        );
                      })}
                      {volumeSeries.points.map((point, index) => {
                        const barHeight = hideBalance
                          ? 0
                          : (point.volume / Math.max(volumeSeries.axisMax, 1e-9)) * plotHeight;
                        const x = padLeft + index * step + (step - barWidth) / 2;
                        const y = padTop + plotHeight - barHeight;
                        return (
                          <g key={point.key}>
                            <title>
                              {new Date(Number(point.key)).toLocaleString()} ·{' '}
                              {hideBalance ? 'volume hidden' : `$${formatUsd(point.volume)} USDT`} ·{' '}
                              {point.tradeCount} trades
                            </title>
                            <rect
                              x={x}
                              y={y}
                              width={barWidth}
                              height={Math.max(point.volume > 0 && !hideBalance ? 1 : 0, barHeight)}
                              rx="1"
                              fill="#3B82F6"
                            />
                          </g>
                        );
                      })}
                      {[0, 0.5, 1].map((fraction, index) => {
                        const label = [volumeSeries.startLabel, volumeSeries.middleLabel, volumeSeries.endLabel][index];
                        const x = padLeft + plotWidth * fraction;
                        return (
                          <text
                            key={index}
                            x={x}
                            y={h - 6}
                            textAnchor={index === 0 ? 'start' : index === 2 ? 'end' : 'middle'}
                            className="fill-[#9B8F79] text-[11px] font-mono-tabular"
                          >
                            {label}
                          </text>
                        );
                      })}
                    </svg>
                    <p className="mt-1 text-[10px] text-[#64748B] text-right">
                      {volumeSeries.tradeCount > 0
                        ? `${volumeSeries.tradeCount} trades · latest 50 records`
                        : 'No executed trades in this range'}
                    </p>
                  </div>
                );
              })()}
              </div>

              {/* Performance Strip Footer */}
              <div className="pt-3.5 border-t border-[#262626] grid grid-cols-3 gap-4">
                <div>
                  <div className="text-xs text-[#9B8F79]">Unrealized PnL</div>
                  <div
                    className={`mt-0.5 text-sm font-semibold font-mono-tabular ${
                      unrealizedPnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {hideBalance ? '••••' : formatSignedUsd(unrealizedPnl)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#9B8F79]">Realized Today</div>
                  <div
                    className={`mt-0.5 text-sm font-semibold font-mono-tabular ${
                      cleanRealizedTodayPnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {hideBalance ? '••••' : formatSignedUsd(cleanRealizedTodayPnl)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#9B8F79]">Open Exposure</div>
                  <div className="mt-0.5 text-sm font-semibold font-mono-tabular text-[#E2E2EA]">
                    {hideBalance ? '••••' : `$${formatUsd(totalOpenExposure)}`}
                  </div>
                </div>
              </div>
            </section>

            {/* Tabbed Spot Holdings & 5x Margin Positions */}
            <section className="rounded-xl border border-[#262626] bg-[#0a0a0a] flex-1 flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#000000] border border-[#262626] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setHoldingsTab('HOLDINGS')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      holdingsTab === 'HOLDINGS'
                        ? 'bg-[#171717] text-[#F0B90B]'
                        : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                    }`}
                  >
                    Spot Holdings ({holdings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHoldingsTab('POSITIONS')}
                    className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      holdingsTab === 'POSITIONS'
                        ? 'bg-[#171717] text-[#F0B90B]'
                        : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                    }`}
                  >
                    5x Positions ({openPositions.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigate('spot')}
                  className="text-xs font-semibold text-[#F0B90B] hover:underline whitespace-nowrap shrink-0"
                >
                  Open Terminal →
                </button>
              </div>

              {holdingsTab === 'HOLDINGS' ? (
                holdings.length === 0 ? (
                  <div className="px-6 py-10 flex flex-col items-center justify-center text-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-[#171717] border border-[#262626] flex items-center justify-center text-[#F0B90B]">
                      <Coins className="w-5 h-5" />
                    </div>
                    <div className="space-y-1 max-w-xs">
                      <div className="text-sm font-semibold text-[#E2E2EA]">No active spot coin holdings</div>
                      <div className="text-xs text-[#9B8F79]">
                        Buy BTC, ETH, SOL, or 25+ listed pairs to track live valuation and P&amp;L here.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('spot', 'BTC/USDT')}
                      className="h-9 px-4 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold transition-colors whitespace-nowrap"
                    >
                      Buy First Asset
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                          <th className="py-2.5 px-4">Asset</th>
                          <th className="py-2.5 px-3 text-right">Quantity</th>
                          <th className="py-2.5 px-3 text-right">Entry / Mark</th>
                          <th className="py-2.5 px-3 text-right">Value &amp; PnL</th>
                          <th className="py-2.5 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#262626] text-xs">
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
                              className="hover:bg-[#171717]/70 transition-colors cursor-pointer group"
                            >
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2.5">
                                  <CryptoIcon symbol={h.asset} size="sm" />
                                  <div>
                                    <div className="font-bold text-[#E2E2EA] flex items-center gap-1.5">
                                      <span>{h.asset}</span>
                                      <span
                                        className={`text-xs font-mono-tabular font-semibold ${
                                          changePct >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                                        }`}
                                      >
                                        {changePct >= 0 ? '+' : ''}
                                        {changePct.toFixed(2)}%
                                      </span>
                                    </div>
                                    <div className="text-xs text-[#9B8F79]">{market?.name || sym}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                                {hideBalance ? '••••' : h.quantity.toFixed(getQtyDecimals(mark))}
                              </td>
                              <td className="py-3 px-3 text-right font-mono-tabular whitespace-nowrap">
                                <div className="font-semibold text-[#E2E2EA]">
                                  ${formatUsd(mark, getPriceDecimals(mark))}
                                </div>
                                <div className="text-xs text-[#9B8F79]">
                                  Entry ${formatUsd(h.avg_entry_price, getPriceDecimals(h.avg_entry_price))}
                                </div>
                              </td>
                              <td className="py-3 px-3 text-right font-mono-tabular whitespace-nowrap">
                                <div className="font-bold text-[#E2E2EA]">{maskBalance(`$${formatUsd(val)}`)}</div>
                                <div className={`text-xs font-semibold ${pnlUsd >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
                                  {hideBalance
                                    ? '••••'
                                    : `${formatSignedUsd(pnlUsd)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`}
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F0B90B] group-hover:underline">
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
                  <div className="w-10 h-10 rounded-full bg-[#171717] border border-[#262626] flex items-center justify-center text-[#F0B90B]">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div className="space-y-1 max-w-xs">
                    <div className="text-sm font-semibold text-[#E2E2EA]">No open 5x leverage positions</div>
                    <div className="text-xs text-[#9B8F79]">
                      Switch to 5x Margin mode inside the Spot Terminal to open Long or Short positions.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('spot', 'BTC/USDT')}
                    className="h-9 px-4 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold transition-colors whitespace-nowrap"
                  >
                    Open Margin Terminal
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                        <th className="py-2.5 px-4">Pair &amp; Side</th>
                        <th className="py-2.5 px-3 text-right">Margin</th>
                        <th className="py-2.5 px-3 text-right">Entry / Mark</th>
                        <th className="py-2.5 px-4 text-right">Live PnL</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#262626] text-xs">
                      {openPositions.map((pos) => {
                        const mark = priceBySymbol.get(pos.symbol) ?? pos.entry_price;
                        const pnl = computePositionPnl(pos);
                        const pnlPct = pos.amount_usd > 0 ? (pnl / pos.amount_usd) * 100 : 0;
                        const baseAsset = pos.symbol.split('/')[0] || 'BTC';
                        return (
                          <tr
                            key={pos.id}
                            onClick={() => onNavigate('spot', pos.symbol)}
                            className="hover:bg-[#171717]/70 transition-colors cursor-pointer"
                          >
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <CryptoIcon symbol={baseAsset} size="sm" />
                                <div>
                                  <div className="font-bold text-[#E2E2EA]">{pos.symbol}</div>
                                  <div
                                    className={`text-xs font-semibold ${
                                      pos.side === 'LONG' ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                                    }`}
                                  >
                                    {pos.side} 5x
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#E2E2EA]">
                              {maskBalance(`$${formatUsd(pos.amount_usd)}`)}
                            </td>
                            <td className="py-3 px-3 text-right font-mono-tabular">
                              <div className="font-semibold text-[#E2E2EA]">${formatUsd(mark, getPriceDecimals(mark))}</div>
                              <div className="text-xs text-[#9B8F79]">
                                Entry ${formatUsd(pos.entry_price, getPriceDecimals(pos.entry_price))}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular">
                              <div className={`font-bold ${pnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
                                {hideBalance ? '••••' : formatSignedUsd(pnl)}
                              </div>
                              <div className={`text-xs ${pnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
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
          <aside className="col-span-3 flex flex-col gap-4">
            {/* Live Market Radar */}
            <section className="rounded-xl border border-[#262626] bg-[#0a0a0a] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-[#E2E2EA]">Market Radar</h2>
                <div className="flex items-center gap-0.5 p-0.5 bg-[#000000] border border-[#262626] rounded-md">
                  {(
                    [
                      ['TOP', 'Hot'],
                      ['GAINERS', 'Gainers'],
                      ['LOSERS', 'Losers'],
                      ['VOL', '24h Vol'],
                    ] as [MarketWatchFilter, string][]
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setMarketWatchFilter(key)}
                      className={`px-2 py-0.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                        marketWatchFilter === key
                          ? 'bg-[#171717] text-[#F0B90B]'
                          : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-[#262626]">
                {desktopWatchMarkets.map((m) => {
                  const pDec = getPriceDecimals(m.current_price);
                  return (
                    <button
                      key={m.symbol}
                      type="button"
                      onClick={() => onNavigate('spot', m.symbol)}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#171717] transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <CryptoIcon symbol={m.base_asset} size="xs" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#E2E2EA]">
                            {m.base_asset}
                            <span className="font-normal text-[#9B8F79]">/USDT</span>
                          </div>
                          <div className="text-xs text-[#9B8F79] truncate">{m.name || m.symbol}</div>
                        </div>
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className="text-xs font-bold text-[#E2E2EA]">${formatUsd(m.current_price, pDec)}</div>
                        <div
                          className={`text-xs font-semibold ${
                            m.change_24h_pct >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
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
            <section className="rounded-xl border border-[#262626] bg-[#0a0a0a] overflow-hidden flex-1 flex flex-col">
              <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d]">
                <h2 className="text-xs font-bold text-[#E2E2EA]">Stake &amp; Ecosystem</h2>
              </div>
              <div className="divide-y divide-[#262626] flex-1 flex flex-col justify-between">
                {(
                  [
                    { title: 'Spot Trading', sub: 'Live 25+ pairs & 5x', icon: TrendingUp, tab: 'spot' },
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
                      className="w-full px-4 py-3 text-left hover:bg-[#171717] transition-colors flex items-center justify-between gap-2.5 group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 text-[#F0B90B] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#E2E2EA] truncate">{item.title}</div>
                          <div className="text-xs text-[#9B8F79] truncate">{item.sub}</div>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-[#9B8F79] group-hover:text-[#F0B90B] shrink-0" />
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
