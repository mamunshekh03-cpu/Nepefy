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
  PresaleTicket,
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

const FEATURE_BANNERS: Array<{
  tab: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: string;
}> = [
  {
    tab: 'spot',
    eyebrow: 'SPOT TRADING',
    title: 'Trade live markets',
    subtitle: 'Buy & sell top coins with live charts and deep liquidity.',
    icon: 'candlestick_chart',
  },
  {
    tab: 'staking',
    eyebrow: 'FIXED PLANS',
    title: 'Grow with fixed returns',
    subtitle: 'Stake USDT in fixed plans and earn steady daily profit.',
    icon: 'savings',
  },
  {
    tab: 'presale',
    eyebrow: 'TOKEN LAUNCH',
    title: 'Join live IPO shares',
    subtitle: 'Get early access to promising token offerings.',
    icon: 'rocket_launch',
  },
  {
    tab: 'p2p',
    eyebrow: 'P2P TRADING',
    title: 'P2P USDT trading',
    subtitle: 'Fast, secure transfers with flexible payment options.',
    icon: 'swap_horiz',
  },
  {
    tab: 'rewards',
    eyebrow: 'LOTTERY',
    title: 'Try your luck daily',
    subtitle: 'Buy tickets for a chance to win the live jackpot pool.',
    icon: 'confirmation_number',
  },
  {
    tab: 'referrals',
    eyebrow: 'REFERRALS',
    title: 'Earn with your network',
    subtitle: 'Invite friends and earn rewards on every join.',
    icon: 'group_add',
  },
  {
    tab: 'market',
    eyebrow: 'MARKETS',
    title: 'Track every market',
    subtitle: 'Explore live prices, gainers, losers and market trends.',
    icon: 'grid_view',
  },
  {
    tab: 'funding',
    eyebrow: 'WALLET',
    title: 'Deposit & withdraw',
    subtitle: 'Manage deposits, withdrawals and transfers in one place.',
    icon: 'account_balance_wallet',
  },
];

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
  const [presaleTickets, setPresaleTickets] = useState<PresaleTicket[]>([]);
  const [liveJackpotPool, setLiveJackpotPool] = useState<number | null>(null);
  const [chartRange, setChartRange] = useState<EquityRange>('7D');
  const [hoverPointIdx, setHoverPointIdx] = useState<number | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [usdtBdtRate, setUsdtBdtRate] = useState<number>(() => getCurrencyMeta('BDT').referenceRatePerUsdt);
  const [mobileMarketTab, setMobileMarketTab] = useState<'HOT' | 'GAINERS' | 'LOSERS' | 'VOL'>('HOT');
  const [showAllMobileMarkets, setShowAllMobileMarkets] = useState(false);
  const [featureBannerIdx, setFeatureBannerIdx] = useState(0);
  const featureBannerTouchX = useRef<number | null>(null);
  const [overviewTab, setOverviewTab] = useState<'MARKETS' | 'HOLDINGS' | 'STAKING'>('MARKETS');
  const [copiedRef, setCopiedRef] = useState(false);
  const [utcNowMs, setUtcNowMs] = useState(() => Date.now());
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
      apiFetch<{ tickets?: PresaleTicket[] }>('/api/presale/rounds').catch(() => ({
        tickets: [],
      })),
    ]).then(([tRes, sRes, jRes, pRes]) => {
      if (!active) return;
      setTrades(Array.isArray(tRes?.trades) ? tRes.trades : []);
      setStakingPositions(Array.isArray(sRes?.positions) ? sRes.positions : []);
      setStakingDailyLogs(Array.isArray(sRes?.dailyLogs) ? sRes.dailyLogs : []);
      setPresaleTickets(Array.isArray(pRes?.tickets) ? pRes.tickets : []);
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

  // Auto-advance the mobile feature slider banner.
  useEffect(() => {
    const t = window.setInterval(() => {
      setFeatureBannerIdx((i) => (i + 1) % FEATURE_BANNERS.length);
    }, 4200);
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
  // "Open Positions" counts every live market position the user holds: spot
  // coin holdings (quantity > 0) plus open leveraged positions. Previously it
  // only counted 5x margin positions, so spot-only traders always saw 0.
  const openSpotHoldings = holdings.filter((h) => Number(h.quantity || 0) > 0);
  const openPositionCount = openSpotHoldings.length + openPositions.length;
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

  const presalePrincipal = presaleTickets
    .filter((t) => t.result === 'PENDING')
    .reduce((acc, t) => acc + Number(t.principal_paid || 0), 0);

  const openPositionEquity = openPositionCollateral + openPositionsPnl;
  const totalOpenExposure = portfolioValue + escrowedLimitSellValue + openPositionEquity;
  const cashAndClaimable = user.main_balance + user.claimable_balance + Number(user.profit_balance || 0);
  const totalEquity =
    cashAndClaimable +
    user.locked_balance +
    activeStakedPrincipal +
    presalePrincipal +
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

  const allocationItems = useMemo(() => {
    const stakingTotal = Math.max(0, activeStakedPrincipal + Number(user.profit_balance || 0));
    const items = [
      { key: 'main', label: 'Main USDT', amount: Math.max(0, user.main_balance), barClass: 'bg-[#F0B90B]' },
      { key: 'spot', label: 'Spot Assets', amount: Math.max(0, portfolioValue + escrowedLimitSellValue), barClass: 'bg-sky-500' },
      {
        key: 'profit',
        label: activeStakedPrincipal > 0 ? 'Fixed Plan & Profit' : 'Fixed Plan Profit',
        amount: stakingTotal,
        barClass: 'bg-[#3FE397]',
      },
      { key: 'other', label: 'Escrow & Claimable', amount: Math.max(0, user.locked_balance + user.claimable_balance + presalePrincipal + openPositionEquity), barClass: 'bg-[#4A4D55]' },
    ];
    const sum = items.reduce((s, it) => s + it.amount, 0);
    return items.map((it) => ({
      ...it,
      pct: sum > 0 ? (it.amount / sum) * 100 : 0,
    }));
  }, [user.main_balance, user.profit_balance, user.locked_balance, user.claimable_balance, activeStakedPrincipal, presalePrincipal, portfolioValue, escrowedLimitSellValue, openPositionEquity]);

  const desktopWatchMarkets = useMemo(() => markets.slice(0, 10), [markets]);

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
  const spotValue = portfolioValue + escrowedLimitSellValue;
  const shareOfEquity = (amount: number) =>
    totalEquity > 0 ? Math.max(0, Math.min(100, (amount / totalEquity) * 100)) : 0;

  const activeStakingPositions = stakingPositions.filter((p) => p.status === 'ACTIVE');
  const activeStakedWeightedApr =
    activeStakedPrincipal > 0
      ? activeStakingPositions.reduce(
          (acc, p) => acc + Number(p.principal_amount || 0) * Number(p.annual_roi_pct || 0),
          0
        ) / activeStakedPrincipal
      : 0;
  const earningSharePct =
    totalEquity > 0 ? Math.min(100, (activeStakedPrincipal / totalEquity) * 100) : 0;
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
        <section className="portfolio-hero-card rounded-xl border border-outline-variant/60 bg-surface-container p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="text-[12px] leading-[16px] font-medium text-on-surface-variant">Total Portfolio Value</span>
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                className="flex items-center justify-center text-on-surface-variant transition-colors active:scale-95 hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[16px] leading-none">
                  {hideBalance ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
            <span className="rounded-full bg-surface-high px-2 py-0.5 text-[11px] leading-[14px] font-medium text-on-surface-variant">
              USDT
            </span>
          </div>

          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-[32px] leading-[40px] font-bold tracking-[-0.02em] text-on-surface font-mono-tabular">
              {maskBalance(`$${formatUsd(totalEquity)}`)}
            </span>
            <span className="text-[12px] leading-[16px] font-medium text-on-surface-variant">USDT</span>
          </div>

          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[12px] leading-[16px] text-on-surface-variant">
            {btcEquivalent > 0 && (
              <>
                <span>≈</span>
                <span className="font-semibold font-mono-tabular">
                  {hideBalance ? '••••' : `${btcEquivalent.toFixed(6)} BTC`}
                </span>
                <span aria-hidden="true">•</span>
              </>
            )}
            <span>≈</span>
            <span className="font-semibold font-mono-tabular">
              {hideBalance
                ? '••••'
                : `${formatFiatAmount(
                    totalEquity *
                      (countryShortCode === 'BDT'
                        ? usdtBdtRate
                        : getCurrencyMeta(countryShortCode).referenceRatePerUsdt),
                    countryShortCode
                  )} ${countryShortCode}`}
            </span>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <span className="text-[12px] leading-[16px] text-on-surface-variant">Live PnL</span>
            <span
              className={`inline-flex items-center gap-1 text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                livePnl >= 0 ? 'text-secondary' : 'text-error'
              }`}
            >
              <span className="material-symbols-outlined text-[14px] leading-none">
                {livePnl >= 0 ? 'trending_up' : 'trending_down'}
              </span>
              {hideBalance
                ? '••••'
                : `${formatSignedUsd(livePnl)} (${livePnlPct >= 0 ? '+' : ''}${livePnlPct.toFixed(2)}%)`}
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            {(
              [
                {
                  label: 'Deposit',
                  tab: 'funding',
                  arg: 'DEPOSIT',
                  className: 'bg-primary-container text-on-primary-container',
                },
                {
                  label: 'Withdraw',
                  tab: 'funding',
                  arg: 'WITHDRAW',
                  className: 'bg-surface-high border border-outline-variant/60 text-on-surface',
                },
                {
                  label: 'Send',
                  tab: 'funding',
                  arg: 'SEND',
                  className: 'bg-surface-high border border-outline-variant/60 text-on-surface',
                },
              ] as Array<{ label: string; tab: string; arg?: string; className: string }>
            ).map((action) => (
              <button
                key={action.label}
                type="button"
                onClick={() => onNavigate(action.tab, action.arg)}
                className={`flex h-11 items-center justify-center rounded-lg text-[14px] leading-[20px] font-semibold transition-transform active:scale-95 ${action.className}`}
              >
                {action.label}
              </button>
            ))}
          </div>
        </section>

        {/* Quick services */}
        <section>
          <h2 className="mb-3 text-[18px] leading-[24px] font-semibold text-on-surface">Quick Services</h2>
          <div className="grid grid-cols-4 gap-3">
            {(
              [
                { label: 'Fixed Plan', icon: 'savings', tab: 'staking' },
                { label: 'Token Launch', icon: 'rocket_launch', tab: 'presale' },
                { label: 'P2P Trading', icon: 'swap_horiz', tab: 'p2p' },
                { label: 'Spot Trading', icon: 'candlestick_chart', tab: 'spot' },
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
        <section className="black-theme-card rounded-xl border border-outline-variant/60 bg-surface-container p-4">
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
          <div className="grid grid-cols-3 items-stretch gap-2 border-t border-outline-variant/30 pt-3">
            <div className="flex min-w-0 flex-col justify-between gap-0.5">
              <p className="text-[12px] leading-[16px] text-on-surface-variant">Active Plans</p>
              <p className="text-[16px] leading-[22px] font-semibold text-on-surface font-mono-tabular">
                {activeStakingPlans} Active
              </p>
            </div>
            <div className="flex min-w-0 flex-col justify-between gap-0.5">
              <p className="text-[12px] leading-[16px] text-on-surface-variant">Today&apos;s Profit</p>
              <p
                className={`text-[16px] leading-[22px] font-semibold font-mono-tabular ${
                  activeInvestmentPnl >= 0 ? 'text-secondary' : 'text-error'
                }`}
              >
                {hideBalance ? '••••' : formatSignedUsd(activeInvestmentPnl)}
              </p>
            </div>
            <div className="flex min-w-0 flex-col justify-between gap-0.5 text-right">
              <p className="text-[12px] leading-[16px] text-on-surface-variant">Open Positions</p>
              <p className="text-[16px] leading-[22px] font-semibold text-on-surface font-mono-tabular">
                {openPositionCount}
              </p>
            </div>
          </div>
        </section>

        {/* Feature slider banner */}
        <section aria-label="Nepefy feature highlights">
          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0b0e] shadow-[0_10px_28px_rgba(0,0,0,0.45)]">
            <div
              className="relative overflow-hidden"
              onTouchStart={(e) => {
                featureBannerTouchX.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                const startX = featureBannerTouchX.current;
                featureBannerTouchX.current = null;
                if (startX === null) return;
                const endX = e.changedTouches[0]?.clientX ?? startX;
                const dx = endX - startX;
                if (Math.abs(dx) < 40) return;
                setFeatureBannerIdx((i) =>
                  dx < 0
                    ? (i + 1) % FEATURE_BANNERS.length
                    : (i - 1 + FEATURE_BANNERS.length) % FEATURE_BANNERS.length
                );
              }}
            >
              <div
                className="flex transition-transform duration-500 ease-out"
                style={{ transform: `translateX(-${featureBannerIdx * 100}%)` }}
              >
                {FEATURE_BANNERS.map((banner) => (
                  <button
                    key={banner.tab}
                    type="button"
                    onClick={() => onNavigate(banner.tab)}
                    className="feature-banner-slide relative block w-full min-w-full max-w-full shrink-0 basis-full overflow-hidden px-4 py-3.5 text-left"
                    aria-label={`Open ${banner.title}`}
                  >
                    <span
                      aria-hidden="true"
                      className="feature-banner-watermark material-symbols-outlined pointer-events-none absolute -bottom-4 right-2 select-none text-[86px] leading-none"
                    >
                      {banner.icon}
                    </span>
                    <div className="relative flex min-h-[104px] items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex max-w-full items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#F0B90B]">
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                          <span className="truncate">{banner.eyebrow}</span>
                        </span>
                        <h3 className="mt-1 line-clamp-2 text-[16px] font-semibold leading-[20px] text-on-surface">
                          {banner.title}
                        </h3>
                        <p className="mt-0.5 line-clamp-2 text-[12px] leading-[16px] text-on-surface-variant">
                          {banner.subtitle}
                        </p>
                        <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold leading-[14px] text-[#F0B90B]">
                          Explore
                          <span className="material-symbols-outlined text-[14px] leading-none">arrow_forward</span>
                        </span>
                      </div>
                      <span className="feature-banner-icon flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl min-[380px]:h-14 min-[380px]:w-14">
                        <span className="material-symbols-outlined text-[24px] leading-none min-[380px]:text-[28px]">{banner.icon}</span>
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Controls sit below the slides, so the artwork can never be clipped
                by the dots or the counter on narrow phones. */}
            <div className="flex items-center justify-between border-t border-white/[0.06] px-4 py-2">
              <div className="flex items-center gap-1.5">
                {FEATURE_BANNERS.map((banner, idx) => (
                  <button
                    key={`dot-${banner.tab}`}
                    type="button"
                    onClick={() => setFeatureBannerIdx(idx)}
                    aria-label={`Show ${banner.title} banner`}
                    aria-current={idx === featureBannerIdx}
                    className={`feature-dot ${idx === featureBannerIdx ? 'feature-dot-active' : ''}`}
                  />
                ))}
              </div>
              <span className="text-[10px] font-medium tabular-nums text-on-surface-variant/80">
                {featureBannerIdx + 1}/{FEATURE_BANNERS.length}
              </span>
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

          <div className="black-theme-card divide-y divide-outline-variant/30 overflow-hidden rounded-xl border border-outline-variant/60 bg-surface-container">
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

      {/* DESKTOP OVERVIEW (>= 1024px): PORTFOLIO COMMAND CENTER */}
      <div className="hidden lg:block space-y-5">
        {/* Command Header Bar */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] leading-[32px] font-bold tracking-tight text-on-surface">Portfolio Overview</h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full border border-[#262626] bg-[#171717] px-2.5 py-0.5 text-[11px] leading-[14px] font-medium ${
                  isVerified ? 'text-secondary' : 'text-primary'
                }`}
              >
                <ShieldCheck className="h-3 w-3 shrink-0" />
                {isVerified ? 'KYC Verified' : 'KYC Pending'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border border-[#262626] bg-[#171717] px-2.5 py-0.5 text-[11px] leading-[14px] font-medium ${
                  user.two_fa_enabled ? 'text-primary' : 'text-on-surface-variant'
                }`}
              >
                <span className="material-symbols-outlined text-[13px] leading-none">lock</span>
                {user.two_fa_enabled ? '2FA Active' : '2FA Off'}
              </span>
              <button
                type="button"
                onClick={handleCopyId}
                title="Copy Account ID"
                className="inline-flex items-center gap-1 rounded-full border border-[#262626] bg-[#171717] px-2.5 py-0.5 text-[11px] leading-[14px] font-medium text-on-surface-variant transition-colors hover:text-on-surface"
              >
                <span className="font-mono-tabular">UID {accountId}</span>
                {copiedId ? <Check className="h-3 w-3 text-[#3FE397]" /> : <Copy className="h-3 w-3" />}
              </button>
            </div>
            <p className="mt-0.5 text-[12px] leading-[16px] text-on-surface-variant">
              Real-time asset valuation, yield performance, custody allocation, and market execution
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="mr-1 hidden items-center gap-2 text-[11px] leading-[14px] font-medium text-on-surface-variant xl:inline-flex">
              <span className="h-2 w-2 rounded-full bg-secondary" />
              Mainnet Operational
              <span className="text-[#262626]">•</span>
              <span className="font-mono-tabular text-on-surface">UTC {utcClock}</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#F0B90B] px-4 text-[12px] font-bold text-[#000000] transition-colors hover:bg-[#FFD87F]"
            >
              <ArrowDownToLine className="h-4 w-4 shrink-0" />
              Deposit
            </button>
            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#262626] bg-[#171717] px-3.5 text-[12px] font-medium text-on-surface transition-colors hover:bg-[#262626]"
            >
              <ArrowUpRight className="h-4 w-4 shrink-0 text-primary" />
              Withdraw
            </button>
            <button
              type="button"
              onClick={() => onNavigate('p2p')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#262626] bg-[#171717] px-3.5 text-[12px] font-medium text-on-surface transition-colors hover:bg-[#262626]"
            >
              <ArrowLeftRight className="h-4 w-4 shrink-0 text-secondary" />
              P2P Express
            </button>
            <button
              type="button"
              onClick={() => onNavigate('spot')}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#262626] bg-[#171717] px-3.5 text-[12px] font-medium text-on-surface transition-colors hover:bg-[#262626]"
            >
              <TrendingUp className="h-4 w-4 shrink-0 text-primary" />
              Spot Trading
            </button>
          </div>
        </section>

        {claimMessage && (
          <div className="flex items-center justify-between rounded-xl border border-[#3FE397]/30 bg-[#3FE397]/10 px-4 py-3 text-xs text-[#3FE397]">
            <span>{claimMessage}</span>
            <button onClick={() => setClaimMessage(null)} className="font-semibold text-[#E2E2EA] hover:underline">
              Dismiss
            </button>
          </div>
        )}

        {/* ROW 1: Balance & Custody (5) + Portfolio Performance (4) + Active Vaults (3) */}
        <section className="grid grid-cols-12 items-stretch gap-5">
          {/* My portfolio + custody + allocation */}
          <div className="col-span-5 flex flex-col justify-between gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[18px] leading-[24px] font-medium text-on-surface">My portfolio</h2>
              <button
                type="button"
                onClick={() => onNavigate('funding')}
                className="rounded-lg border border-[#2E2E33] bg-[#1B1B1E] px-3.5 py-1.5 text-[12px] font-medium text-[#D4D4D8] transition-colors hover:bg-[#26262A]"
              >
                Manage
              </button>
            </div>

            <div className="portfolio-card relative overflow-hidden rounded-2xl p-3.5 text-white">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-white/10 blur-2xl"
              />
              <div className="relative">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-[14px] font-bold tracking-[0.16em]">NEPEFY</span>
                    <span className="rounded bg-white/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em]">
                      {isVerified ? 'Verified' : 'Basic'}
                    </span>
                  </div>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-5 w-5 rotate-90 text-white/85"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  >
                    <path d="M6 9a9 9 0 0 1 9 9" />
                    <path d="M6 14a4 4 0 0 1 4 4" />
                    <circle cx="6" cy="19" r="1" fill="currentColor" stroke="none" />
                  </svg>
                </div>

                <div className="mt-6 text-[15px] font-semibold tracking-[0.18em] tabular-nums">
                  •••• •••• •••• {accountId.slice(-4).toUpperCase()}
                </div>

                <div className="mt-3.5 flex items-end justify-between gap-3">
                  <div>
                    <div className="text-[8px] uppercase tracking-[0.16em] text-white/70">Member since</div>
                    <div className="text-[12px] font-semibold">
                      {Number.isFinite(Date.parse(user.created_at)) ? new Date(user.created_at).getFullYear() : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[8px] uppercase tracking-[0.16em] text-white/70">UID</div>
                    <div className="text-[12px] font-semibold tabular-nums">{user.uid || accountId}</div>
                  </div>
                  <div className="flex items-center">
                    <span className="h-5 w-5 rounded-full bg-white/85" />
                    <span className="-ml-2.5 h-5 w-5 rounded-full bg-white/40" />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-[#9CA0A8]">
                  Balance
                  <button
                    type="button"
                    onClick={() => setHideBalance((v) => !v)}
                    aria-label={hideBalance ? 'Show balances' : 'Hide balances'}
                    title={hideBalance ? 'Show balances' : 'Hide balances'}
                    className="rounded p-0.5 transition-colors hover:text-on-surface"
                  >
                    {hideBalance ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                  </button>
                </div>
                <div className="mt-0.5 truncate text-[16px] font-semibold tabular-nums text-on-surface">
                  {maskBalance(`$${formatUsd(totalEquity)}`)}
                </div>
                <div className="truncate text-[10px] text-[#6B6F76]">
                  {btcEquivalent > 0
                    ? `≈ ${hideBalance ? '••••' : `${btcEquivalent.toFixed(6)} BTC`}`
                    : '≈ 0 BTC'}
                  {!hideBalance && countryShortCode !== 'USD' && (
                    <>
                      {' · '}
                      {formatFiatAmount(
                        totalEquity *
                          (countryShortCode === 'BDT'
                            ? usdtBdtRate
                            : getCurrencyMeta(countryShortCode).referenceRatePerUsdt),
                        countryShortCode
                      )}{' '}
                      {countryShortCode}
                    </>
                  )}
                </div>
              </div>
              <div className="min-w-0 text-right">
                <div className="text-[11px] text-[#9CA0A8]">Currency</div>
                <div className="mt-0.5 text-[16px] font-semibold text-on-surface">USDT</div>
                <div className="truncate text-[10px] text-[#6B6F76]">1 USDT = 1 USD</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] leading-[14px] text-on-surface-variant font-mono-tabular">
              <span
                className={`inline-flex items-center gap-1 font-semibold ${
                  livePnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                }`}
              >
                {livePnl >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                Live PnL{' '}
                {hideBalance ? '••••' : `${formatSignedUsd(livePnl)} (${livePnlPct >= 0 ? '+' : ''}${livePnlPct.toFixed(2)}%)`}
              </span>
              <span className="inline-flex items-center gap-1">
                Daily
                <strong className={`font-semibold ${stakingProfitToday >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
                  {hideBalance ? '••••' : formatSignedUsd(stakingProfitToday)}
                </strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="h-10 w-full rounded-xl border border-[#2E2E33] bg-[#1B1B1E] text-[13px] font-medium text-[#F97316] transition-colors hover:bg-[#222226]"
            >
              Deposit funds
            </button>

            <div className="grid grid-cols-3 gap-2.5">
              {(
                [
                  { label: 'Rewards', icon: Gift, tab: 'rewards' as string | null },
                  { label: 'Referral', icon: Users, tab: 'referrals' as string | null },
                  { label: 'History', icon: Layers, tab: null as string | null },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() =>
                      item.tab
                        ? onNavigate(item.tab)
                        : document.getElementById('overview-ledger')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }
                    className="flex flex-col items-center gap-1 rounded-xl border border-[#2A2A2E] bg-[#1A1A1D] py-2.5 text-[#FB923C] transition-colors hover:border-[#F97316]/50 hover:bg-[#1F1F23]"
                  >
                    <Icon className="h-4 w-4" />
                    <span className="text-[11px] font-medium text-[#D4D4D8]">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Custody accounts */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#171717] px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-on-surface-variant">Main (USDT)</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-on-surface font-mono-tabular">
                    {maskBalance(`$${formatUsd(user.main_balance)}`)}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] leading-[14px] font-semibold text-primary">
                  {shareOfEquity(user.main_balance).toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#171717] px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-on-surface-variant">Spot Holdings</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-on-surface font-mono-tabular">
                    {maskBalance(`$${formatUsd(spotValue)}`)}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] leading-[14px] font-semibold text-primary">
                  {shareOfEquity(spotValue).toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#171717] px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-on-surface-variant">Fixed Plan &amp; Profit</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-[#3FE397] font-mono-tabular">
                    {maskBalance(`$${formatUsd(activeStakedPrincipal + Number(user.profit_balance || 0))}`)}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] leading-[14px] font-semibold text-[#3FE397]">
                  {shareOfEquity(activeStakedPrincipal + Number(user.profit_balance || 0)).toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#171717] px-3 py-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-on-surface-variant">Claimable</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-primary font-mono-tabular">
                    {maskBalance(`$${formatUsd(user.claimable_balance)}`)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClaim}
                  disabled={claiming || user.claimable_balance <= 0}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded bg-[#F0B90B] px-2 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#FFD87F] disabled:bg-[#262626] disabled:text-[#9B8F79]"
                >
                  {claiming ? '...' : 'Claim'}
                </button>
              </div>
            </div>

            {/* Allocation bar + escrow strip */}
            <div className="space-y-2 pt-1">
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-black/60">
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
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] leading-[14px] text-on-surface-variant">
                <span>
                  Active Plans: <strong className="font-semibold text-on-surface">{activeStakingPlans} Vaults</strong>
                </span>
                <span>
                  Escrow Hold: <strong className="font-semibold text-on-surface">{maskBalance(`$${formatUsd(user.locked_balance)}`)}</strong>
                </span>
                <span>
                  Referral Earned:{' '}
                  <strong className="font-semibold text-[#3FE397]">{hideBalance ? '••••' : `+$${formatUsd(referralEarned)}`}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Portfolio Performance */}
          <div className="col-span-4 flex flex-col gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[16px] leading-[22px] font-semibold text-on-surface">Portfolio Performance</h2>
                <div
                  className={`mt-0.5 text-[11px] leading-[14px] font-medium font-mono-tabular ${
                    chartSeries.periodDelta >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {chartRange} Change:{' '}
                  {hideBalance
                    ? '••••'
                    : `${formatSignedUsd(chartSeries.periodDelta)} (${chartSeries.periodDelta >= 0 ? '+' : ''}${chartSeries.periodPct.toFixed(1)}%)`}
                </div>
              </div>
              <div className="inline-flex shrink-0 rounded-lg border border-[#262626] bg-black/40 p-0.5">
                {(['24H', '7D', '30D'] as const).map((range) => (
                  <button
                    key={range}
                    type="button"
                    onClick={() => {
                      setChartRange(range);
                      setHoverPointIdx(null);
                    }}
                    className={`rounded px-2 py-1 text-[11px] font-semibold transition-colors ${
                      chartRange === range
                        ? 'bg-[#F0B90B] text-[#000000]'
                        : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                    }`}
                  >
                    {range}
                  </button>
                ))}
              </div>
            </div>

            <div ref={chartWrapRef} className="w-full min-w-0 flex-1">
              {(() => {
                const w = Math.max(320, chartWidth);
                const h = 140;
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
                        className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-[#262626] bg-[#171717] px-2.5 py-1 text-xs font-mono-tabular text-[#E2E2EA] shadow-md"
                        style={{
                          left: `${Math.min(Math.max((hoveredPt.x / w) * 100, 12), 82)}%`,
                        }}
                      >
                        <span className="mr-1.5 text-[#9B8F79]">{hoveredPt.label}</span>
                        <span className="font-bold">
                          {hideBalance ? '••••' : `$${formatUsd(hoveredPt.value)}`}
                        </span>
                      </div>
                    )}
                    <svg
                      viewBox={`0 0 ${w} ${h}`}
                      width={w}
                      height={h}
                      className="block h-[140px] w-full overflow-visible"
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
                        <circle cx={activePt.x} cy={activePt.y} r="4" fill={strokeColor} stroke="#0a0a0a" strokeWidth="2" />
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
                      className="flex items-center justify-between text-[11px] font-mono-tabular text-[#9B8F79]"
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
            </div>

            <div className="grid grid-cols-3 gap-2 border-t border-[#262626] pt-2.5">
              <div>
                <div className="text-[10px] leading-[14px] text-on-surface-variant">Unrealized PnL</div>
                <div
                  className={`mt-0.5 text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                    unrealizedPnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {hideBalance ? '••••' : formatSignedUsd(unrealizedPnl)}
                </div>
              </div>
              <div>
                <div className="text-[10px] leading-[14px] text-on-surface-variant">Realized Today</div>
                <div
                  className={`mt-0.5 text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                    cleanRealizedTodayPnl >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {hideBalance ? '••••' : formatSignedUsd(cleanRealizedTodayPnl)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] leading-[14px] text-on-surface-variant">Spot Value</div>
                <div className="mt-0.5 text-[12px] leading-[16px] font-semibold text-on-surface font-mono-tabular">
                  {maskBalance(`$${formatUsd(spotValue)}`)}
                </div>
              </div>
            </div>
          </div>

          {/* Active Vaults */}
          <div className="col-span-3 flex flex-col justify-between gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] leading-[22px] font-semibold text-on-surface">Active Vaults</h2>
              <button
                type="button"
                onClick={() => onNavigate('staking')}
                className="whitespace-nowrap text-[11px] font-semibold text-primary transition-colors hover:text-primary-fixed"
              >
                Manage →
              </button>
            </div>

            <div className="space-y-2.5">
              {activeStakingPositions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#262626] bg-[#171717] px-3 py-4 text-center">
                  <p className="text-[11px] leading-[14px] text-on-surface-variant">No active vaults yet.</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('staking')}
                    className="mt-2 h-7 rounded-md bg-[#F0B90B] px-2.5 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#FFD87F]"
                  >
                    Start Fixed Plan
                  </button>
                </div>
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
                    <div key={p.id} className="space-y-1.5 rounded-lg border border-[#262626] bg-[#171717] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12px] leading-[16px] font-semibold text-on-surface">
                          {p.duration_months} Months Vault
                        </span>
                        <span
                          className={`shrink-0 font-mono-tabular text-[11px] leading-[14px] font-semibold ${
                            i === 0 ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                          }`}
                        >
                          +{p.annual_roi_pct.toFixed(1)}% APY
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] leading-[14px] text-on-surface-variant font-mono-tabular">
                        <span>{maskBalance(`$${formatUsd(p.principal_amount)} USDT`)}</span>
                        <span>
                          {pct.toFixed(0)}% ({elapsedDays}/{totalDays}d)
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/60">
                        <div
                          className={`h-full rounded-full ${i === 0 ? 'bg-[#00c77e]' : 'bg-[#F0B90B]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2 border-t border-[#262626] pt-2">
              <div className="flex items-center justify-between gap-2 text-[11px] leading-[14px]">
                <span className="text-on-surface-variant">Next Payout</span>
                <span className="whitespace-nowrap font-mono-tabular font-semibold text-primary">
                  {nextPayoutPosition ? formatCountdown(nextPayoutPosition.next_payout_at) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-black/40 px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[10px] leading-[14px] text-on-surface-variant">Invite Code</div>
                  <div className="truncate text-[12px] leading-[16px] font-semibold text-on-surface font-mono-tabular">
                    {user.referral_code || accountId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyRef}
                  className="h-7 shrink-0 rounded-md bg-[#F0B90B] px-2.5 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#FFD87F]"
                >
                  {copiedRef ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ROW 2: Markets / Holdings / Staking (7) + Recent Activity & Ecosystem (5) */}
        <section className="grid grid-cols-12 items-stretch gap-5">
          <div className="col-span-7 flex flex-col overflow-hidden rounded-xl border border-[#262626] bg-[#0d0d0d]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#262626] px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { key: 'MARKETS', label: `Markets Overview (${Math.min(6, desktopWatchMarkets.length)})` },
                    { key: 'HOLDINGS', label: `Spot Holdings (${holdings.length})` },
                    { key: 'STAKING', label: `Fixed Plan Positions (${activeStakingPositions.length})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setOverviewTab(tab.key)}
                    className={`rounded-lg px-3.5 py-1.5 text-[12px] leading-[16px] font-medium transition-colors ${
                      overviewTab === tab.key
                        ? 'bg-[#F0B90B] text-[#000000] font-bold'
                        : 'bg-[#171717] text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('spot')}
                className="whitespace-nowrap text-[11px] font-semibold text-primary transition-colors hover:text-primary-fixed"
              >
                All Markets →
              </button>
            </div>

            {overviewTab === 'MARKETS' && (
              <div className="flex-1 overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#262626] bg-[#111111] text-[11px] leading-[14px] font-medium text-on-surface-variant">
                      <th className="px-5 py-2.5 text-left">Pair</th>
                      <th className="px-3 py-2.5 text-right">Last Price</th>
                      <th className="px-3 py-2.5 text-right">24h Change</th>
                      <th className="px-3 py-2.5 text-right">24h Volume</th>
                      <th className="px-5 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626] font-mono-tabular">
                    {desktopWatchMarkets.slice(0, 6).map((m) => {
                      const pDec = getPriceDecimals(m.current_price);
                      const up = m.change_24h_pct >= 0;
                      return (
                        <tr key={m.symbol} className="transition-colors hover:bg-[#171717]/60">
                          <td className="px-5 py-2.5">
                            <div className="flex items-center gap-2">
                              <CryptoIcon symbol={m.base_asset} size="xs" />
                              <div className="min-w-0 whitespace-nowrap text-[12px] leading-[16px]">
                                <span className="font-semibold text-on-surface">{m.symbol}</span>{' '}
                                <span className="font-body-sm text-on-surface-variant">{m.name || m.base_asset}</span>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right text-[12px] leading-[16px] font-semibold text-on-surface">
                            ${formatUsd(m.current_price, pDec)}
                          </td>
                          <td
                            className={`whitespace-nowrap px-3 py-2.5 text-right text-[12px] leading-[16px] font-semibold ${
                              up ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                            }`}
                          >
                            {up ? '+' : ''}
                            {m.change_24h_pct.toFixed(2)}%
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right text-[12px] leading-[16px] text-on-surface-variant">
                            {formatCompactVolume(m.turnover_24h)}
                          </td>
                          <td className="whitespace-nowrap px-5 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => onNavigate('spot', m.symbol)}
                              className="rounded-md bg-[#262626] px-3 py-1 text-[11px] leading-[14px] font-semibold text-primary transition-colors hover:bg-[#333333]"
                            >
                              Spot Trading
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {desktopWatchMarkets.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-5 py-8 text-center text-[12px] text-on-surface-variant">
                          No markets available right now.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {overviewTab === 'HOLDINGS' && (
              <div className="flex-1 overflow-x-auto">
                {holdings.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#F0B90B]">
                      <Coins className="h-5 w-5" />
                    </div>
                    <div className="max-w-xs space-y-1">
                      <div className="text-sm font-semibold text-[#E2E2EA]">No active spot coin holdings</div>
                      <div className="text-xs text-[#9B8F79]">
                        Buy BTC, ETH, SOL, or 25+ listed pairs to track live valuation and P&amp;L here.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('spot', 'BTC/USDT')}
                      className="h-9 whitespace-nowrap rounded-lg bg-[#F0B90B] px-4 text-xs font-bold text-[#000000] transition-colors hover:bg-[#FFD87F]"
                    >
                      Buy First Asset
                    </button>
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#262626] bg-[#111111] text-[11px] leading-[14px] font-medium text-on-surface-variant">
                        <th className="px-5 py-2.5">Asset</th>
                        <th className="px-3 py-2.5 text-right">Quantity</th>
                        <th className="px-3 py-2.5 text-right">Entry / Mark</th>
                        <th className="px-3 py-2.5 text-right">Value &amp; PnL</th>
                        <th className="px-5 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#262626] font-mono-tabular text-xs">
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
                            className="group cursor-pointer transition-colors hover:bg-[#171717]/70"
                          >
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2.5">
                                <CryptoIcon symbol={h.asset} size="sm" />
                                <div>
                                  <div className="flex items-center gap-1.5 font-bold text-[#E2E2EA]">
                                    <span>{h.asset}</span>
                                    <span
                                      className={`text-xs font-semibold font-mono-tabular ${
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
                            <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-[#E2E2EA]">
                              {hideBalance ? '••••' : h.quantity.toFixed(getQtyDecimals(mark))}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              <div className="font-semibold text-[#E2E2EA]">
                                ${formatUsd(mark, getPriceDecimals(mark))}
                              </div>
                              <div className="text-xs text-[#9B8F79]">
                                Entry ${formatUsd(h.avg_entry_price, getPriceDecimals(h.avg_entry_price))}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              <div className="font-bold text-[#E2E2EA]">{maskBalance(`$${formatUsd(val)}`)}</div>
                              <div className={`text-xs font-semibold ${pnlUsd >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
                                {hideBalance
                                  ? '••••'
                                  : `${formatSignedUsd(pnlUsd)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F0B90B] group-hover:underline">
                                <span>Spot Trading</span>
                                <ChevronRight className="h-3.5 w-3.5" />
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {overviewTab === 'STAKING' && (
              <div className="grid flex-1 grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                {activeStakingPositions.length === 0 ? (
                  <div className="col-span-full flex flex-col items-center justify-center gap-2 py-6 text-center">
                    <p className="text-[12px] leading-[16px] text-on-surface-variant">No active Fixed Plan plans yet.</p>
                    <button
                      type="button"
                      onClick={() => onNavigate('staking')}
                      className="h-8 rounded-lg bg-[#F0B90B] px-3 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#FFD87F]"
                    >
                      Start Fixed Plan
                    </button>
                  </div>
                ) : (
                  activeStakingPositions.slice(0, 4).map((p) => (
                    <div key={p.id} className="space-y-2 rounded-xl border border-[#262626] bg-[#171717] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] leading-[20px] font-semibold text-on-surface">
                          {p.duration_months} Months Vault
                        </span>
                        <span className="shrink-0 rounded bg-[#F0B90B]/15 px-2 py-0.5 text-[11px] leading-[14px] font-semibold text-[#F0B90B]">
                          {p.annual_roi_pct.toFixed(1)}% APY
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[12px] leading-[16px] text-on-surface-variant">
                        <span>Fixed Plan Principal</span>
                        <span className="whitespace-nowrap font-mono-tabular text-on-surface">
                          {maskBalance(`$${formatUsd(p.principal_amount)}`)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[12px] leading-[16px] text-on-surface-variant">
                        <span>Profit Paid</span>
                        <span className="whitespace-nowrap font-mono-tabular text-[#3FE397]">
                          {hideBalance ? '••••' : `+$${formatUsd(p.total_profit_paid || 0)}`}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[12px] leading-[16px] text-on-surface-variant">
                        <span>Next Payout</span>
                        <span className="whitespace-nowrap font-mono-tabular text-primary">
                          {p.next_payout_at
                            ? new Date(p.next_payout_at).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })
                            : '—'}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Recent Activity + Ecosystem */}
          <div className="col-span-5 flex flex-col gap-5">
            <div className="flex flex-1 flex-col justify-between gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#262626] pb-2.5">
                <h2 className="text-[16px] leading-[22px] font-semibold text-on-surface">Recent Activity</h2>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById('overview-ledger')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="whitespace-nowrap text-[11px] font-semibold text-primary transition-colors hover:text-primary-fixed"
                >
                  Full Ledger →
                </button>
              </div>

              <div className="flex flex-col gap-2">
                {recentActivity.length === 0 ? (
                  <p className="text-[12px] leading-[16px] text-on-surface-variant">
                    No recent activity yet. Your deposits, trades and payouts will appear here.
                  </p>
                ) : (
                  recentActivity.slice(0, 3).map((e) => {
                    const amt = Number(e.amount || 0);
                    const pending = (e.status || 'SUCCESS').toUpperCase() === 'PENDING';
                    return (
                      <div
                        key={e.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-[#262626] bg-[#171717] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12px] leading-[16px] font-semibold text-on-surface">
                            {recentActivityLabel(e.tx_type)}
                          </div>
                          <div className="truncate text-[11px] leading-[14px] text-on-surface-variant font-mono-tabular">
                            {new Date(e.created_at).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div
                            className={`text-[13px] leading-[18px] font-semibold font-mono-tabular ${
                              amt >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                            }`}
                          >
                            {hideBalance ? '••••' : `${amt >= 0 ? '+' : '-'}$${formatUsd(Math.abs(amt))}`}
                          </div>
                          <span
                            className={`text-[10px] leading-[14px] font-semibold ${
                              pending ? 'text-[#F0B90B]' : 'text-[#3FE397]'
                            }`}
                          >
                            {pending ? 'Pending' : 'Completed'}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="grid grid-cols-4 gap-2 border-t border-[#262626] pt-2">
                {(
                  [
                    { label: 'Spot', icon: TrendingUp, tab: 'spot' },
                    { label: 'Fixed Plan', icon: Layers, tab: 'staking' },
                    { label: 'Token Launch', icon: Coins, tab: 'presale' },
                    { label: 'Jackpot', icon: Trophy, tab: 'rewards' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => onNavigate(item.tab)}
                      className="rounded-lg border border-[#262626] bg-[#171717] px-2 py-2.5 text-center transition-colors hover:border-[#F0B90B]/60"
                    >
                      <Icon className="mx-auto mb-0.5 h-4 w-4 text-[#F0B90B]" />
                      <span className="block text-[11px] leading-[14px] text-on-surface">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ROW 3: Transaction History */}
        <div id="overview-ledger">
          <TransactionHistoryTable ledger={ledger} />
        </div>
      </div>


    </>
  );
};
