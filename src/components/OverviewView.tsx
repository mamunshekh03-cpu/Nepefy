import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd, getPriceDecimals, getQtyDecimals } from '../lib/api';
import { getCountryShortCode } from '../lib/countries';
import { formatFiatAmount, getCurrencyMeta } from '../lib/currencies';
import { PLAN_PACKAGES } from '../lib/planPackages';
import type {
  CoinHolding,
  LedgerEntry,
  MarketPair,
  PresaleRound,
  PresaleTicket,
  ReferralOverviewStats,
  SpotTrade,
  StakingDailyLog,
  StakingPosition,
  UserProfile,
} from '../types';
import { CryptoIcon } from './CryptoIcon';
import { formatEventLabel, formatSimpleDescription, getNormalizedStatus } from './TransactionHistoryTable';

interface JackpotOverviewLite {
  activeDraw: {
    prize_pool?: number;
    draw_at?: string;
    quarter_label?: string;
    ticket_price?: number;
  } | null;
  myActiveTicketCount?: number;
}

interface OverviewViewProps {
  user: UserProfile;
  holdings: CoinHolding[];
  ledger: LedgerEntry[];
  markets: MarketPair[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string, symbol?: string) => void;
}

type EquityRange = '24H' | '7D' | '30D';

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
  const [presaleTickets, setPresaleTickets] = useState<PresaleTicket[]>([]);
  const [presaleRounds, setPresaleRounds] = useState<PresaleRound[]>([]);
  const [jackpot, setJackpot] = useState<JackpotOverviewLite | null>(null);
  const [referralStats, setReferralStats] = useState<ReferralOverviewStats | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<'ALL' | 'DEPOSIT' | 'WITHDRAW' | 'SEND'>('ALL');
  const [showAllLedger, setShowAllLedger] = useState(false);
  const [chartRange, setChartRange] = useState<EquityRange>('24H');
  const [hoverPointIdx, setHoverPointIdx] = useState<number | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [usdtBdtRate, setUsdtBdtRate] = useState<number>(() => getCurrencyMeta('BDT').referenceRatePerUsdt);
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
      apiFetch<JackpotOverviewLite>('/api/jackpot/overview').catch(() => ({
        activeDraw: null,
      })),
      apiFetch<{ rounds?: PresaleRound[]; tickets?: PresaleTicket[] }>('/api/presale/rounds').catch(() => ({
        rounds: [],
        tickets: [],
      })),
      apiFetch<ReferralOverviewStats>('/api/rewards/overview').catch(() => null),
    ]).then(([tRes, sRes, jRes, pRes, rRes]) => {
      if (!active) return;
      setTrades(Array.isArray(tRes?.trades) ? tRes.trades : []);
      setStakingPositions(Array.isArray(sRes?.positions) ? sRes.positions : []);
      setStakingDailyLogs(Array.isArray(sRes?.dailyLogs) ? sRes.dailyLogs : []);
      setPresaleTickets(Array.isArray(pRes?.tickets) ? pRes.tickets : []);
      setPresaleRounds(Array.isArray(pRes?.rounds) ? pRes.rounds : []);
      setJackpot(jRes);
      setReferralStats(rRes);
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
  // "Open Positions" counts every live market position the user holds: spot
  // coin holdings (quantity > 0) plus open leveraged positions. Previously it
  // only counted 5x margin positions, so spot-only traders always saw 0.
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

  const activeStakedPrincipal = stakingPositions
    .filter((p) => p.status === 'ACTIVE')
    .reduce((acc, p) => acc + Number(p.principal_amount || 0), 0);

  const presalePrincipal = presaleTickets
    .filter((t) => t.result === 'PENDING')
    .reduce((acc, t) => acc + Number(t.principal_paid || 0), 0);

  const openPositionEquity = openPositionCollateral + openPositionsPnl;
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
      { key: 'main', label: 'Main USDT', amount: Math.max(0, user.main_balance), barClass: 'bg-[#06b6d4]' },
      { key: 'spot', label: 'Spot Assets', amount: Math.max(0, portfolioValue + escrowedLimitSellValue), barClass: 'bg-[#F0B90B]' },
      {
        key: 'profit',
        label: activeStakedPrincipal > 0 ? 'Fixed Plan & Profit' : 'Fixed Plan Profit',
        amount: stakingTotal,
        barClass: 'bg-[#e2e8f0]',
      },
      { key: 'other', label: 'Escrow & Claimable', amount: Math.max(0, user.locked_balance + user.claimable_balance + presalePrincipal + openPositionEquity), barClass: 'bg-[#10b981]' },
    ];
    const sum = items.reduce((s, it) => s + it.amount, 0);
    return items.map((it) => ({
      ...it,
      pct: sum > 0 ? (it.amount / sum) * 100 : 0,
    }));
  }, [user.main_balance, user.profit_balance, user.locked_balance, user.claimable_balance, activeStakedPrincipal, presalePrincipal, portfolioValue, escrowedLimitSellValue, openPositionEquity]);

  const maskBalance = (text: string) => (hideBalance ? '••••••' : text);
  const spotValue = portfolioValue + escrowedLimitSellValue;

  const activeStakingPositions = stakingPositions.filter((p) => p.status === 'ACTIVE');
  const referralEarned = ledger
    .filter((e) => {
      const t = e.tx_type.toUpperCase();
      return t === 'REFERRAL_BONUS' || t === 'REFERRAL_MILESTONE';
    })
    .reduce((s, e) => s + Math.max(0, Number(e.amount || 0)), 0);
  const btcPriceNow = marketByAsset.get('BTC')?.current_price || 0;
  const btcEquivalent = btcPriceNow > 0 ? totalEquity / btcPriceNow : 0;

  const spotHoldingRows = holdings
    .filter((h) => Number(h.quantity) > 0)
    .map((h) => {
      const market = marketByAsset.get(h.asset);
      const mark = market?.current_price ?? h.avg_entry_price;
      const value = Number((h.quantity * mark).toFixed(2));
      const cost = Number((h.quantity * h.avg_entry_price).toFixed(2));
      const pnlPct = cost > 0 ? ((value - cost) / cost) * 100 : 0;
      return { ...h, market, mark, value, pnlPct };
    })
    .sort((a, b) => b.value - a.value);

  const livePresaleRounds = presaleRounds
    .filter((r) => String(r.status).toUpperCase() === 'OPEN')
    .sort((a, b) => Date.parse(a.end_at || a.draw_date || '') - Date.parse(b.end_at || b.draw_date || ''));
  const featuredPresaleRounds = (livePresaleRounds.length > 0 ? livePresaleRounds : presaleRounds).slice(0, 2);

  const jackpotPool = Number(jackpot?.activeDraw?.prize_pool || 0);
  const jackpotTickets = Number(jackpot?.myActiveTicketCount || 0);
  const jackpotTicketPrice = Number(jackpot?.activeDraw?.ticket_price || 0);
  const jackpotDrawAt = jackpot?.activeDraw?.draw_at;

  const referralCommission = Number(referralStats?.perReferralUsdt || 0);
  const referralPartners = Number(referralStats?.totalInvitedCount || 0);
  const referralCredited = Number(referralStats?.creditedCount || 0);
  const referralTotalEarned =
    Number(referralStats?.totalReferralEarnedUsd || 0) +
      Number(referralStats?.totalMilestoneEarnedUsd || 0) || referralEarned;

  const avgStakingRoi =
    activeStakingPositions.length > 0
      ? activeStakingPositions.reduce((sum, p) => sum + Number(p.annual_roi_pct || 0), 0) /
        activeStakingPositions.length
      : 0;

  // Diversification score from the real allocation weights (normalized
  // Herfindahl index: 100 = evenly spread, 0 = everything in one bucket).
  const allocationScore = (() => {
    const positive = allocationItems.filter((it) => it.pct > 0);
    if (positive.length === 0) return 0;
    if (positive.length === 1) return 25;
    const hhi = positive.reduce((sum, it) => sum + Math.pow(it.pct / 100, 2), 0);
    const minHhi = 1 / positive.length;
    const score = ((1 - hhi) / Math.max(1e-9, 1 - minHhi)) * 100;
    return Math.round(Math.max(0, Math.min(100, score)));
  })();
  const allocationMood =
    allocationScore >= 70 ? 'Balanced' : allocationScore >= 40 ? 'Moderate' : 'Concentrated';
  const liquidReservePct =
    totalEquity > 0 ? Math.max(0, Math.min(100, (user.main_balance / totalEquity) * 100)) : 0;

  const formatDrawCountdown = (iso?: string): string => {
    if (!iso) return 'No live draw';
    const diff = Date.parse(iso) - utcNowMs;
    if (!Number.isFinite(diff)) return 'No live draw';
    if (diff <= 0) return 'Drawing now';
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
  };

  const timeAgo = (iso?: string): string => {
    const ts = Date.parse(iso || '');
    if (!Number.isFinite(ts)) return 'Just now';
    const diff = Math.max(0, utcNowMs - ts);
    if (diff < 60000) return `${Math.max(1, Math.floor(diff / 1000))}s ago`;
    if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
    return `${Math.floor(diff / 86400000)}d ago`;
  };

  const ledgerSorted = [...ledger].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
  const ledgerFiltered = ledgerSorted.filter((entry) => {
    if (ledgerFilter === 'ALL') return true;
    const type = entry.tx_type.toUpperCase();
    if (ledgerFilter === 'DEPOSIT') return type.includes('DEPOSIT');
    if (ledgerFilter === 'WITHDRAW') return type.includes('WITHDRAW');
    return type.includes('SEND') || type.includes('TRANSFER');
  });
  const ledgerVisible = showAllLedger ? ledgerFiltered : ledgerFiltered.slice(0, 6);

  const marketPulse = [...markets]
    .sort(
      (a, b) =>
        Math.abs(Number(b.change_24h_pct || 0)) - Math.abs(Number(a.change_24h_pct || 0))
    )
    .slice(0, 4);

  const fixedAndIpoLocked =
    user.locked_balance + activeStakedPrincipal + presalePrincipal;

  return (
    <div className="obsidian-dashboard flex flex-col gap-5">
      {claimMessage && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#10b981]/30 bg-[#10b981]/10 px-4 py-3 text-[13px] text-[#10b981]">
          <span>{claimMessage}</span>
          <button
            type="button"
            onClick={() => setClaimMessage(null)}
            className="shrink-0 font-semibold text-slate-200 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ================= ROW 1: PORTFOLIO + ALLOCATION ================= */}
      <section className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
        {/* Total Portfolio Net Worth */}
        <div className="flex flex-col justify-between gap-6 rounded-xl border border-cyan-border/50 bg-obsidian-card p-5 sm:p-6 xl:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wider text-cyan-bright">
                  Total Portfolio Net Worth
                </span>
                <button
                  type="button"
                  onClick={() => setHideBalance((v) => !v)}
                  aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                  className="flex items-center justify-center text-slate-400 transition-colors hover:text-slate-100"
                >
                  <span className="material-symbols-outlined text-[18px] leading-none">
                    {hideBalance ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <h1 className="font-display text-[34px] font-bold leading-none tracking-[-0.02em] text-slate-50 tabular-nums sm:text-[42px] xl:text-[48px]">
                  {maskBalance(`$${formatUsd(totalEquity)}`)}
                </h1>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-semibold tabular-nums ${
                    todayPnl >= 0
                      ? 'bg-[#10b981]/15 text-[#10b981]'
                      : 'bg-[#ef4444]/15 text-[#ef4444]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[16px] leading-none">
                    {todayPnl >= 0 ? 'trending_up' : 'trending_down'}
                  </span>
                  {hideBalance
                    ? '••••'
                    : `${formatSignedUsd(todayPnl)} (${todayPnlPct >= 0 ? '+' : ''}${todayPnlPct.toFixed(2)}%) 24h`}
                </span>
              </div>
              <div className="text-[12px] text-slate-400">
                {btcEquivalent > 0 && (
                  <>
                    ≈{' '}
                    <span className="font-semibold tabular-nums">
                      {hideBalance ? '••••' : `${btcEquivalent.toFixed(6)} BTC`}
                    </span>
                    <span aria-hidden="true" className="px-1.5">
                      •
                    </span>
                  </>
                )}
                ≈{' '}
                <span className="font-semibold text-slate-300">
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
              <button
                type="button"
                onClick={handleCopyId}
                className="mt-0.5 inline-flex w-fit items-center gap-1.5 text-[11px] text-slate-500 transition-colors hover:text-slate-300"
              >
                <span className="font-mono-tabular">UID {accountId}</span>
                {copiedId ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span className="text-slate-600">•</span>
                <span className={isVerified ? 'text-[#10b981]' : 'text-[#F0B90B]'}>
                  {isVerified ? 'KYC Verified' : 'KYC Pending'}
                </span>
                {user.two_fa_enabled && (
                  <>
                    <span className="text-slate-600">•</span>
                    <span>2FA On</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap gap-5 tabular-nums">
              <div>
                <div className="text-[12px] text-slate-400">Available Cash &amp; USDT</div>
                <div className="mt-0.5 font-display text-[18px] font-semibold text-slate-50">
                  {maskBalance(`$${formatUsd(cashAndClaimable)}`)}
                </div>
                {user.claimable_balance > 0 && (
                  <button
                    type="button"
                    onClick={handleClaim}
                    disabled={claiming}
                    className="mt-1 text-[11px] font-semibold text-[#F0B90B] transition-colors hover:text-[#FFD87F] disabled:opacity-60"
                  >
                    {claiming ? 'Claiming…' : `Claim $${formatUsd(user.claimable_balance)}`}
                  </button>
                )}
              </div>
              <div>
                <div className="text-[12px] text-slate-400">Fixed &amp; IPO Locked</div>
                <div className="mt-0.5 font-display text-[18px] font-semibold text-[#F0B90B]">
                  {maskBalance(`$${formatUsd(fixedAndIpoLocked)}`)}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-slate-800 pt-4 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate('funding', 'DEPOSIT')}
              className="flex items-center justify-center gap-2 rounded-lg bg-[#F0B90B] px-4 py-2.5 text-[13px] font-semibold text-black transition-colors hover:bg-[#FFD87F]"
            >
              <span className="material-symbols-outlined text-[18px] leading-none">arrow_downward</span>
              Deposit
            </button>
            <button
              type="button"
              onClick={() => onNavigate('funding', 'WITHDRAW')}
              className="flex items-center justify-center gap-2 rounded-lg border border-cyan-border bg-cyan-surface px-4 py-2.5 text-[13px] font-semibold text-cyan-bright transition-colors hover:bg-[#0891b2]/30"
            >
              <span className="material-symbols-outlined text-[18px] leading-none">arrow_upward</span>
              Withdraw
            </button>
            <button
              type="button"
              onClick={() => onNavigate('funding', 'SEND')}
              className="flex items-center justify-center gap-2 rounded-lg border border-slate-800 bg-[#111827] px-4 py-2.5 text-[13px] font-semibold text-slate-200 transition-colors hover:bg-slate-800"
            >
              <span className="material-symbols-outlined text-[18px] leading-none">send</span>
              Send
            </button>
            <button
              type="button"
              onClick={() =>
                document.getElementById('overview-ledger')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              className="flex items-center justify-center gap-2 rounded-lg border border-slate-800 bg-obsidian px-4 py-2.5 text-[13px] font-medium text-slate-400 transition-colors hover:text-slate-100"
            >
              <span className="material-symbols-outlined text-[18px] leading-none">history</span>
              Ledger
            </button>
          </div>
        </div>

        {/* Asset Allocation */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6 xl:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">Asset Allocation</h2>
              <span className="rounded-full border border-cyan-border/50 bg-cyan-surface px-2.5 py-0.5 text-[12px] font-semibold text-cyan-bright">
                {allocationMood} • {allocationScore}/100
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('funding')}
              className="rounded-lg border border-slate-800 bg-obsidian px-3 py-1 text-[12px] font-semibold text-cyan-bright transition-colors hover:border-cyan-bright"
            >
              Manage
            </button>
          </div>

          <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-obsidian">
            {allocationItems.map((it) =>
              it.pct > 0.5 ? (
                <div
                  key={it.key}
                  className={`${it.barClass} h-full transition-all duration-300`}
                  style={{ width: `${it.pct}%` }}
                  title={`${it.label} ${it.pct.toFixed(0)}%`}
                />
              ) : null
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 tabular-nums">
            {allocationItems.map((it) => {
              const sub =
                it.key === 'profit'
                  ? activeStakedPrincipal > 0
                    ? `${avgStakingRoi.toFixed(1)}% APY`
                    : 'Profit'
                  : it.key === 'spot'
                    ? 'Mark-to-market'
                    : it.key === 'main'
                      ? 'Liquid'
                      : 'Escrow';
              return (
                <div key={it.key} className="flex flex-col gap-1 rounded-lg border border-slate-800 bg-obsidian p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${it.barClass}`} />
                      <span className="truncate text-[12px] text-slate-400">{it.label}</span>
                    </div>
                    <span className="text-[12px] font-semibold text-slate-200">{it.pct.toFixed(0)}%</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] font-semibold text-slate-100">
                      {maskBalance(`$${formatUsd(it.amount)}`)}
                    </span>
                    <span className="shrink-0 text-[11px] text-cyan-bright">{sub}</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-1 text-[12px] text-slate-400 tabular-nums">
            <span>
              Liquid Reserve: <strong className="text-slate-100">{liquidReservePct.toFixed(0)}% Stablecoin</strong>
            </span>
            <span>
              Active Plans: <strong className="text-[#10b981]">{activeStakingPlans} Vaults</strong>
            </span>
          </div>
        </div>
      </section>

      {/* ================= ROW 2: PERFORMANCE + SPOT HOLDINGS ================= */}
      <section className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
        {/* Portfolio Performance */}
        <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">
                Portfolio Growth &amp; Market Curve
              </h2>
              <p className="mt-0.5 text-[13px] text-slate-400">
                {chartRange} performance •{' '}
                <span
                  className={
                    chartSeries.periodDelta >= 0
                      ? 'font-semibold text-[#10b981]'
                      : 'font-semibold text-[#ef4444]'
                  }
                >
                  {hideBalance
                    ? '••••'
                    : `${formatSignedUsd(chartSeries.periodDelta)} (${chartSeries.periodDelta >= 0 ? '+' : ''}${chartSeries.periodPct.toFixed(2)}%)`}
                </span>
              </p>
            </div>
            <div
              className="inline-flex shrink-0 rounded-lg border border-slate-800 bg-obsidian p-1"
              role="tablist"
              aria-label="Chart timeframe"
            >
              {(['24H', '7D', '30D'] as const).map((range) => (
                <button
                  key={range}
                  type="button"
                  role="tab"
                  aria-selected={chartRange === range}
                  onClick={() => {
                    setChartRange(range);
                    setHoverPointIdx(null);
                  }}
                  className={`rounded-md px-3.5 py-1.5 text-[12px] font-semibold transition-colors ${
                    chartRange === range
                      ? 'border border-cyan-border/60 bg-cyan-surface text-cyan-bright'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {range === '24H' ? '24h' : range === '7D' ? '7d' : '30d'}
                </button>
              ))}
            </div>
          </div>

          <div
            ref={chartWrapRef}
            className="relative flex w-full min-w-0 flex-1 flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-obsidian p-4"
          >
            {(() => {
              const w = Math.max(320, chartWidth);
              const h = 170;
              const yAxisPad = 54;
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

              const hoveredPt =
                hoverPointIdx !== null && coords[hoverPointIdx] ? coords[hoverPointIdx] : null;
              const activePt = hoveredPt || coords[coords.length - 1];
              const yTicks = [
                { val: yHigh, y: padTop },
                { val: yMid, y: padTop + (h - padTop - padBottom) / 2 },
                { val: yLow, y: h - padBottom },
              ];
              const formatCompactUsd = (v: number) =>
                v >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${v.toFixed(0)}`;

              return (
                <>
                  <div className="flex items-center justify-between gap-2 text-[12px] tabular-nums text-slate-400">
                    <span>
                      High:{' '}
                      <span className="font-semibold text-slate-200">
                        {hideBalance ? '••••' : `$${formatUsd(chartSeries.maxVal)}`}
                      </span>
                    </span>
                    <span className="font-semibold text-[#F0B90B]">
                      {hoveredPt ? `${hoveredPt.label}: ` : 'Current: '}
                      {hideBalance ? '••••' : `$${formatUsd(hoveredPt ? hoveredPt.value : chartSeries.endVal)}`}
                    </span>
                    <span>
                      Low:{' '}
                      <span className="font-semibold text-slate-200">
                        {hideBalance ? '••••' : `$${formatUsd(chartSeries.minVal)}`}
                      </span>
                    </span>
                  </div>

                  <svg
                    viewBox={`0 0 ${w} ${h}`}
                    width={w}
                    height={h}
                    className="block w-full overflow-visible"
                    onMouseLeave={() => setHoverPointIdx(null)}
                  >
                    <defs>
                      <linearGradient id="overview-obsidian-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.35" />
                        <stop offset="70%" stopColor="#0891b2" stopOpacity="0.08" />
                        <stop offset="100%" stopColor="#07090e" stopOpacity="0" />
                      </linearGradient>
                    </defs>

                    {yTicks.map((tk, i) => (
                      <g key={i}>
                        <line
                          x1={padLeft}
                          y1={tk.y}
                          x2={padRight}
                          y2={tk.y}
                          stroke={i === yTicks.length - 1 ? '#1e293b' : '#0f172a'}
                          strokeDasharray={i === yTicks.length - 1 ? undefined : '3 3'}
                          strokeWidth="1"
                        />
                        <text
                          x={w}
                          y={tk.y + 3}
                          textAnchor="end"
                          className="fill-slate-500 text-[10px] tabular-nums"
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
                        stroke="#475569"
                        strokeDasharray="2 2"
                        strokeWidth="1"
                      />
                    )}

                    {areaPath && <path d={areaPath} fill="url(#overview-obsidian-grad)" />}
                    {linePath && (
                      <path
                        d={linePath}
                        fill="none"
                        stroke="#06b6d4"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {activePt && (
                      <circle cx={activePt.x} cy={activePt.y} r="4.5" fill="#F0B90B" stroke="#07090e" strokeWidth="2" />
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
                    className="flex items-center justify-between text-[11px] tabular-nums text-slate-500"
                    style={{ paddingRight: '54px' }}
                  >
                    <span>{pts[0]?.label}</span>
                    <span>{pts[Math.floor(pts.length / 2)]?.label}</span>
                    <span>{pts[pts.length - 1]?.label}</span>
                  </div>
                </>
              );
            })()}
          </div>
        </div>

        {/* Spot Holdings */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6 xl:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] leading-none text-cyan-bright">candlestick_chart</span>
              <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">Spot Holdings</h2>
            </div>
            <span className="rounded-full border border-cyan-border/60 bg-cyan-surface px-2.5 py-0.5 text-[12px] font-semibold text-cyan-bright tabular-nums">
              {spotHoldingRows.length} Coins Held
            </span>
          </div>

          <div className="flex flex-col gap-2.5 tabular-nums">
            {spotHoldingRows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-obsidian px-4 py-6 text-center">
                <p className="text-[13px] text-slate-400">No spot holdings yet.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('spot')}
                  className="mt-2 rounded-md bg-[#F0B90B] px-3 py-1.5 text-[12px] font-bold text-black transition-colors hover:bg-[#FFD87F]"
                >
                  Buy Your First Coin
                </button>
              </div>
            ) : (
              spotHoldingRows.slice(0, 4).map((h) => (
                <button
                  key={h.asset}
                  type="button"
                  onClick={() => onNavigate('spot', h.market?.symbol || `${h.asset}/USDT`)}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-obsidian p-3 text-left transition-colors hover:border-cyan-border/60"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CryptoIcon symbol={h.asset} size="md" className="h-8 w-8 shrink-0 rounded-full" />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-slate-100">
                        {h.market?.name || h.asset}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {hideBalance
                          ? '••••'
                          : `${h.quantity.toFixed(getQtyDecimals(h.mark))} ${h.asset}`}{' '}
                        • Avg ${formatUsd(h.avg_entry_price, getPriceDecimals(h.avg_entry_price))}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-[13px] font-semibold text-slate-100">
                      {maskBalance(`$${formatUsd(h.value)}`)}
                    </div>
                    <div
                      className={`text-[11px] font-semibold ${
                        h.pnlPct >= 0 ? 'text-[#10b981]' : 'text-[#ef4444]'
                      }`}
                    >
                      {h.pnlPct >= 0 ? '+' : ''}
                      {h.pnlPct.toFixed(2)}%
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2 text-[12px] tabular-nums">
            <span className="text-slate-400">Total Spot Value</span>
            <span className="font-semibold text-[#F0B90B]">{maskBalance(`$${formatUsd(spotValue)}`)}</span>
          </div>
        </div>
      </section>

      {/* ================= ROW 3: PLANS / IPO / REWARDS ================= */}
      <section className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-3">
        {/* Fixed Plans */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] leading-none text-cyan-bright">savings</span>
              <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">Fixed Plans</h2>
            </div>
            <span className="text-[12px] font-semibold text-[#10b981]">
              Up to {Math.max(...PLAN_PACKAGES.map((p) => p.roi))}% APY
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {PLAN_PACKAGES.slice(0, 3).map((pkg) => (
              <div
                key={pkg.code}
                className={`flex items-center justify-between gap-3 rounded-lg border bg-obsidian p-3.5 ${
                  pkg.code === '12M' ? 'border-cyan-border/40' : 'border-slate-800'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-slate-100">{pkg.label}</div>
                  <div className="text-[11px] text-slate-400 tabular-nums">
                    Min ${formatUsd(pkg.minUsd)} • {pkg.badge}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[14px] font-bold text-[#F0B90B] tabular-nums">{pkg.roi}% APY</div>
                  <button
                    type="button"
                    onClick={() => onNavigate('staking')}
                    className="mt-1 rounded border border-cyan-border bg-cyan-surface px-2.5 py-1 text-[11px] font-semibold text-cyan-bright transition-colors hover:bg-[#0891b2]/30"
                  >
                    Stake
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* IPO Share Launchpad */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] leading-none text-[#F0B90B]">rocket_launch</span>
              <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">
                IPO Share Launchpad
              </h2>
            </div>
            <span className="rounded-full bg-[#F0B90B]/15 px-2 py-0.5 text-[12px] font-semibold text-[#F0B90B] tabular-nums">
              {livePresaleRounds.length} Live
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {featuredPresaleRounds.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-obsidian px-4 py-6 text-center">
                <p className="text-[13px] text-slate-400">No live IPO offerings right now.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('presale')}
                  className="mt-2 rounded-md bg-[#F0B90B] px-3 py-1.5 text-[12px] font-bold text-black transition-colors hover:bg-[#FFD87F]"
                >
                  Open Launchpad
                </button>
              </div>
            ) : (
              featuredPresaleRounds.map((r) => {
                const target = Number(r.total_lots || 0);
                const sold = Number(r.sold_lots || 0);
                const pct = target > 0 ? Math.min(100, Math.max(0, (sold / target) * 100)) : 0;
                const price = Number(
                  r.lot_price || Number(r.issue_price || 0) * Number(r.lot_size || 0) || 0
                );
                const open = String(r.status).toUpperCase() === 'OPEN';
                return (
                  <div
                    key={r.id}
                    className={`flex flex-col gap-2.5 rounded-lg border bg-obsidian p-4 ${
                      open ? 'border-cyan-border/50' : 'border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-semibold text-slate-100">
                          {r.token_name || r.token_symbol} ({r.token_symbol})
                        </div>
                        <div className="text-[11px] text-slate-400 tabular-nums">
                          ${formatUsd(price)} / lot • {Number(r.tokens_per_lot || 0).toLocaleString('en-US')} tokens
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold ${
                          open ? 'bg-[#10b981]/15 text-[#10b981]' : 'bg-cyan-surface text-cyan-bright'
                        }`}
                      >
                        {open ? 'Open' : r.status}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full ${open ? 'bg-[#F0B90B]' : 'bg-[#06b6d4]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[12px] tabular-nums">
                      <span className="text-slate-400">{pct.toFixed(0)}% Subscribed</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('presale')}
                        className={`rounded px-3 py-1 text-[11px] font-semibold ${
                          open
                            ? 'bg-[#F0B90B] text-black transition-colors hover:bg-[#FFD87F]'
                            : 'border border-cyan-border bg-cyan-surface text-cyan-bright'
                        }`}
                      >
                        {open ? 'Buy Shares' : 'Reserve'}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Referral & Jackpot */}
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6">
          <div className="flex flex-col gap-2.5 rounded-xl border border-cyan-border bg-cyan-surface/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-[#F0B90B]">
                Mega Jackpot Pool
              </span>
              <span className="text-[11px] font-medium text-slate-100 tabular-nums">
                Draw: {formatDrawCountdown(jackpotDrawAt)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="font-display text-[28px] font-semibold leading-none text-slate-50 tabular-nums">
                ${formatUsd(jackpotPool)} <span className="text-[13px] text-[#F0B90B]">USDT</span>
              </div>
              <span className="text-[11px] text-cyan-bright tabular-nums">{jackpotTickets} Tickets Active</span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rewards')}
              className="w-full rounded-lg bg-[#F0B90B] px-3 py-2 text-[13px] font-semibold text-black transition-colors hover:bg-[#FFD87F]"
            >
              Buy Jackpot Ticket{jackpotTicketPrice > 0 ? ` ($${formatUsd(jackpotTicketPrice)})` : ''}
            </button>
          </div>

          <div className="flex flex-col gap-2.5 rounded-xl border border-slate-800 bg-obsidian p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-[14px] font-semibold text-slate-100">
                Referral &amp; Affiliate
              </span>
              <span className="text-[12px] font-semibold text-[#10b981]">
                {referralCommission > 0
                  ? `$${formatUsd(referralCommission)} / Referral`
                  : 'Referral Rewards'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[12px] tabular-nums">
              <span className="text-slate-400">
                {referralPartners} Invited • {referralCredited} Credited
              </span>
              <span className="font-semibold text-[#F0B90B]">
                +${formatUsd(referralTotalEarned)} Earned
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg border border-slate-800 bg-obsidian-card px-3 py-1.5 text-[12px] font-semibold tracking-wider text-cyan-bright">
                {user.referral_code || accountId}
              </code>
              <button
                type="button"
                onClick={handleCopyRef}
                className="shrink-0 rounded-lg border border-slate-800 bg-[#111827] px-3 py-1.5 text-[12px] font-semibold text-slate-200 transition-colors hover:bg-slate-800"
              >
                {copiedRef ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ================= ROW 4: LEDGER + MARKET PULSE ================= */}
      <section className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
        {/* Transaction History */}
        <div
          id="overview-ledger"
          className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6 xl:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">
              Transaction History
            </h2>
            <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
              {(
                [
                  { key: 'ALL', label: 'All' },
                  { key: 'DEPOSIT', label: 'Deposit' },
                  { key: 'WITHDRAW', label: 'Withdraw' },
                  { key: 'SEND', label: 'Send' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setLedgerFilter(tab.key);
                    setShowAllLedger(false);
                  }}
                  className={`rounded px-2.5 py-1 font-semibold transition-colors ${
                    ledgerFilter === tab.key
                      ? 'border border-cyan-border/60 bg-cyan-surface text-cyan-bright'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] font-medium text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Action / Asset</th>
                  <th className="px-4 py-2.5 font-medium">Reference</th>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 text-right font-medium">Amount</th>
                  <th className="py-2.5 pl-4 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-[12px] tabular-nums">
                {ledgerVisible.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[12px] text-slate-400">
                      No transactions match this filter.
                    </td>
                  </tr>
                ) : (
                  ledgerVisible.map((entry) => {
                    const status = getNormalizedStatus(entry);
                    const statusClass =
                      status === 'SUCCESS'
                        ? 'bg-[#10b981]/15 text-[#10b981]'
                        : status === 'PENDING'
                          ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                          : 'bg-[#ef4444]/15 text-[#ef4444]';
                    const statusLabel =
                      status === 'SUCCESS'
                        ? 'Completed'
                        : status === 'PENDING'
                          ? 'Pending'
                          : status === 'FAILED'
                            ? 'Failed'
                            : 'Rejected';
                    const amount = Number(entry.amount || 0);
                    return (
                      <tr key={entry.id} className="transition-colors hover:bg-[#111827]/60">
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-100">{formatEventLabel(entry.tx_type)}</div>
                          <div className="max-w-[220px] truncate text-[11px] text-slate-400">
                            {formatSimpleDescription(entry)}
                          </div>
                        </td>
                        <td className="max-w-[120px] truncate px-4 py-3 text-slate-400">
                          {entry.reference_id || '—'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-slate-400">
                          {formatDateTime(entry.created_at)}
                        </td>
                        <td
                          className={`whitespace-nowrap px-4 py-3 text-right font-semibold ${
                            amount > 0
                              ? 'text-[#10b981]'
                              : amount < 0
                                ? 'text-[#ef4444]'
                                : 'text-slate-300'
                          }`}
                        >
                          {amount > 0
                            ? `+$${formatUsd(amount)}`
                            : amount < 0
                              ? `-$${formatUsd(Math.abs(amount))}`
                              : `$${formatUsd(0)}`}
                        </td>
                        <td className="py-3 pl-4 text-right">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClass}`}
                          >
                            {statusLabel}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-slate-800 pt-2 text-[12px] text-slate-400">
            <span className="tabular-nums">
              Showing {ledgerVisible.length} of {ledgerFiltered.length}
            </span>
            {ledgerFiltered.length > 6 && (
              <button
                type="button"
                onClick={() => setShowAllLedger((v) => !v)}
                className="font-semibold text-[#F0B90B] hover:underline"
              >
                {showAllLedger ? 'Show Less' : 'View All'}
              </button>
            )}
          </div>
        </div>

        {/* Market Pulse (replaces the mockup's static news list with live data) */}
        <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6 xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px] leading-none text-[#F0B90B]">public</span>
              <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">Market Pulse</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ef4444] px-2.5 py-0.5 text-[11px] font-semibold text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              LIVE FEED
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {marketPulse.map((m) => {
              const up = Number(m.change_24h_pct || 0) >= 0;
              return (
                <button
                  key={m.symbol}
                  type="button"
                  onClick={() => onNavigate('spot', m.symbol)}
                  className="flex flex-col gap-1.5 rounded-lg border border-slate-800 bg-obsidian p-3.5 text-left transition-colors hover:border-cyan-border/60"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={`font-semibold tracking-wider ${
                        up ? 'text-[#10b981]' : 'text-[#ef4444]'
                      }`}
                    >
                      {up ? 'GAINER' : 'LOSER'}
                    </span>
                    <span className="text-slate-400 tabular-nums">
                      {m.symbol} • {timeAgo(m.updated_at)}
                    </span>
                  </div>
                  <h3 className="text-[13px] font-medium leading-snug text-slate-100">
                    {m.symbol} {up ? '+' : ''}
                    {Number(m.change_24h_pct || 0).toFixed(2)}% • $
                    {formatUsd(m.current_price, getPriceDecimals(m.current_price))}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    24h Volume {formatCompactVolume(m.turnover_24h).replace(/ Vol$/, '')}
                  </p>
                </button>
              );
            })}
            {marketPulse.length === 0 && (
              <p className="text-[12px] text-slate-400">Connecting to the live market feed…</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
