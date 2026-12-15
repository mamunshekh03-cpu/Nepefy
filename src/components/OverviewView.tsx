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
import { positionLiquidationPrice } from '../lib/positionMath';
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

/** Decorative 24h trend line: direction follows the real 24h change. */
const MiniSparkline: React.FC<{ seed: string; up: boolean }> = ({ seed, up }) => {
  const path = useMemo(() => {
    let hash = 0;
    for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 100000;
    const count = 7;
    const segments: string[] = [];
    for (let i = 0; i < count; i += 1) {
      hash = (hash * 1103515245 + 12345) % 2147483647;
      const noise = ((hash % 1000) / 1000 - 0.5) * 9;
      const trend = (i / (count - 1)) * (up ? -16 : 16);
      const x = 2 + (i * 60) / (count - 1);
      const y = Math.min(26, Math.max(2, 14 + trend + noise));
      segments.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    return segments.join(' ');
  }, [seed, up]);

  return (
    <svg aria-hidden="true" viewBox="0 0 64 28" className="h-7 w-16 shrink-0" fill="none">
      <path
        d={path}
        stroke={up ? '#3FE397' : '#ff3b3b'}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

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
  const [copiedRef, setCopiedRef] = useState(false);
  const [utcNowMs, setUtcNowMs] = useState(() => Date.now());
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

  useEffect(() => {
    const t = window.setInterval(() => setUtcNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const accountId = user.uid || user.id;
  const countryShortCode = getCountryShortCode(user.country) || 'USD';
  const isVerified = user.kyc_status === 'VERIFIED' || Boolean(user.verification?.verified);

  const handleCopyId = () => {
    navigator.clipboard?.writeText(accountId).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1600);
  };

  const handleCopyRef = () => {
    navigator.clipboard?.writeText(user.referral_code || accountId).catch(() => {});
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 1600);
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
  const marketBySymbol = new Map<string, MarketPair>();
  markets.forEach((m) => {
    priceByAsset.set(m.base_asset, m.current_price);
    priceBySymbol.set(m.symbol, m.current_price);
    marketByAsset.set(m.base_asset, m);
    marketBySymbol.set(m.symbol, m);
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
  const activeStakingPlans = stakingPositions.filter((p) => p.status === 'ACTIVE').length;
  const openPositionCollateral = openPositions.reduce((acc, t) => acc + Number(t.amount_usd || 0), 0);
  const openPositionsPnl = openPositions.reduce((acc, t) => acc + computePositionPnl(t), 0);

  const nowDate = new Date();
  const startOfTodayMs = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const getSettledTradePnl = (t: SpotTrade): number | null => {
    if (t.status !== 'SETTLED') return null;
    if (t.order_mode === 'POSITION') {
      return Number(t.pnl_usd || 0);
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

  // Daily staking profit credited today. The equity chart and the Staking page
  // both count this, so the account-wide "Today's Profit" / "24h PnL" must too.
  const stakingProfitToday = stakingDailyLogs.reduce((acc, log) => {
    const creditedTs = Date.parse(log.credited_at);
    return Number.isFinite(creditedTs) && creditedTs >= startOfTodayMs ? acc + Number(log.daily_amount || 0) : acc;
  }, 0);

  const rawUnrealizedPnl = holdingsUnrealizedPnl + escrowedLimitSellPnl + openPositionsPnl;
  const roundedUnrealized = Number(rawUnrealizedPnl.toFixed(2));
  const roundedRealizedToday = Number(realizedTodayPnl.toFixed(2));
  const unrealizedPnl = Math.abs(roundedUnrealized) < 0.005 ? 0 : roundedUnrealized;
  const cleanRealizedTodayPnl = Math.abs(roundedRealizedToday) < 0.005 ? 0 : roundedRealizedToday;

  // Portfolio "Live PnL" mirrors the Spot page: mark-to-market gain/loss since
  // purchase (spot holdings + escrowed limit sells + open positions) measured
  // against cost basis, so both pages always agree.
  const livePnlCostBasis =
    holdings.reduce((acc, h) => acc + Number((h.quantity * h.avg_entry_price).toFixed(2)), 0) +
    escrowedLimitSellOrders.reduce((acc, t) => acc + Number(t.quantity || 0) * Number(t.entry_price || 0), 0) +
    openPositionCollateral;
  const livePnl = unrealizedPnl;
  const livePnlPct = livePnlCostBasis > 0 ? (livePnl / livePnlCostBasis) * 100 : 0;

  // "Today's Profit" / "24h PnL" must be the account's change over the last 24h,
  // not the whole unrealized gain since purchase. Open holdings, escrowed limit
  // sells and leveraged positions are therefore marked with each market's 24h
  // price change; realized trades and staking accruals already happened today.
  const ratio24h = (pct?: number): number => {
    const r = Number(pct || 0) / 100;
    return Number.isFinite(r) && r > -1 ? r : 0;
  };
  const valueChange24h = (value: number, pct?: number): number => {
    const r = ratio24h(pct);
    return Number((value * (r / (1 + r))).toFixed(2));
  };

  const holdingsChange24h = holdings.reduce((acc, h) => {
    const livePrice = priceByAsset.get(h.asset) ?? h.avg_entry_price;
    return acc + valueChange24h(h.quantity * livePrice, marketByAsset.get(h.asset)?.change_24h_pct);
  }, 0);

  const escrowedLimitSellChange24h = escrowedLimitSellOrders.reduce((acc, t) => {
    const livePrice = priceBySymbol.get(t.symbol) ?? t.entry_price;
    return acc + valueChange24h(Number(t.quantity || 0) * livePrice, marketBySymbol.get(t.symbol)?.change_24h_pct);
  }, 0);

  const positionsChange24h = openPositions.reduce((acc, t) => {
    if (t.admin_override === 'FORCE_WIN') return acc + Number((t.amount_usd * 0.35).toFixed(2));
    if (t.admin_override === 'FORCE_LOSS') return acc + Number((-t.amount_usd * 0.45).toFixed(2));
    const r = ratio24h(marketBySymbol.get(t.symbol)?.change_24h_pct);
    const directional = t.side === 'LONG' ? r : -r;
    return acc + Number(Math.max(-t.amount_usd, t.amount_usd * directional * 5).toFixed(2));
  }, 0);

  const rawTodayPnl = Number(
    (
      holdingsChange24h +
      escrowedLimitSellChange24h +
      positionsChange24h +
      cleanRealizedTodayPnl +
      stakingProfitToday
    ).toFixed(2)
  );
  const todayPnl = Math.abs(rawTodayPnl) < 0.005 ? 0 : rawTodayPnl;

  // The "Active Investments" card reports only the profit produced by live
  // investments — today's staking accrual plus open leveraged positions. Spot
  // trading gains/losses and idle holdings are intentionally excluded here so
  // the card matches the "Active Plans / Open Positions" it sits next to.
  const rawActiveInvestmentPnl = Number((stakingProfitToday + positionsChange24h).toFixed(2));
  const activeInvestmentPnl = Math.abs(rawActiveInvestmentPnl) < 0.005 ? 0 : rawActiveInvestmentPnl;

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
        label: activeStakedPrincipal > 0 ? 'Stake & Profit' : 'Stake Profit',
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

  const activeStakingPositions = stakingPositions.filter((p) => p.status === 'ACTIVE');
  const recentActivity = [...ledger]
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
    .slice(0, 4);
  const referralEarned = ledger
    .filter((e) => {
      const t = e.tx_type.toUpperCase();
      return t === 'REFERRAL_BONUS' || t === 'REFERRAL_MILESTONE';
    })
    .reduce((s, e) => s + Math.max(0, Number(e.amount || 0)), 0);
  const btcPriceNow = marketByAsset.get('BTC')?.current_price || 0;
  const btcEquivalent = btcPriceNow > 0 ? totalEquity / btcPriceNow : 0;
  const nextPayoutPosition = [...activeStakingPositions]
    .filter((p) => Number.isFinite(Date.parse(p.next_payout_at)))
    .sort((a, b) => Date.parse(a.next_payout_at) - Date.parse(b.next_payout_at))[0];
  const formatCountdown = (iso?: string): string => {
    if (!iso) return '—';
    const diff = Date.parse(iso) - utcNowMs;
    if (!Number.isFinite(diff) || diff <= 0) return 'Due now';
    const h = Math.floor(diff / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    const s = Math.floor((diff % 60000) / 1000);
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  };
  const recentActivityLabel = (txType: string): string => {
    const upper = txType.toUpperCase();
    if (upper === 'WITHDRAW_HOLD') return 'Withdraw USDT';
    if (upper === 'SEND_OUT') return 'Send USDT';
    if (upper === 'SEND_IN') return 'Received USDT';
    return txType
      .split('_')
      .filter(Boolean)
      .map((w) => (w.toUpperCase() === 'P2P' ? 'P2P' : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
      .join(' ');
  };
  const utcClock = new Date(utcNowMs).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'UTC',
  });

  return (
    <>
      {/* MOBILE RESPONSIVE CRYPTO WALLET HOME (< 1024px) */}
      <div className="lg:hidden flex flex-col w-full gap-4">
        {/* Total Balance summary card */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[14px] leading-[20px] font-semibold text-on-surface-variant">Total Portfolio Balance</span>
                <button
                  type="button"
                  onClick={() => setHideBalance((v) => !v)}
                  aria-label={hideBalance ? 'Show balances' : 'Hide balances'}
                  title={hideBalance ? 'Show balances' : 'Hide balances'}
                  className="p-1 rounded-md text-on-surface-variant hover:text-[#F0B90B] hover:bg-[#171717] transition-colors cursor-pointer"
                >
                  {hideBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="flex items-baseline gap-2.5 mt-2">
                <span className="text-[32px] leading-[40px] font-bold tracking-tight text-on-surface font-mono-tabular">
                  {maskBalance(`$${formatUsd(totalEquity)}`)}
                </span>
                <span className="text-[14px] leading-[20px] font-semibold text-on-surface-variant">USDT</span>
              </div>
              <div className="flex items-center gap-3 flex-wrap mt-2">
                {btcEquivalent > 0 && (
                  <span className="text-[12px] leading-[16px] text-on-surface-variant font-mono-tabular">
                    ≈ {hideBalance ? '••••••' : `${btcEquivalent.toFixed(6)} BTC`}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                    todayPnl >= 0 ? 'bg-[#3FE397]/10 text-[#3FE397]' : 'bg-[#ff3b3b]/10 text-[#ff3b3b]'
                  }`}
                >
                  {todayPnl >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                  {hideBalance
                    ? '••••'
                    : `${formatSignedUsd(todayPnl)} (${todayPnlPct >= 0 ? '+' : ''}${todayPnlPct.toFixed(2)}%) 24h`}
                </span>
              </div>
              {!hideBalance && countryShortCode && countryShortCode !== 'USD' && (
                <div className="text-[12px] leading-[16px] font-mono-tabular text-on-surface-variant mt-1.5">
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
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/[0.08] shrink-0">
              <span className="material-symbols-outlined text-[16px] text-[#F0B90B]">account_balance_wallet</span>
              <span className="text-[11px] leading-[14px] font-semibold text-on-surface whitespace-nowrap">Spot + Earn</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mt-4 py-3 px-3 rounded-xl bg-[#111111] border border-white/[0.06]">
            <div className="min-w-0">
              <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant truncate">Main Balance</div>
              <div className="text-[14px] leading-[20px] font-semibold text-on-surface font-mono-tabular mt-0.5 truncate">
                {maskBalance(`$${formatUsd(user.main_balance)}`)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant truncate">Earn &amp; Vaults</div>
              <div className="text-[14px] leading-[20px] font-semibold text-[#3FE397] font-mono-tabular mt-0.5 truncate">
                {maskBalance(`$${formatUsd(activeStakedPrincipal + Number(user.profit_balance || 0))}`)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant truncate">Escrow Hold</div>
              <div className="text-[14px] leading-[20px] font-semibold text-[#F0B90B] font-mono-tabular mt-0.5 truncate">
                {maskBalance(`$${formatUsd(user.locked_balance)}`)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 mt-4">
            <button
              type="button"
              onClick={() => onNavigate('funding', 'DEPOSIT')}
              className="h-11 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-[13px] font-bold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
            >
              <ArrowDownToLine className="w-4 h-4 shrink-0" />
              Deposit
            </button>
            <button
              type="button"
              onClick={() => onNavigate('funding', 'WITHDRAW')}
              className="h-11 rounded-lg bg-[#171717] hover:bg-[#262626] border border-white/[0.08] text-on-surface text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
            >
              <ArrowUpRight className="w-4 h-4 shrink-0" />
              Withdraw
            </button>
            <button
              type="button"
              onClick={() => onNavigate('p2p')}
              className="h-11 rounded-lg bg-[#171717] hover:bg-[#262626] border border-white/[0.08] text-on-surface text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
            >
              <ArrowLeftRight className="w-4 h-4 shrink-0" />
              P2P Escrow
            </button>
            <button
              type="button"
              onClick={() => onNavigate('spot')}
              className="h-11 rounded-lg bg-[#171717] hover:bg-[#262626] border border-white/[0.08] text-on-surface text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
            >
              <TrendingUp className="w-4 h-4 shrink-0" />
              Spot Trade
            </button>
          </div>
        </section>

        {/* Quick services */}
        <section>
          <h2 className="mb-3 text-[18px] leading-[24px] font-semibold text-on-surface">Quick Services</h2>
          <div className="grid grid-cols-4 gap-3">
            {(
              [
                { label: 'Staking', icon: 'savings', tab: 'staking' },
                { label: 'IPO', icon: 'rocket_launch', tab: 'presale' },
                { label: 'P2P Trading', icon: 'swap_horiz', tab: 'p2p' },
                { label: 'Spot Trade', icon: 'candlestick_chart', tab: 'spot' },
                { label: 'Lottery', icon: 'confirmation_number', tab: 'rewards', dot: true },
                { label: 'Referral', icon: 'group_add', tab: 'referrals' },
                { label: 'Markets', icon: 'grid_view', tab: 'market' },
                { label: 'Wallet', icon: 'account_balance_wallet', tab: 'funding' },
              ] as Array<{ label: string; icon: string; tab: string; dot?: boolean }>
            ).map((service) => (
              <button
                key={service.label}
                type="button"
                onClick={() => onNavigate(service.tab)}
                className="flex flex-col items-center gap-1.5 rounded-xl p-2 transition-transform active:scale-95 hover:bg-surface-container"
              >
                <div className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-outline-variant/50 bg-surface-container text-primary">
                  <span className="material-symbols-outlined text-[22px] leading-none">{service.icon}</span>
                  {service.dot && (
                    <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary-container" />
                  )}
                </div>
                <span className="text-center text-[11px] leading-[14px] font-medium text-on-surface">
                  {service.label}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Active investments & positions strip */}
        <section className="rounded-xl border border-outline-variant/60 bg-surface-container p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-secondary" />
              <h2 className="truncate text-[16px] leading-[22px] font-semibold text-on-surface">Active Investments</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('staking')}
              className="flex shrink-0 items-center gap-0.5 text-[12px] leading-[16px] font-medium text-primary transition-opacity active:opacity-70"
            >
              View
              <span className="material-symbols-outlined text-[16px] leading-none">chevron_right</span>
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-outline-variant/30 pt-3">
            <div>
              <p className="text-[12px] leading-[16px] text-on-surface-variant">Active Plans</p>
              <p className="mt-0.5 text-[16px] leading-[22px] font-semibold text-on-surface font-mono-tabular">
                {activeStakingPlans} Active
              </p>
            </div>
            <div>
              <p className="text-[12px] leading-[16px] text-on-surface-variant">Today&apos;s Profit</p>
              <p
                className={`mt-0.5 text-[16px] leading-[22px] font-semibold font-mono-tabular ${
                  activeInvestmentPnl >= 0 ? 'text-secondary' : 'text-error'
                }`}
              >
                {hideBalance ? '••••' : formatSignedUsd(activeInvestmentPnl)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[12px] leading-[16px] text-on-surface-variant">Open Positions</p>
              <p className="mt-0.5 text-[16px] leading-[22px] font-semibold text-on-surface font-mono-tabular">
                {openPositions.length}
              </p>
            </div>
          </div>
        </section>

        {/* Market movers */}
        <section>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-[18px] leading-[24px] font-semibold text-on-surface">Market Movers</h2>
            <div className="flex shrink-0 items-center gap-1.5">
              {(
                [
                  { key: 'HOT', label: 'Hot' },
                  { key: 'GAINERS', label: 'Gainers' },
                  { key: 'LOSERS', label: 'Losers' },
                ] as const
              ).map((tab) => {
                const active = mobileMarketTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setMobileMarketTab(tab.key)}
                    className={`rounded-full px-2.5 py-1 text-[11px] leading-[14px] font-medium transition-colors active:scale-95 ${
                      active
                        ? 'border border-primary-container bg-surface-high text-primary'
                        : 'bg-surface-container text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="divide-y divide-outline-variant/30 overflow-hidden rounded-xl border border-outline-variant/60 bg-surface-container">
            {mobileMarkets.length === 0 ? (
              <div className="px-4 py-6 text-center text-[12px] leading-[16px] text-on-surface-variant">
                No markets available right now.
              </div>
            ) : (
              mobileMarkets.map((m) => {
                const pDec = getPriceDecimals(m.current_price);
                const isUp = m.change_24h_pct >= 0;
                return (
                  <button
                    key={`mob-mkt-${m.symbol}`}
                    type="button"
                    onClick={() => onNavigate('spot', m.symbol)}
                    className="flex min-h-[64px] w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-surface-high"
                  >
                    <CryptoIcon symbol={m.base_asset} className="h-8 w-8 shrink-0 rounded-full" />

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-0.5">
                        <span className="text-[16px] leading-[22px] font-semibold text-on-surface">{m.base_asset}</span>
                        <span className="text-[12px] leading-[16px] text-on-surface-variant">/USDT</span>
                      </div>
                      <span className="block truncate text-[12px] leading-[16px] text-on-surface-variant">
                        {m.name || m.symbol}
                      </span>
                    </div>

                    <MiniSparkline seed={m.symbol} up={isUp} />

                    <div className="shrink-0 text-right">
                      <p className="text-[16px] leading-[22px] font-semibold text-on-surface font-mono-tabular">
                        ${formatUsd(m.current_price, pDec)}
                      </p>
                      <span
                        className={`mt-0.5 inline-block rounded px-2 py-0.5 text-[11px] leading-[14px] font-medium font-mono-tabular ${
                          isUp ? 'bg-secondary-container/15 text-secondary' : 'bg-error-container/40 text-error'
                        }`}
                      >
                        {isUp ? '+' : ''}
                        {m.change_24h_pct.toFixed(2)}%
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {markets.length > 10 && (
            <button
              type="button"
              onClick={() => setShowAllMobileMarkets((v) => !v)}
              className="mt-2 flex w-full items-center justify-center gap-1 rounded-lg border border-outline-variant/40 bg-surface-container py-2 text-[12px] leading-[16px] font-medium text-on-surface-variant transition-colors active:scale-95 hover:text-on-surface"
            >
              {showAllMobileMarkets ? 'Show Less' : 'View All Markets'}
              <span
                className={`material-symbols-outlined text-[14px] leading-none transition-transform ${
                  showAllMobileMarkets ? 'rotate-90' : ''
                }`}
              >
                arrow_forward
              </span>
            </button>
          )}
        </section>
      </div>

{/* DESKTOP OVERVIEW (>= 1024px): AETHERX-STYLE WORKSPACE */}
      <div className="hidden lg:block space-y-5">
        {/* Top Command Header */}
        <header className="flex items-center justify-between gap-6">
          <div className="min-w-0">
            <h1 className="text-[24px] leading-[32px] font-bold tracking-tight text-on-surface">Portfolio Overview</h1>
            <p className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">
              Real-time asset valuation, yield performance, and market execution
            </p>
            <div className="text-[12px] leading-[16px] text-on-surface-variant mt-1.5 flex items-center gap-2 flex-wrap">
              <span>
                UID <span className="font-mono-tabular font-semibold text-on-surface">{accountId}</span>
              </span>
              <button
                type="button"
                onClick={handleCopyId}
                aria-label="Copy Account ID"
                title="Copy Account ID"
                className="inline-flex items-center text-on-surface-variant hover:text-[#F0B90B] transition-colors"
              >
                {copiedId ? <Check className="w-3.5 h-3.5 text-[#3FE397]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <span aria-hidden="true">·</span>
              <span className="truncate">{user.email}</span>
              {countryShortCode && (
                <>
                  <span aria-hidden="true">·</span>
                  <span title={user.country} className="font-mono-tabular font-medium text-on-surface">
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
            <div className="hidden xl:inline-flex items-center gap-2 bg-[#111111] border border-white/[0.08] rounded-lg px-3 py-2">
              <span className="w-2 h-2 rounded-full bg-[#3FE397]" />
              <span className="text-[12px] leading-[16px] font-semibold text-on-surface-variant whitespace-nowrap">Mainnet Operational</span>
              <span className="text-white/20">|</span>
              <span className="text-[12px] leading-[16px] font-semibold text-on-surface font-mono-tabular whitespace-nowrap">UTC {utcClock}</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="h-9 px-4 text-[12px] font-medium border border-[#262626] bg-[#0a0a0a] hover:bg-[#171717] text-on-surface rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Deposit &amp; Withdraw
            </button>
            <button
              type="button"
              onClick={() => onNavigate('spot')}
              className="h-9 px-4 text-[12px] font-bold bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] rounded-lg transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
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

        {/* ROW 1: TOTAL BALANCE CARD + 2x2 STAT CARDS */}
        <section className="grid grid-cols-12 gap-5 items-stretch">
          <div className="col-span-6 rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] leading-[20px] font-semibold text-on-surface-variant">Total Portfolio Balance</span>
                    <button
                      type="button"
                      onClick={() => setHideBalance((v) => !v)}
                      aria-label={hideBalance ? 'Show balances' : 'Hide balances'}
                      title={hideBalance ? 'Show balances' : 'Hide balances'}
                      className="p-1 rounded-md text-on-surface-variant hover:text-[#F0B90B] hover:bg-[#171717] transition-colors cursor-pointer"
                    >
                      {hideBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <div className="flex items-baseline gap-2.5 mt-2">
                    <span className="text-[32px] leading-[40px] font-bold tracking-tight font-mono-tabular text-on-surface">
                      {maskBalance(`$${formatUsd(totalEquity)}`)}
                    </span>
                    <span className="text-[14px] leading-[20px] font-semibold text-on-surface-variant">USDT</span>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap mt-2">
                    {btcEquivalent > 0 && (
                      <span className="text-[12px] leading-[16px] text-on-surface-variant font-mono-tabular">
                        ≈ {hideBalance ? '••••••' : `${btcEquivalent.toFixed(6)} BTC`}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                        todayPnl >= 0 ? 'bg-[#3FE397]/10 text-[#3FE397]' : 'bg-[#ff3b3b]/10 text-[#ff3b3b]'
                      }`}
                    >
                      {todayPnl >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                      {hideBalance
                        ? '••••'
                        : `${formatSignedUsd(todayPnl)} (${todayPnlPct >= 0 ? '+' : ''}${todayPnlPct.toFixed(2)}%) 24h`}
                    </span>
                  </div>
                  {!hideBalance && countryShortCode && countryShortCode !== 'USD' && (
                    <div className="text-[12px] leading-[16px] font-mono-tabular text-on-surface-variant mt-1.5">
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
                </div>
                <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#171717] border border-white/[0.08] shrink-0">
                  <span className="material-symbols-outlined text-[16px] text-[#F0B90B]">account_balance_wallet</span>
                  <span className="text-[11px] leading-[14px] font-semibold text-on-surface whitespace-nowrap">Spot + Earn</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 py-3 px-4 rounded-xl bg-[#111111] border border-white/[0.06]">
                <div className="min-w-0">
                  <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant truncate">Main Balance</div>
                  <div className="text-[14px] leading-[20px] font-semibold text-on-surface font-mono-tabular mt-0.5 truncate">
                    {maskBalance(`$${formatUsd(user.main_balance)}`)}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant truncate">Earn &amp; Vaults</div>
                  <div className="text-[14px] leading-[20px] font-semibold text-[#3FE397] font-mono-tabular mt-0.5 truncate">
                    {maskBalance(`$${formatUsd(activeStakedPrincipal + Number(user.profit_balance || 0))}`)}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant truncate">Escrow Hold</div>
                  <div className="text-[14px] leading-[20px] font-semibold text-[#F0B90B] font-mono-tabular mt-0.5 truncate">
                    {maskBalance(`$${formatUsd(user.locked_balance)}`)}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => onNavigate('funding', 'DEPOSIT')}
                className="h-11 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-[13px] font-bold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
              >
                <ArrowDownToLine className="w-4 h-4 shrink-0" />
                Deposit
              </button>
              <button
                type="button"
                onClick={() => onNavigate('funding', 'WITHDRAW')}
                className="h-11 rounded-lg bg-[#171717] hover:bg-[#262626] border border-white/[0.08] text-on-surface text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
              >
                <ArrowUpRight className="w-4 h-4 shrink-0" />
                Withdraw
              </button>
              <button
                type="button"
                onClick={() => onNavigate('p2p')}
                className="h-11 rounded-lg bg-[#171717] hover:bg-[#262626] border border-white/[0.08] text-on-surface text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
              >
                <ArrowLeftRight className="w-4 h-4 shrink-0" />
                P2P Escrow
              </button>
              <button
                type="button"
                onClick={() => onNavigate('spot')}
                className="h-11 rounded-lg bg-[#171717] hover:bg-[#262626] border border-white/[0.08] text-on-surface text-[13px] font-semibold transition-colors whitespace-nowrap flex items-center justify-center gap-1.5"
              >
                <TrendingUp className="w-4 h-4 shrink-0" />
                Spot Trade
              </button>
            </div>
          </div>

          <div className="col-span-6 grid grid-cols-2 gap-5 content-start">
            <button
              type="button"
              onClick={() => onNavigate('staking')}
              className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 text-left hover:border-[#F0B90B]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] leading-[16px] font-semibold text-on-surface-variant">Active Investments</span>
                <span className="w-8 h-8 rounded-lg bg-[#171717] flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px] text-[#F0B90B]">savings</span>
                </span>
              </div>
              <div className="mt-3">
                <div className="text-[24px] leading-[32px] font-bold text-on-surface font-mono-tabular truncate">
                  {maskBalance(`$${formatUsd(activeStakedPrincipal)}`)}
                </div>
                <div className="text-[12px] leading-[16px] text-on-surface-variant mt-1 truncate">
                  {activeStakingPlans} Active Plans · {openPositions.length} Open Positions
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('staking')}
              className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 text-left hover:border-[#3FE397]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] leading-[16px] font-semibold text-on-surface-variant">Daily Profit</span>
                <span className="w-8 h-8 rounded-lg bg-[#171717] flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px] text-[#3FE397]">payments</span>
                </span>
              </div>
              <div className="mt-3">
                <div className="text-[24px] leading-[32px] font-bold text-[#3FE397] font-mono-tabular truncate">
                  {hideBalance ? '••••' : formatSignedUsd(stakingProfitToday)}
                </div>
                <div className="text-[12px] leading-[16px] text-on-surface-variant mt-1 truncate">Credited daily at 00:00 UTC</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 text-left hover:border-[#F0B90B]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] leading-[16px] font-semibold text-on-surface-variant">Escrow Hold</span>
                <span className="w-8 h-8 rounded-lg bg-[#171717] flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px] text-[#F0B90B]">swap_horiz</span>
                </span>
              </div>
              <div className="mt-3">
                <div className="text-[24px] leading-[32px] font-bold text-on-surface font-mono-tabular truncate">
                  {maskBalance(`$${formatUsd(user.locked_balance)}`)}
                </div>
                <div className="text-[12px] leading-[16px] text-on-surface-variant mt-1 truncate">Pending P2P / withdrawals</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 text-left hover:border-[#3FE397]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] leading-[16px] font-semibold text-on-surface-variant">Security &amp; KYC</span>
                <span className="w-8 h-8 rounded-lg bg-[#3FE397]/10 flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[18px] text-[#3FE397]">verified_user</span>
                </span>
              </div>
              <div className="mt-3">
                <div className="text-[18px] leading-[24px] font-semibold text-on-surface flex items-center gap-2 flex-wrap">
                  {isVerified ? 'KYC Verified' : 'KYC Pending'}
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] leading-[14px] font-semibold ${
                      isVerified ? 'bg-[#3FE397]/10 text-[#3FE397]' : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                    }`}
                  >
                    {isVerified ? 'Verified' : 'Action needed'}
                  </span>
                </div>
                <div className="text-[12px] leading-[16px] text-on-surface-variant mt-1 truncate">
                  {user.two_fa_enabled ? '2FA Active' : 'Enable 2FA in Profile'}
                </div>
              </div>
            </button>
          </div>
        </section>

        {/* ROW 2: MAIN COLUMN (8) + SIDEBAR (4) */}
        <section className="grid grid-cols-12 gap-5 items-start">
          <div className="col-span-8 space-y-5 min-w-0">
            {/* Equity Trajectory Chart Card */}
            <section className="rounded-xl bg-[#0a0a0a] border border-[#262626] p-5 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-[18px] leading-[24px] font-semibold text-on-surface">Portfolio Performance</h2>
                  <p className="text-xs text-on-surface-variant mt-0.5">Equity trajectory &amp; trading volume</p>
                </div>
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

            {/* Markets Overview */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] overflow-hidden">
              <div className="px-5 py-4 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[18px] leading-[24px] font-semibold text-on-surface">Markets Overview</h2>
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-0.5 p-0.5 bg-[#111111] border border-white/[0.08] rounded-md">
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
                        className={`px-2 py-0.5 text-[12px] font-semibold rounded transition-colors whitespace-nowrap ${
                          marketWatchFilter === key
                            ? 'bg-[#171717] text-[#F0B90B]'
                            : 'text-on-surface-variant hover:text-on-surface'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('spot')}
                    className="text-[13px] font-semibold text-[#F0B90B] hover:underline flex items-center gap-0.5 whitespace-nowrap"
                  >
                    View All Markets
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.06] bg-[#111111] text-on-surface-variant">
                      <th className="py-3 px-5 text-[11px] leading-[14px] font-semibold uppercase tracking-wide">Pair</th>
                      <th className="py-3 px-4 text-right text-[11px] leading-[14px] font-semibold uppercase tracking-wide">Last Price</th>
                      <th className="py-3 px-4 text-right text-[11px] leading-[14px] font-semibold uppercase tracking-wide">24h Change</th>
                      <th className="py-3 px-4 text-right text-[11px] leading-[14px] font-semibold uppercase tracking-wide">24h Volume</th>
                      <th className="py-3 px-4 text-center text-[11px] leading-[14px] font-semibold uppercase tracking-wide">Trend</th>
                      <th className="py-3 px-5 text-right text-[11px] leading-[14px] font-semibold uppercase tracking-wide">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {desktopWatchMarkets.slice(0, 6).map((m) => {
                      const pDec = getPriceDecimals(m.current_price);
                      const up = m.change_24h_pct >= 0;
                      return (
                        <tr key={m.symbol} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-3">
                              <CryptoIcon symbol={m.base_asset} size="sm" />
                              <div className="min-w-0">
                                <div className="text-[14px] leading-[20px] font-semibold text-on-surface truncate">{m.symbol}</div>
                                <div className="text-[12px] leading-[16px] text-on-surface-variant truncate">{m.name || m.symbol}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-right text-[14px] leading-[20px] font-semibold text-on-surface font-mono-tabular whitespace-nowrap">
                            ${formatUsd(m.current_price, pDec)}
                          </td>
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                                up ? 'bg-[#3FE397]/10 text-[#3FE397]' : 'bg-[#ff3b3b]/10 text-[#ff3b3b]'
                              }`}
                            >
                              {up ? '+' : ''}
                              {m.change_24h_pct.toFixed(2)}%
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right text-[13px] leading-[18px] text-on-surface-variant font-mono-tabular whitespace-nowrap">
                            {formatCompactVolume(m.turnover_24h)}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex justify-center">
                              <MiniSparkline seed={m.symbol} up={up} />
                            </div>
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onNavigate('spot', m.symbol)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#171717] border border-white/[0.08] text-on-surface text-[12px] font-semibold hover:bg-[#F0B90B] hover:text-[#000000] hover:border-[#F0B90B] transition-colors"
                            >
                              Trade
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {desktopWatchMarkets.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 px-5 text-center text-[12px] text-on-surface-variant">
                          No markets available right now.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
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
                              {pos.admin_override === 'NONE' && (
                                <div className="text-xs font-semibold text-[#F0B90B]">
                                  Liq ${formatUsd(positionLiquidationPrice(pos.entry_price, pos.side), getPriceDecimals(pos.entry_price))}
                                </div>
                              )}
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

            {/* Staking Positions */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-[16px] leading-[22px] font-bold text-on-surface">Staking Positions</h2>
                  <p className="text-[12px] leading-[16px] text-on-surface-variant mt-0.5">Active vaults and accrued yield</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('staking')}
                  className="text-[12px] font-semibold text-[#F0B90B] hover:underline whitespace-nowrap flex items-center gap-0.5 shrink-0"
                >
                  Manage Staking
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {activeStakingPositions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#111111] px-4 py-6 text-center">
                  <p className="text-[12px] leading-[16px] text-on-surface-variant">No active staking plans yet. Earn fixed yield by staking USDT.</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('staking')}
                    className="mt-3 h-9 px-4 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-[12px] font-bold transition-colors"
                  >
                    Start Staking
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {activeStakingPositions.slice(0, 3).map((p) => (
                    <div key={p.id} className="rounded-xl border border-white/[0.07] bg-[#111111] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] leading-[20px] font-semibold text-on-surface truncate">{p.duration_months} Months Vault</span>
                        <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[11px] leading-[14px] font-semibold shrink-0 whitespace-nowrap">
                          {p.annual_roi_pct.toFixed(1)}% APY
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[12px] text-on-surface-variant">Principal Staked</span>
                        <span className="text-[13px] font-semibold text-on-surface font-mono-tabular whitespace-nowrap">
                          {maskBalance(`$${formatUsd(p.principal_amount)}`)}
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[12px] text-on-surface-variant">Profit Paid</span>
                        <span className="text-[13px] font-semibold text-[#3FE397] font-mono-tabular whitespace-nowrap">
                          {hideBalance ? '••••' : `+$${formatUsd(p.total_profit_paid || 0)}`}
                        </span>
                      </div>
                      <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11px] leading-[14px]">
                        <span className="text-on-surface-variant">Next Payout</span>
                        <span className="text-on-surface font-mono-tabular whitespace-nowrap">
                          {p.next_payout_at
                            ? new Date(p.next_payout_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                            : '—'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Transaction History */}
            <div id="overview-ledger">
              <TransactionHistoryTable ledger={ledger} />
            </div>
          </div>

          <aside className="col-span-4 space-y-5">
            {/* Active Investment Plans */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16px] leading-[22px] font-bold text-on-surface">Active Investment Plans</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('staking')}
                  className="text-[12px] font-semibold text-[#F0B90B] hover:underline whitespace-nowrap shrink-0"
                >
                  View All
                </button>
              </div>
              {activeStakingPositions.length === 0 ? (
                <p className="text-[12px] leading-[16px] text-on-surface-variant">No active investment plans. Start staking to grow your balance.</p>
              ) : (
                activeStakingPositions.slice(0, 2).map((p, i) => {
                  const startMs = Date.parse(p.created_at);
                  const endMs = p.maturity_date
                    ? Date.parse(p.maturity_date)
                    : startMs + p.duration_months * 30 * 86400000;
                  const totalDays =
                    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
                      ? Math.max(1, Math.round((endMs - startMs) / 86400000))
                      : p.duration_months * 30;
                  const elapsedDays =
                    Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
                      ? Math.min(totalDays, Math.max(0, Math.floor((utcNowMs - startMs) / 86400000)))
                      : 0;
                  const pct = totalDays > 0 ? Math.min(100, (elapsedDays / totalDays) * 100) : 0;
                  return (
                    <div key={p.id} className="rounded-xl border border-white/[0.07] bg-[#111111] p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[11px] leading-[14px] font-semibold mb-1.5 ${
                              p.duration_months >= 12 ? 'bg-[#F0B90B]/15 text-[#F0B90B]' : 'bg-[#3FE397]/10 text-[#3FE397]'
                            }`}
                          >
                            {p.duration_months >= 12 ? 'Fixed Yield' : 'Flexible'}
                          </span>
                          <h3 className="text-[14px] leading-[20px] font-semibold text-on-surface truncate">{p.duration_months} Months Vault</h3>
                        </div>
                        <span className="text-[16px] leading-[22px] font-bold text-[#3FE397] font-mono-tabular shrink-0">
                          +{p.annual_roi_pct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[12px] leading-[16px]">
                        <span className="text-on-surface-variant">Principal Staked</span>
                        <span className="text-on-surface font-semibold font-mono-tabular whitespace-nowrap">
                          {maskBalance(`$${formatUsd(p.principal_amount)} USDT`)}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex justify-between gap-2 text-[11px] leading-[14px]">
                          <span className="text-on-surface-variant">Term Progress</span>
                          <span className="text-on-surface font-mono-tabular whitespace-nowrap">
                            {pct.toFixed(0)}% ({elapsedDays} / {totalDays} Days)
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#262626] overflow-hidden">
                          <div className={`h-full rounded-full ${i === 0 ? 'bg-[#F0B90B]' : 'bg-[#3FE397]'}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              {nextPayoutPosition && (
                <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
                  <span className="text-[12px] leading-[16px] text-on-surface-variant">Next Payout</span>
                  <span className="text-[12px] leading-[16px] font-semibold text-[#F0B90B] font-mono-tabular whitespace-nowrap flex items-center gap-1">
                    <span className="material-symbols-outlined text-[15px]">schedule</span>
                    {formatCountdown(nextPayoutPosition.next_payout_at)}
                  </span>
                </div>
              )}
            </section>

            {/* Recent Activity */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16px] leading-[22px] font-bold text-on-surface">Recent Activity</h2>
                <button
                  type="button"
                  onClick={() => document.getElementById('overview-ledger')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="text-[12px] font-semibold text-on-surface-variant hover:text-on-surface transition-colors whitespace-nowrap shrink-0"
                >
                  History
                </button>
              </div>
              {recentActivity.length === 0 ? (
                <p className="text-[12px] leading-[16px] text-on-surface-variant">No recent activity yet. Your deposits, trades and payouts will appear here.</p>
              ) : (
                <div className="divide-y divide-white/[0.05]">
                  {recentActivity.map((e) => {
                    const amt = Number(e.amount || 0);
                    const pending = (e.status || 'SUCCESS').toUpperCase() === 'PENDING';
                    return (
                      <div key={e.id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                              amt >= 0 ? 'bg-[#3FE397]/10 text-[#3FE397]' : 'bg-[#ff3b3b]/10 text-[#ff3b3b]'
                            }`}
                          >
                            {amt >= 0 ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[13px] leading-[18px] font-semibold text-on-surface truncate">{recentActivityLabel(e.tx_type)}</div>
                            <div className="text-[11px] leading-[14px] text-on-surface-variant font-mono-tabular truncate">
                              {new Date(e.created_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                            </div>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className={`text-[13px] leading-[18px] font-semibold font-mono-tabular ${amt >= 0 ? 'text-[#3FE397]' : 'text-on-surface'}`}>
                            {hideBalance ? '••••' : `${amt >= 0 ? '+' : '-'}${formatUsd(Math.abs(amt))}`}
                          </div>
                          <span
                            className={`inline-block px-2 py-0.5 rounded text-[10px] leading-[14px] font-semibold mt-0.5 ${
                              pending ? 'bg-[#F0B90B]/15 text-[#F0B90B]' : 'bg-[#3FE397]/10 text-[#3FE397]'
                            }`}
                          >
                            {pending ? 'Pending' : 'Completed'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Referral & Rewards */}
            <section className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[16px] leading-[22px] font-bold text-on-surface">Referral &amp; Rewards</h2>
                <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[11px] leading-[14px] font-semibold whitespace-nowrap shrink-0">
                  USDT Rewards
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#111111] border border-white/[0.07] p-3">
                  <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant">Total Earned</div>
                  <div className="text-[16px] leading-[22px] font-bold text-[#3FE397] font-mono-tabular mt-1 truncate">
                    {hideBalance ? '••••' : `+$${formatUsd(referralEarned)}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('referrals')}
                  className="rounded-xl bg-[#111111] border border-white/[0.07] p-3 text-left hover:border-[#F0B90B]/40 transition-colors"
                >
                  <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant">Referral Program</div>
                  <div className="text-[13px] leading-[18px] font-bold text-on-surface mt-1 flex items-center gap-1.5">
                    <Gift className="w-4 h-4 text-[#F0B90B] shrink-0" />
                    <span className="truncate">Invite &amp; Earn</span>
                  </div>
                </button>
              </div>
              <div className="rounded-xl bg-[#111111] border border-white/[0.07] p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] leading-[14px] font-semibold text-on-surface-variant">Invite Code</div>
                  <div className="text-[14px] leading-[20px] font-semibold text-on-surface font-mono-tabular truncate">
                    {user.referral_code || accountId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyRef}
                  className="px-3 py-1.5 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-[12px] font-bold transition-colors shrink-0"
                >
                  {copiedRef ? 'Copied' : 'Copy'}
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
                      {activeStakedPrincipal > 0 ? 'Stake & Profit' : 'Profit Balance'}
                    </div>
                    <div className="text-xs text-[#9B8F79] truncate">
                      {activeStakedPrincipal > 0
                        ? `$${formatUsd(activeStakedPrincipal)} staked`
                        : 'Daily stake yield'}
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

            {/* Ecosystem Launcher */}
            <section className="rounded-xl border border-[#262626] bg-[#0a0a0a] overflow-hidden flex-1 flex flex-col">
              <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d]">
                <h2 className="text-xs font-bold text-[#E2E2EA]">Stake &amp; Ecosystem</h2>
              </div>
              <div className="divide-y divide-[#262626] flex-1 flex flex-col justify-between">
                {(
                  [
                    { title: 'Spot Trading', sub: 'Live 25+ pairs & 5x', icon: TrendingUp, tab: 'spot' },
                    { title: 'Stake', sub: 'Up to 18% APY', icon: Layers, tab: 'staking' },
                    { title: 'IPO', sub: 'Early token lots', icon: Coins, tab: 'presale' },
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
        </section>

      </div>

    </>
  );
};
