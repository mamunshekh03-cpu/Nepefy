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
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatUsd, getPriceDecimals, getQtyDecimals } from '../lib/api';
import { getCountryShortCode } from '../lib/countries';
import { formatFiatAmount, getCurrencyMeta } from '../lib/currencies';
import { positionLiquidationPrice } from '../lib/positionMath';
import type {
  CoinHolding,
  LedgerEntry,
  MarketPair,
  MarketTickPoint,
  PresaleTicket,
  SpotTrade,
  StakingDailyLog,
  StakingPosition,
  UserProfile,
} from '../types';
import { CryptoIcon } from './CryptoIcon';
import featureDeskImg from '../assets/images/crypto_global_desk_hero_1795978558377.jpg';
import featureMobileImg from '../assets/images/crypto_mobile_app_mockup_1795978557531.jpg';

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

const MOBILE_HOME_ACTIONS: {
  label: string;
  icon: string;
  tab: string;
  arg?: string;
  tone: 'primary' | 'default';
  dot?: boolean;
}[] = [
  { label: 'Deposit', icon: 'download', tab: 'funding', arg: 'DEPOSIT', tone: 'primary' },
  { label: 'Send', icon: 'send', tab: 'funding', arg: 'SEND', tone: 'primary' },
  { label: 'Withdraw', icon: 'upload', tab: 'funding', arg: 'WITHDRAW', tone: 'default' },
  { label: 'P2P', icon: 'swap_horiz', tab: 'p2p', tone: 'default' },
  { label: 'Spot', icon: 'candlestick_chart', tab: 'spot', tone: 'default' },
  { label: 'Earn', icon: 'savings', tab: 'staking', tone: 'primary' },
  { label: 'Jackpot', icon: 'casino', tab: 'rewards', tone: 'primary', dot: true },
  { label: 'Referral', icon: 'group_add', tab: 'referrals', tone: 'default' },
];

const MOBILE_HOME_MARKET_TABS = [
  { key: 'HOT', label: 'Hot' },
  { key: 'GAINERS', label: 'Gainers' },
  { key: 'VOL', label: '24h Vol' },
] as const;

const SPARK_WIDTH = 56;
const SPARK_HEIGHT = 22;

function buildSparkline(
  history: MarketTickPoint[] | undefined,
  currentPrice: number,
  change24hPct: number
): { line: string; area: string; lastX: number; lastY: number } | null {
  const prices: number[] = [];
  if (Array.isArray(history)) {
    for (const point of history) {
      const price = Number(point?.price);
      if (Number.isFinite(price) && price > 0) prices.push(price);
    }
  }
  const recent = prices.slice(-30);
  if (recent.length < 2) {
    const current = Number(currentPrice);
    if (!Number.isFinite(current) || current <= 0) return null;
    const pct = Number.isFinite(change24hPct) ? change24hPct : 0;
    const open = current / (1 + pct / 100);
    recent.length = 0;
    recent.push(Number.isFinite(open) && open > 0 ? open : current, current);
  }
  const min = Math.min(...recent);
  const max = Math.max(...recent);
  const span = max - min || Math.max(max * 0.001, 1e-12);
  const padY = 2.5;
  const innerH = SPARK_HEIGHT - padY * 2;
  const stepX = SPARK_WIDTH / (recent.length - 1);
  const points = recent.map((price, idx) => ({
    x: idx * stepX,
    y: padY + ((max - price) / span) * innerH,
  }));
  const line = points
    .map((point, idx) => `${idx === 0 ? 'M' : 'L'}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(' ');
  const last = points[points.length - 1];
  return {
    line,
    area: `${line} L${SPARK_WIDTH},${SPARK_HEIGHT} L0,${SPARK_HEIGHT} Z`,
    lastX: last.x,
    lastY: last.y,
  };
}

function MiniSparkline({
  history,
  currentPrice,
  change24hPct,
  isUp,
}: {
  history?: MarketTickPoint[];
  currentPrice: number;
  change24hPct: number;
  isUp: boolean;
}) {
  const chart = buildSparkline(history, currentPrice, change24hPct);
  if (!chart) {
    return <span className="inline-block h-[22px] w-[56px] shrink-0" aria-hidden="true" />;
  }
  const stroke = isUp ? '#059669' : '#ff6b6b';
  return (
    <svg
      viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
      width={SPARK_WIDTH}
      height={SPARK_HEIGHT}
      className="block shrink-0 overflow-visible"
      role="img"
      aria-label={isUp ? 'Price trending up' : 'Price trending down'}
    >
      <path d={chart.area} fill={stroke} fillOpacity="0.14" />
      <path
        d={chart.line}
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={chart.lastX} cy={chart.lastY} r="1.9" fill={stroke} />
    </svg>
  );
}

const FEATURE_BANNERS: Array<{
  tab: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  icon: string;
  image: string;
  imagePosition?: string;
}> = [
  {
    tab: 'spot',
    eyebrow: 'SPOT TRADING',
    title: 'Trade live markets',
    subtitle: 'Buy & sell 30 top coins with live charts and deep liquidity.',
    icon: 'candlestick_chart',
    image: featureDeskImg,
    imagePosition: '58% 56%',
  },
  {
    tab: 'staking',
    eyebrow: 'FIXED PLANS',
    title: 'Grow with fixed returns',
    subtitle: 'Stake USDT in fixed plans and earn steady daily profit.',
    icon: 'savings',
    image: featureMobileImg,
    imagePosition: '48% 46%',
  },
  {
    tab: 'presale',
    eyebrow: 'TOKEN LAUNCH',
    title: 'Join live IPO shares',
    subtitle: 'Get early access to promising token offerings.',
    icon: 'rocket_launch',
    image: featureDeskImg,
    imagePosition: '68% 48%',
  },
  {
    tab: 'p2p',
    eyebrow: 'P2P TRADING',
    title: 'P2P USDT trading',
    subtitle: 'Fast, secure transfers with flexible payment options.',
    icon: 'swap_horiz',
    image: featureMobileImg,
    imagePosition: '55% 52%',
  },
  {
    tab: 'rewards',
    eyebrow: 'LUCKY JACKPOT',
    title: 'Try your luck daily',
    subtitle: 'Buy tickets for a chance to win the live jackpot pool.',
    icon: 'confirmation_number',
    image: featureDeskImg,
    imagePosition: '46% 60%',
  },
  {
    tab: 'referrals',
    eyebrow: 'REFERRALS',
    title: 'Earn with your network',
    subtitle: 'Invite friends and earn rewards on every join.',
    icon: 'group_add',
    image: featureMobileImg,
    imagePosition: '42% 42%',
  },
  {
    tab: 'market',
    eyebrow: 'MARKETS',
    title: 'Track every market',
    subtitle: 'Explore live prices, gainers, losers and market trends.',
    icon: 'grid_view',
    image: featureDeskImg,
    imagePosition: '62% 50%',
  },
  {
    tab: 'funding',
    eyebrow: 'WALLET',
    title: 'Deposit, send & withdraw',
    subtitle: 'Manage deposits, withdrawals and transfers in one place.',
    icon: 'account_balance_wallet',
    image: featureMobileImg,
    imagePosition: '50% 50%',
  },
  {
    tab: 'history',
    eyebrow: 'HISTORY',
    title: 'See every transaction',
    subtitle: 'Track deposits, trades, staking, payouts and more.',
    icon: 'receipt_long',
    image: featureMobileImg,
    imagePosition: '58% 58%',
  },
  {
    tab: 'support',
    eyebrow: '24/7 SUPPORT',
    title: 'We are here to help',
    subtitle: 'Chat with our support team whenever you need assistance.',
    icon: 'support_agent',
    image: featureDeskImg,
    imagePosition: '52% 62%',
  },
];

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
  const [mobileMarketTab, setMobileMarketTab] = useState<'HOT' | 'GAINERS' | 'VOL' | 'ALL'>('HOT');
  const [mobileSearchQuery, setMobileSearchQuery] = useState('');
  const [mobileHideSmall, setMobileHideSmall] = useState(false);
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
    }, 4500);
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

  // Open leveraged positions are marked with each market's 24h price change
  // for the "Active Investments" card (live leveraged positions only). The
  // account-wide "Today's PnL" above instead uses actual mark-to-market PnL.
  const positionsChange24h = openPositions.reduce((acc, t) => {
    if (t.admin_override === 'FORCE_WIN') return acc + Number((t.amount_usd * 0.35).toFixed(2));
    if (t.admin_override === 'FORCE_LOSS') return acc + Number((-t.amount_usd * 0.45).toFixed(2));
    const r = marketBySymbol.get(t.symbol)?.change_24h_pct || 0;
    const directional = t.side === 'LONG' ? r : -r;
    return acc + Number(Math.max(-t.amount_usd, t.amount_usd * directional * 5).toFixed(2));
  }, 0);

  const rawTodayPnl = Number(
    (
      unrealizedPnl +       // actual mark-to-market PnL (includes red losses from open positions/holdings/limit sells)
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
  const bonusBalance = Number(user.bonus_balance || 0);
  const cashAndClaimable = user.main_balance + user.claimable_balance + Number(user.profit_balance || 0);
  const totalEquity = Number(
    (
      cashAndClaimable +
      bonusBalance +
      user.locked_balance +
      activeStakedPrincipal +
      presalePrincipal +
      portfolioValue +
      escrowedLimitSellValue +
      openPositionEquity
    ).toFixed(2)
  );
  const baseEquity = Number((totalEquity - todayPnl).toFixed(2));
  const fiatRatePerUsdt =
    countryShortCode === 'BDT' ? usdtBdtRate : getCurrencyMeta(countryShortCode).referenceRatePerUsdt;
  const totalEquityLocal = Number((totalEquity * fiatRatePerUsdt).toFixed(2));
  const todayPnlPctBase = baseEquity > 0 ? baseEquity : totalEquity;
  const todayPnlPct =
    todayPnlPctBase > 0 && Number.isFinite(todayPnl) ? Number(((todayPnl / todayPnlPctBase) * 100).toFixed(2)) : 0;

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
      { key: 'main', label: 'Main USDT', amount: Math.max(0, user.main_balance), barClass: 'bg-[#ffb732]' },
      { key: 'spot', label: 'Spot Assets', amount: Math.max(0, portfolioValue + escrowedLimitSellValue), barClass: 'bg-[#ffb732]' },
      {
        key: 'profit',
        label: activeStakedPrincipal > 0 ? 'Fixed Plan & Profit' : 'Fixed Plan Profit',
        amount: stakingTotal,
        barClass: 'bg-[#f4f5f7]',
      },
      { key: 'other', label: 'Escrow & Claimable', amount: Math.max(0, user.locked_balance + bonusBalance + user.claimable_balance + presalePrincipal + openPositionEquity), barClass: 'bg-[#059669]' },
    ];
    const sum = items.reduce((s, it) => s + it.amount, 0);
    return items.map((it) => ({
      ...it,
      pct: sum > 0 ? (it.amount / sum) * 100 : 0,
    }));
  }, [user.main_balance, user.profit_balance, user.locked_balance, user.claimable_balance, bonusBalance, activeStakedPrincipal, presalePrincipal, portfolioValue, escrowedLimitSellValue, openPositionEquity]);

  const desktopWatchMarkets = useMemo(() => markets.slice(0, 10), [markets]);

  const mobileMarketList = useMemo(() => {
    const q = mobileSearchQuery.trim().toLowerCase();
    let list = [...markets];
    if (q) {
      list = list.filter(
        (m) =>
          m.base_asset.toLowerCase().includes(q) ||
          m.symbol.toLowerCase().includes(q) ||
          String(m.name || '').toLowerCase().includes(q)
      );
    }
    if (mobileHideSmall) {
      list = list.filter((m) => Number(m.current_price || 0) >= 1);
    }
    if (mobileMarketTab === 'GAINERS') {
      list.sort((a, b) => b.change_24h_pct - a.change_24h_pct);
    } else if (mobileMarketTab === 'VOL') {
      list.sort((a, b) => Number(b.turnover_24h || 0) - Number(a.turnover_24h || 0));
    }
    return list;
  }, [markets, mobileMarketTab, mobileSearchQuery, mobileHideSmall]);

  const mobileMarkets = useMemo(
    () => (showAllMobileMarkets || mobileMarketTab === 'ALL' ? mobileMarketList : mobileMarketList.slice(0, 10)),
    [mobileMarketList, showAllMobileMarkets, mobileMarketTab]
  );

  // Build compact mobile SVG area chart path from the real equity chartSeries.
  const mobilePerfSvg = useMemo(() => {
    const pts = chartSeries.points;
    if (!pts || pts.length === 0) {
      return { line: 'M0,62 L340,62', area: 'M0,62 L340,62 L340,62 L0,62 Z', lastY: 62 };
    }
    const vals = pts.map((p) => Number(p.value || 0));
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const range = maxV - minV;
    const w = 340;
    const h = 72;
    const padY = 10;
    const coords = vals.map((v, i) => {
      const x = pts.length > 1 ? (i / (pts.length - 1)) * w : w;
      const y = range > 0 ? h - padY - ((v - minV) / range) * (h - padY * 2) : h - padY;
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
    });
    const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
    const area = `${line} L${coords[coords.length - 1].x},${h - padY} L0,${h - padY} Z`;
    return { line, area, lastY: coords[coords.length - 1].y };
  }, [chartSeries]);

  const portfolioTrendColor = chartSeries.periodDelta >= 0 ? '#059669' : '#ff6b6b';

  const maskBalance = (text: string) => (hideBalance ? '••••••' : text);
  const spotValue = portfolioValue + escrowedLimitSellValue;
  const shareOfEquity = (amount: number) =>
    totalEquity > 0 ? Math.max(0, Math.min(100, (amount / totalEquity) * 100)) : 0;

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
      {/* MOBILE RESPONSIVE PORTFOLIO HOME (< 1024px) — Stitch Screen 20 "Portfolio" */}
      <div className="mobile-home-amber lg:hidden flex flex-col w-full gap-3 pb-2">
        {/* Total Portfolio Overview Card */}
        <section className="rounded-xl bg-[#11141c] p-3.5 border border-[#262d3f] flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <span className="font-label text-[11px] text-[#b2b7c7] uppercase tracking-wider">
                Total Portfolio Value
              </span>
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                className="flex items-center justify-center text-[#b2b7c7] transition-colors hover:text-[#ffb732] active:scale-95"
              >
                <span className="material-symbols-outlined text-[15px] leading-none">
                  {hideBalance ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
            <div
              className={`flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 border font-label text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                todayPnl >= 0
                  ? 'bg-[#059669]/15 text-[#059669] border-[#059669]/25'
                  : 'bg-[#ff6b6b]/15 text-[#ff6b6b] border-[#ff6b6b]/25'
              }`}
            >
              <span className="material-symbols-outlined text-[13px] leading-none">
                {todayPnl >= 0 ? 'trending_up' : 'trending_down'}
              </span>
              <span>
                {hideBalance
                  ? '••'
                  : `${formatSignedUsd(todayPnl)} (${todayPnlPct >= 0 ? '+' : ''}${todayPnlPct.toFixed(1)}%)`}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display text-[26px] leading-tight text-[#f4f5f7] font-bold tracking-tight tabular-nums">
                {hideBalance ? '••••••••' : `$${formatUsd(totalEquity)}`}
              </span>
              <span className="font-label text-[11px] text-[#b2b7c7] font-medium">USDT</span>
            </div>
            {!hideBalance && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#b2b7c7] font-medium tabular-nums">
                <span>
                  ≈ {formatFiatAmount(totalEquityLocal, countryShortCode)} {countryShortCode}
                </span>
                <span className="text-[#262d3f]">•</span>
                <span className="text-[#ffb732] font-semibold">
                  {btcEquivalent.toFixed(4)} BTC
                </span>
              </div>
            )}
          </div>

          {/* Real Portfolio Performance Chart */}
          <div className="flex flex-col gap-2">
            <div className="relative w-full rounded-lg bg-[#0a0c10]/75 border border-[#262d3f]/70 overflow-hidden">
              <div className="h-[80px] w-full overflow-hidden pt-1">
                <svg
                  className="w-full h-full overflow-visible block"
                  viewBox="0 0 340 72"
                  preserveAspectRatio="none"
                  aria-label="Portfolio performance chart"
                >
                  <defs>
                    <linearGradient id="mobilePortfolioAreaGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={portfolioTrendColor} stopOpacity="0.32" />
                      <stop offset="60%" stopColor={portfolioTrendColor} stopOpacity="0.08" />
                      <stop offset="100%" stopColor={portfolioTrendColor} stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <line x1="0" x2="340" y1="62" y2="62" stroke="#1e293b" strokeWidth="1" />
                  <path d={mobilePerfSvg.area} fill="url(#mobilePortfolioAreaGrad)" />
                  <path
                    d={mobilePerfSvg.line}
                    fill="none"
                    stroke={portfolioTrendColor}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="340" cy={mobilePerfSvg.lastY} r="4" fill={portfolioTrendColor} stroke="#0a0c10" strokeWidth="2" />
                </svg>
              </div>
              <div className="absolute inset-0 flex items-center justify-between px-2 py-0.5 pointer-events-none text-[10px] tabular-nums leading-tight">
                <span className="text-[#b2b7c7]">{hideBalance ? '•••' : `$${formatUsd(chartSeries.minVal || 0)}`}</span>
                <span className="text-[#b2b7c7]">{hideBalance ? '•••' : `$${formatUsd(chartSeries.maxVal || 0)}`}</span>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-[11px] text-[#b2b7c7] tabular-nums">
                {chartRange} Growth{' '}
                {!hideBalance && (
                  <strong
                    className={
                      chartSeries.periodDelta >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                    }
                  >
                    {chartSeries.periodDelta >= 0 ? '+' : ''}
                    {chartSeries.periodPct.toFixed(1)}%
                  </strong>
                )}
              </span>
              <div className="flex items-center gap-0.5 bg-[#0a0c10] p-0.5 rounded-lg border border-[#262d3f]/80">
                {(['24H', '7D', '30D'] as EquityRange[]).map((tf) => {
                  const active = chartRange === tf;
                  return (
                    <button
                      key={`mob-tf-${tf}`}
                      type="button"
                      onClick={() => setChartRange(tf)}
                      className={`px-2.5 py-1 rounded-md font-label text-[11px] transition-colors ${
                        active
                          ? 'bg-[#ffb732] text-[#14161c] font-semibold'
                          : 'text-[#b2b7c7] hover:text-[#f4f5f7] font-medium'
                      }`}
                    >
                      {tf}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Available vs Locked / Staked */}
          <div className="grid grid-cols-2 gap-2.5 rounded-lg bg-[#0a0c10]/70 px-2.5 py-1.5 border border-[#262d3f]/60">
            <div className="flex flex-col">
              <span className="font-label text-[11px] text-[#b2b7c7]">Available Balance</span>
              <span className="font-body text-[13px] text-[#ffb732] font-semibold tabular-nums">
                {hideBalance ? '••••' : `$${formatUsd(user.main_balance)}`}
              </span>
            </div>
            <div className="flex flex-col border-l border-[#262d3f]/60 pl-2.5">
              <span className="font-label text-[11px] text-[#b2b7c7]">Locked / Staked</span>
              <span className="font-body text-[13px] text-[#f4f5f7] font-semibold tabular-nums">
                {hideBalance
                  ? '••••'
                  : `$${formatUsd(Math.max(0, totalEquity - user.main_balance))}`}
              </span>
            </div>
          </div>

          {/* Allocation Segmented Bar */}
          <div className="flex flex-col gap-1.5">
            <div className="w-full h-1.5 rounded-full bg-[#0a0c10] overflow-hidden flex gap-0.5">
              {allocationItems.map((it, idx) => (
                <div
                  key={it.key}
                  className={`h-full ${idx === 0 ? 'rounded-l-full' : ''} ${
                    idx === allocationItems.length - 1 ? 'rounded-r-full' : ''
                  } ${
                    it.key === 'main'
                      ? 'bg-[#ffb732]'
                      : it.key === 'spot'
                        ? 'bg-[#059669]'
                        : it.key === 'profit'
                          ? 'bg-[#e59e1b]'
                          : 'bg-[#b2b7c7]'
                  }`}
                  style={{ width: `${it.pct}%` }}
                />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
              {allocationItems.map((it) => (
                <div key={`legend-${it.key}`} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[#b2b7c7] truncate">
                    <span
                      className={`w-1.5 h-1.5 shrink-0 rounded-full ${
                        it.key === 'main'
                          ? 'bg-[#ffb732]'
                          : it.key === 'spot'
                            ? 'bg-[#059669]'
                            : it.key === 'profit'
                              ? 'bg-[#e59e1b]'
                              : 'bg-[#b2b7c7]'
                      }`}
                    />
                    <span className="truncate">{it.label}</span>
                  </span>
                  <span className="text-[#f4f5f7] font-medium tabular-nums shrink-0">
                    {hideBalance ? '••' : `$${formatUsd(it.amount)}`}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Actions: Deposit / Send / P2P */}
          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('funding', 'DEPOSIT')}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-[#ffb732] text-[#14161c] font-semibold transition-transform active:scale-95"
            >
              <span className="material-symbols-outlined text-[17px] leading-none">arrow_downward</span>
              <span className="font-label text-[12px] font-semibold">Deposit</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('funding', 'SEND')}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-[#171b26] hover:bg-[#1e2433] text-[#f4f5f7] border border-[#262d3f] transition-transform active:scale-95"
            >
              <span className="material-symbols-outlined text-[17px] text-[#ffb732] leading-none">send</span>
              <span className="font-label text-[12px] font-medium">Send</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('p2p')}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-lg bg-[#171b26] hover:bg-[#1e2433] text-[#f4f5f7] border border-[#262d3f] transition-transform active:scale-95"
            >
              <span className="material-symbols-outlined text-[17px] text-[#ffb732] leading-none">currency_exchange</span>
              <span className="font-label text-[12px] font-medium">P2P</span>
            </button>
          </div>
        </section>

        {/* Quick Access Main Features (3x2 grid — Stitch Screen 20) */}
        <section className="rounded-xl bg-[#11141c] p-3 border border-[#262d3f] flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-[13px] text-[#f4f5f7] font-semibold">Quick Access</h2>
            <button
              type="button"
              onClick={() => onNavigate('funding', 'WITHDRAW')}
              className="font-label text-[11px] text-[#ffb732] font-medium"
            >
              Withdraw →
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { label: 'Trade', icon: 'candlestick_chart', tab: 'spot', tone: 'green' as const },
              { label: 'Yield Plan', icon: 'savings', tab: 'staking', tone: 'gold' as const },
              { label: 'IPO Shares', icon: 'rocket_launch', tab: 'presale', tone: 'gold' as const },
              { label: 'Jackpot', icon: 'emoji_events', tab: 'rewards', tone: 'gold' as const },
              { label: 'Referral', icon: 'group_add', tab: 'referrals', tone: 'green' as const },
              { label: 'History', icon: 'history', tab: 'history', tone: 'muted' as const },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate(item.tab)}
                className="flex flex-col items-center gap-1 py-2 px-1.5 rounded-lg bg-[#0a0c10]/80 hover:bg-[#171b26] border border-[#262d3f]/60 hover:border-[#ffb732]/40 transition-all active:scale-95"
              >
                <span
                  className={`w-8 h-8 rounded-full flex items-center justify-center ${
                    item.tone === 'green'
                      ? 'bg-[#059669]/15 text-[#059669]'
                      : item.tone === 'gold'
                        ? 'bg-[#ffb732]/15 text-[#ffb732]'
                        : 'bg-[#171b26] text-[#b2b7c7]'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px] leading-none">
                    {item.icon}
                  </span>
                </span>
                <span className="font-label text-[11px] text-[#f4f5f7] font-medium whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </section>

        {/* Feature Slider Banner */}
        <section
          aria-label="Nepefy feature highlights"
          className="relative overflow-hidden rounded-xl bg-[#11141c] border border-[#262d3f]"
        >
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
                  aria-label={`Open ${banner.title}`}
                  className="relative flex w-full min-w-full max-w-full shrink-0 basis-full items-center justify-between gap-3 overflow-hidden px-4 py-3 text-left"
                >
                  <span className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#ffb732]/15 via-transparent to-transparent" />
                  <span className="relative z-10 flex min-w-0 flex-1 flex-col">
                    <span className="inline-flex max-w-full items-center gap-1.5 text-[10px] font-bold uppercase leading-[12px] tracking-[0.14em] text-[#ffb732]">
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ffb732]" />
                      <span className="truncate">{banner.eyebrow}</span>
                    </span>
                    <span className="mt-1 line-clamp-2 text-[15px] font-bold leading-[20px] text-[#f4f5f7]">
                      {banner.title}
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-[11px] leading-[15px] text-[#b2b7c7]">
                      {banner.subtitle}
                    </span>
                    <span className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold leading-[14px] text-[#ffb732]">
                      Explore
                      <span className="material-symbols-outlined text-[14px] leading-none">
                        arrow_forward
                      </span>
                    </span>
                  </span>
                  <span className="relative z-10 block h-[82px] w-[98px] shrink-0 overflow-hidden rounded-xl border border-[#7c622e]/60 bg-[#171b26] min-[380px]:w-[110px]">
                    <img
                      src={banner.image}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      loading="lazy"
                      decoding="async"
                      className="absolute inset-0 h-full w-full scale-105 object-cover"
                      style={{ objectPosition: banner.imagePosition || 'center' }}
                    />
                    <span className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#0a0c10]/85 via-[#0a0c10]/10 to-[#ffb732]/15" />
                    <span className="absolute bottom-1.5 left-1.5 flex h-7 w-7 items-center justify-center rounded-lg border border-[#7c622e] bg-[#363022]/90 text-[#ffb732] backdrop-blur-sm">
                      <span className="material-symbols-outlined text-[16px] leading-none">
                        {banner.icon}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-white/10 px-4 py-1.5">
            <div className="-my-1 flex items-center gap-0.5">
              {FEATURE_BANNERS.map((banner, idx) => (
                <button
                  key={`banner-dot-${banner.tab}`}
                  type="button"
                  onClick={() => setFeatureBannerIdx(idx)}
                  aria-label={`Show ${banner.title} banner`}
                  aria-current={idx === featureBannerIdx}
                  className="inline-flex h-7 min-w-[18px] items-center justify-center"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all ${
                      idx === featureBannerIdx ? 'w-4 bg-[#ffb732]' : 'w-1.5 bg-[#b2b7c7]/40'
                    }`}
                  />
                </button>
              ))}
            </div>
            <span className="shrink-0 text-[10px] font-medium leading-[12px] text-[#b2b7c7] font-mono-tabular">
              {featureBannerIdx + 1}/{FEATURE_BANNERS.length}
            </span>
          </div>
        </section>

        {/* Market Filter Tabs & Search (Stitch Screen 20) */}
        <section className="flex flex-col gap-2">
          <div className="grid grid-cols-4 gap-1 bg-[#0a0c10] p-1 rounded-xl border border-[#262d3f]">
            {(
              [
                { key: 'HOT', label: 'Hot' },
                { key: 'GAINERS', label: 'Gainer' },
                { key: 'VOL', label: '24h Vol' },
                { key: 'ALL', label: 'View All' },
              ] as const
            ).map((tab) => {
              const active = mobileMarketTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    setMobileMarketTab(tab.key);
                    if (tab.key === 'ALL') setShowAllMobileMarkets(true);
                  }}
                  className={`py-2 rounded-lg font-label text-[11px] transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#ffb732] text-[#14161c] font-semibold'
                      : 'text-[#b2b7c7] hover:text-[#f4f5f7] font-medium'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1">
              <span className="material-symbols-outlined text-[16px] text-[#b2b7c7] absolute left-2.5 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                value={mobileSearchQuery}
                onChange={(e) => setMobileSearchQuery(e.target.value)}
                placeholder="Search coin or token"
                className="w-full h-9 bg-[#11141c] text-[#f4f5f7] placeholder:text-[#8a91a4] rounded-lg pl-8 pr-3 text-[12px] border border-[#262d3f] focus:outline-none focus:border-[#ffb732] transition-colors"
              />
            </div>
            <button
              type="button"
              onClick={() => setMobileHideSmall((v) => !v)}
              className={`h-9 px-2.5 rounded-lg border flex items-center gap-1 text-[11px] shrink-0 transition-colors ${
                mobileHideSmall
                  ? 'bg-[#363022] border-[#7c622e] text-[#ffb732]'
                  : 'bg-[#11141c] border-[#262d3f] text-[#b2b7c7] hover:text-[#f4f5f7]'
              }`}
            >
              <span className="material-symbols-outlined text-[15px]">
                {mobileHideSmall ? 'check_box' : 'check_box_outline_blank'}
              </span>
              <span>Hide &lt;$1</span>
            </button>
          </div>
        </section>

        {/* Market List (divided Stitch card) */}
        <section className="rounded-xl bg-[#11141c] border border-[#262d3f] divide-y divide-[#262d3f]/60 overflow-hidden">
          {mobileMarkets.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12px] leading-[16px] text-[#b2b7c7]">
              No coins match your filter.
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
                  className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors hover:bg-[#171b26] active:bg-[#171b26]"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <CryptoIcon
                      symbol={m.base_asset}
                      className="h-8 w-8 shrink-0 rounded-full bg-[#171b26]"
                    />
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-display text-[13px] text-[#f4f5f7] font-bold whitespace-nowrap">
                          {m.base_asset}
                        </span>
                        <span
                          className={`text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                            isUp ? 'text-[#059669]' : 'text-[#ff6b6b]'
                          }`}
                        >
                          {isUp ? '+' : ''}
                          {m.change_24h_pct.toFixed(2)}%
                        </span>
                      </div>
                      <span className="text-[11px] text-[#b2b7c7] truncate">
                        {m.name || m.symbol} • {formatCompactVolume(m.turnover_24h)}
                      </span>
                    </div>
                  </div>
                  <MiniSparkline
                    history={m.history}
                    currentPrice={m.current_price}
                    change24hPct={m.change_24h_pct}
                    isUp={isUp}
                  />
                  <div className="flex flex-col items-end shrink-0">
                    <span className="font-body text-[13px] text-[#f4f5f7] font-semibold tabular-nums whitespace-nowrap">
                      ${formatUsd(m.current_price, pDec)}
                    </span>
                    <span className="text-[11px] text-[#b2b7c7] tabular-nums whitespace-nowrap">
                      USDT
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </section>

        {mobileMarketList.length > 10 && mobileMarketTab !== 'ALL' && (
          <button
            type="button"
            onClick={() => setShowAllMobileMarkets((v) => !v)}
            className="flex w-full items-center justify-center gap-1 rounded-xl border border-[#7c622e]/60 bg-[#363022] py-2.5 text-[12px] font-semibold leading-[16px] text-[#ffb732] transition-transform active:scale-[0.99]"
          >
            {showAllMobileMarkets
              ? 'Show Less'
              : `View All ${mobileMarketList.length} Coins`}
            <span
              className={`material-symbols-outlined text-[16px] leading-none transition-transform ${
                showAllMobileMarkets ? 'rotate-180' : ''
              }`}
            >
              expand_more
            </span>
          </button>
        )}
      </div>

      {/* DESKTOP OVERVIEW (>= 1024px): PORTFOLIO COMMAND CENTER */}
      <div className="obsidian-dashboard hidden lg:block space-y-5">
        {/* Command Header Bar */}
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#16181f]/40 bg-[#030304] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[24px] leading-[32px] font-bold tracking-tight text-slate-50">Portfolio Overview</h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full border border-[#16181f] bg-[#0a0b0e] px-2.5 py-0.5 text-[11px] leading-[14px] font-medium ${
                  isVerified ? 'text-[#059669]' : 'text-[#ffb732]'
                }`}
              >
                <ShieldCheck className="h-3 w-3 shrink-0" />
                {isVerified ? 'KYC Verified' : 'KYC Pending'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border border-[#16181f] bg-[#0a0b0e] px-2.5 py-0.5 text-[11px] leading-[14px] font-medium ${
                  user.two_fa_enabled ? 'text-[#ffb732]' : 'text-slate-400'
                }`}
              >
                <span className="material-symbols-outlined text-[13px] leading-none">lock</span>
                {user.two_fa_enabled ? '2FA Active' : '2FA Off'}
              </span>
              <button
                type="button"
                onClick={handleCopyId}
                title="Copy Account ID"
                className="inline-flex items-center gap-1 rounded-full border border-[#16181f] bg-[#0a0b0e] px-2.5 py-0.5 text-[11px] leading-[14px] font-medium text-slate-400 transition-colors hover:text-slate-50"
              >
                <span className="font-mono-tabular">UID {accountId}</span>
                {copiedId ? <Check className="h-3 w-3 text-[#059669]" /> : <Copy className="h-3 w-3" />}
              </button>
            </div>
            <p className="mt-0.5 text-[12px] leading-[16px] text-slate-400">
              Real-time asset valuation, yield performance, custody allocation, and market execution
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="hidden items-center gap-2 text-[11px] leading-[14px] font-medium text-slate-400 xl:inline-flex">
              <span className="h-2 w-2 rounded-full bg-[#059669]" />
              Mainnet Operational
              <span className="text-[#0a0b0e]">•</span>
              <span className="font-mono-tabular text-slate-50">UTC {utcClock}</span>
            </div>
          </div>
        </section>

        {claimMessage && (
          <div className="flex items-center justify-between rounded-xl border border-[#059669]/30 bg-[#059669]/10 px-4 py-3 text-xs text-[#059669]">
            <span>{claimMessage}</span>
            <button onClick={() => setClaimMessage(null)} className="font-semibold text-[#f4f5f7] hover:underline">
              Dismiss
            </button>
          </div>
        )}

        {/* ROW 1: Balance & Custody (5) + Portfolio Performance (4) + Active Vaults (3) */}
        <section className="grid grid-cols-12 items-stretch gap-5">
          {/* Balance + custody + allocation */}
          <div className="col-span-5 flex flex-col justify-between gap-4 rounded-xl border border-[#16181f]/50 bg-[#030304] p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] leading-[16px] font-semibold uppercase tracking-wider text-[#ffb732]">Estimated Total Balance</span>
                  <button
                    type="button"
                    onClick={() => setHideBalance((v) => !v)}
                    aria-label={hideBalance ? 'Show balances' : 'Hide balances'}
                    title={hideBalance ? 'Show balances' : 'Hide balances'}
                    className="rounded-md p-1 text-slate-400 transition-colors hover:bg-[#0a0b0e] hover:text-[#ffb732]"
                  >
                    {hideBalance ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[32px] leading-[40px] font-bold tracking-tight text-slate-50 font-mono-tabular">
                    {maskBalance(`$${formatUsd(totalEquity)}`)}
                  </span>
                  <span className="text-[14px] leading-[20px] font-semibold text-[#ffb732]">USDT</span>
                </div>
              </div>

              <div className="shrink-0 text-right">
                <div className="text-[11px] leading-[14px] text-slate-400">Daily Profit</div>
                <div
                  className={`mt-0.5 text-[18px] leading-[24px] font-semibold font-mono-tabular ${
                    stakingProfitToday >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                  }`}
                >
                  {hideBalance ? '••••' : formatSignedUsd(stakingProfitToday)}
                </div>
                <div className="text-[10px] leading-[14px] text-slate-400">00:00 UTC</div>
              </div>
            </div>

            {/* Equivalent value + Live PnL (single line) */}
            <div className="-mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] leading-[16px] text-slate-400 font-mono-tabular">
              <div className="flex flex-wrap items-center gap-1.5">
                {btcEquivalent > 0 && (
                  <span>≈ {hideBalance ? '••••' : `${btcEquivalent.toFixed(6)} BTC`}</span>
                )}
                {!hideBalance && countryShortCode !== 'USD' && (
                  <>
                    <span aria-hidden="true">•</span>
                    <span className="font-semibold text-slate-50">
                      ≈ {formatFiatAmount(totalEquityLocal, countryShortCode)} {countryShortCode}
                    </span>
                  </>
                )}
              </div>
              <span
                className={`inline-flex items-center gap-1 text-[11px] leading-[14px] font-semibold font-mono-tabular ${
                  livePnl >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                }`}
              >
                {livePnl >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                Live PnL{' '}
                {hideBalance ? '••••' : `${formatSignedUsd(livePnl)} (${livePnlPct >= 0 ? '+' : ''}${livePnlPct.toFixed(2)}%)`}
              </span>
            </div>

            {/* Custody accounts */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#16181f] bg-[#0a0b0e] px-3 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-slate-400">Main (USDT)</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-slate-50 font-mono-tabular">
                    {maskBalance(`$${formatUsd(user.main_balance)}`)}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] leading-[14px] font-semibold text-[#ffb732]">
                  {shareOfEquity(user.main_balance).toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#16181f] bg-[#0a0b0e] px-3 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-slate-400">Spot Holdings</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-slate-50 font-mono-tabular">
                    {maskBalance(`$${formatUsd(spotValue)}`)}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] leading-[14px] font-semibold text-[#ffb732]">
                  {shareOfEquity(spotValue).toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#16181f] bg-[#0a0b0e] px-3 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-slate-400">Fixed Plan &amp; Profit</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-[#059669] font-mono-tabular">
                    {maskBalance(`$${formatUsd(activeStakedPrincipal + Number(user.profit_balance || 0))}`)}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] leading-[14px] font-semibold text-[#059669]">
                  {shareOfEquity(activeStakedPrincipal + Number(user.profit_balance || 0)).toFixed(0)}%
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#16181f] bg-[#0a0b0e] px-3 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-[11px] leading-[14px] text-slate-400">Claimable</div>
                  <div className="mt-0.5 truncate text-[16px] leading-[22px] font-semibold text-[#ffb732] font-mono-tabular">
                    {maskBalance(`$${formatUsd(user.claimable_balance)}`)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClaim}
                  disabled={claiming || user.claimable_balance <= 0}
                  className="inline-flex h-6 shrink-0 items-center gap-1 rounded bg-[#ffb732] px-2 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#ffb732] disabled:bg-[#0a0b0e] disabled:text-[#a1a5b4]"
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
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] leading-[14px] text-slate-400">
                <span>
                  Active Plans: <strong className="font-semibold text-slate-50">{activeStakingPlans} Vaults</strong>
                </span>
                <span>
                  Escrow Hold: <strong className="font-semibold text-slate-50">{maskBalance(`$${formatUsd(user.locked_balance)}`)}</strong>
                </span>
                <span>
                  Referral Earned:{' '}
                  <strong className="font-semibold text-[#059669]">{hideBalance ? '••••' : `+$${formatUsd(referralEarned)}`}</strong>
                </span>
              </div>
            </div>
          </div>

          {/* Portfolio Performance */}
          <div className="col-span-4 flex flex-col gap-3 rounded-xl border border-[#16181f] bg-[#030304] p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-[16px] leading-[22px] font-semibold text-slate-50">Portfolio Performance</h2>
                <div
                  className={`mt-0.5 text-[11px] leading-[14px] font-medium font-mono-tabular ${
                    chartSeries.periodDelta >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                  }`}
                >
                  {chartRange} Change:{' '}
                  {hideBalance
                    ? '••••'
                    : `${formatSignedUsd(chartSeries.periodDelta)} (${chartSeries.periodDelta >= 0 ? '+' : ''}${chartSeries.periodPct.toFixed(1)}%)`}
                </div>
              </div>
              <div className="inline-flex shrink-0 rounded-lg border border-[#16181f] bg-black/40 p-0.5">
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
                        ? 'bg-[#09242e] text-[#ffb732] border border-[#16181f]/60'
                        : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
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
                const strokeColor = chartSeries.periodDelta >= 0 ? '#059669' : '#ff6b6b';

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
                        className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-[#16181f] bg-[#0a0b0e] px-2.5 py-1 text-xs font-mono-tabular text-[#f4f5f7] shadow-md"
                        style={{
                          left: `${Math.min(Math.max((hoveredPt.x / w) * 100, 12), 82)}%`,
                        }}
                      >
                        <span className="mr-1.5 text-[#a1a5b4]">{hoveredPt.label}</span>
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
                            stroke={i === yTicks.length - 1 ? '#1e293b' : '#111827'}
                            strokeDasharray={i === yTicks.length - 1 ? undefined : '3 3'}
                            strokeWidth="1"
                          />
                          <text
                            x={w}
                            y={tk.y + 3}
                            textAnchor="end"
                            className="fill-[#a1a5b4] text-xs font-mono-tabular"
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
                          stroke="#94a3b8"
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
                        <circle cx={activePt.x} cy={activePt.y} r="4" fill={strokeColor} stroke="#07090e" strokeWidth="2" />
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
                      className="flex items-center justify-between text-[11px] font-mono-tabular text-[#a1a5b4]"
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

            <div className="grid grid-cols-3 gap-2 border-t border-[#16181f] pt-2.5">
              <div>
                <div className="text-[10px] leading-[14px] text-slate-400">Unrealized PnL</div>
                <div
                  className={`mt-0.5 text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                    unrealizedPnl >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                  }`}
                >
                  {hideBalance ? '••••' : formatSignedUsd(unrealizedPnl)}
                </div>
              </div>
              <div>
                <div className="text-[10px] leading-[14px] text-slate-400">Realized Today</div>
                <div
                  className={`mt-0.5 text-[12px] leading-[16px] font-semibold font-mono-tabular ${
                    cleanRealizedTodayPnl >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                  }`}
                >
                  {hideBalance ? '••••' : formatSignedUsd(cleanRealizedTodayPnl)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] leading-[14px] text-slate-400">Spot Value</div>
                <div className="mt-0.5 text-[12px] leading-[16px] font-semibold text-slate-50 font-mono-tabular">
                  {maskBalance(`$${formatUsd(spotValue)}`)}
                </div>
              </div>
            </div>
          </div>

          {/* Active Vaults */}
          <div className="col-span-3 flex flex-col justify-between gap-3 rounded-xl border border-[#16181f] bg-[#030304] p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] leading-[22px] font-semibold text-slate-50">Active Vaults</h2>
              <button
                type="button"
                onClick={() => onNavigate('staking')}
                className="whitespace-nowrap text-[11px] font-semibold text-[#ffb732] transition-colors hover:text-[#22d3ee]"
              >
                Manage →
              </button>
            </div>

            <div className="space-y-2.5">
              {activeStakingPositions.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#16181f] bg-[#0a0b0e] px-3 py-4 text-center">
                  <p className="text-[11px] leading-[14px] text-slate-400">No active vaults yet.</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('staking')}
                    className="mt-2 h-7 rounded-md bg-[#ffb732] px-2.5 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#ffb732]"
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
                    <div key={p.id} className="space-y-1.5 rounded-lg border border-[#16181f] bg-[#0a0b0e] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[12px] leading-[16px] font-semibold text-slate-50">
                          {p.duration_months} Months Vault
                        </span>
                        <span
                          className={`shrink-0 font-mono-tabular text-[11px] leading-[14px] font-semibold ${
                            i === 0 ? 'text-[#059669]' : 'text-[#ffb732]'
                          }`}
                        >
                          +{p.annual_roi_pct.toFixed(1)}% APY
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] leading-[14px] text-slate-400 font-mono-tabular">
                        <span>{maskBalance(`$${formatUsd(p.principal_amount)} USDT`)}</span>
                        <span>
                          {pct.toFixed(0)}% ({elapsedDays}/{totalDays}d)
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/60">
                        <div
                          className={`h-full rounded-full ${i === 0 ? 'bg-[#059669]' : 'bg-[#ffb732]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="space-y-2 border-t border-[#16181f] pt-2">
              <div className="flex items-center justify-between gap-2 text-[11px] leading-[14px]">
                <span className="text-slate-400">Next Payout</span>
                <span className="whitespace-nowrap font-mono-tabular font-semibold text-[#ffb732]">
                  {nextPayoutPosition ? formatCountdown(nextPayoutPosition.next_payout_at) : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[#16181f] bg-black/40 px-3 py-2">
                <div className="min-w-0">
                  <div className="text-[10px] leading-[14px] text-slate-400">Invite Code</div>
                  <div className="truncate text-[12px] leading-[16px] font-semibold text-slate-50 font-mono-tabular">
                    {user.referral_code || accountId}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyRef}
                  className="h-7 shrink-0 rounded-md bg-[#ffb732] px-2.5 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#ffb732]"
                >
                  {copiedRef ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ROW 2: Markets / Holdings / Staking (7) + Recent Activity & Ecosystem (5) */}
        <section className="grid grid-cols-12 items-stretch gap-5">
          <div className="col-span-7 flex flex-col overflow-hidden rounded-xl border border-[#16181f] bg-[#030304]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#16181f] px-5 py-3.5">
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
                        ? 'bg-[#09242e] text-[#ffb732] border border-[#16181f]/60 font-bold'
                        : 'bg-[#0a0b0e] text-slate-400 hover:text-slate-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('spot')}
                className="whitespace-nowrap text-[11px] font-semibold text-[#ffb732] transition-colors hover:text-[#22d3ee]"
              >
                All Markets →
              </button>
            </div>

            {overviewTab === 'MARKETS' && (
              <div className="overview-table-scroll flex-1 overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#16181f] bg-[#000000] text-[11px] leading-[14px] font-medium text-slate-400">
                      <th className="px-5 py-2.5 text-left">Pair</th>
                      <th className="px-3 py-2.5 text-right">Last Price</th>
                      <th className="px-3 py-2.5 text-right">24h Change</th>
                      <th className="px-3 py-2.5 text-right">24h Volume</th>
                      <th className="px-5 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#0a0b0e] font-mono-tabular">
                    {desktopWatchMarkets.slice(0, 6).map((m) => {
                      const pDec = getPriceDecimals(m.current_price);
                      const up = m.change_24h_pct >= 0;
                      return (
                        <tr key={m.symbol} className="transition-colors hover:bg-[#0a0b0e]/60">
                          <td className="px-5 py-2.5">
                            <div className="flex items-center gap-2">
                              <CryptoIcon symbol={m.base_asset} size="xs" />
                              <div className="min-w-0 whitespace-nowrap text-[12px] leading-[16px]">
                                <span className="font-semibold text-slate-50">{m.symbol}</span>{' '}
                                <span className="font-body-sm text-slate-400">{m.name || m.base_asset}</span>
                              </div>
                            </div>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right text-[12px] leading-[16px] font-semibold text-slate-50">
                            ${formatUsd(m.current_price, pDec)}
                          </td>
                          <td
                            className={`whitespace-nowrap px-3 py-2.5 text-right text-[12px] leading-[16px] font-semibold ${
                              up ? 'text-[#059669]' : 'text-[#ff6b6b]'
                            }`}
                          >
                            {up ? '+' : ''}
                            {m.change_24h_pct.toFixed(2)}%
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right text-[12px] leading-[16px] text-slate-400">
                            {formatCompactVolume(m.turnover_24h)}
                          </td>
                          <td className="whitespace-nowrap px-5 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => onNavigate('spot', m.symbol)}
                              className="rounded-md bg-[#09242e] px-3 py-1 text-[11px] leading-[14px] font-semibold text-[#ffb732] transition-colors hover:bg-[#0a0b0e]"
                            >
                              Spot Trading
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {desktopWatchMarkets.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-5 py-8 text-center text-[12px] text-slate-400">
                          No markets available right now.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {overviewTab === 'HOLDINGS' && (
              <div className="overview-table-scroll flex-1 overflow-x-auto">
                {holdings.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full border border-[#16181f] bg-[#0a0b0e] text-[#ffb732]">
                      <Coins className="h-5 w-5" />
                    </div>
                    <div className="max-w-xs space-y-1">
                      <div className="text-sm font-semibold text-[#f4f5f7]">No active spot coin holdings</div>
                      <div className="text-xs text-[#a1a5b4]">
                        Buy BTC, ETH, SOL, or 25+ listed pairs to track live valuation and P&amp;L here.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('spot', 'BTC/USDT')}
                      className="h-9 whitespace-nowrap rounded-lg bg-[#ffb732] px-4 text-xs font-bold text-[#000000] transition-colors hover:bg-[#ffb732]"
                    >
                      Buy First Asset
                    </button>
                  </div>
                ) : (
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#16181f] bg-[#000000] text-[11px] leading-[14px] font-medium text-slate-400">
                        <th className="px-5 py-2.5">Asset</th>
                        <th className="px-3 py-2.5 text-right">Quantity</th>
                        <th className="px-3 py-2.5 text-right">Entry / Mark</th>
                        <th className="px-3 py-2.5 text-right">Value &amp; PnL</th>
                        <th className="px-5 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0a0b0e] font-mono-tabular text-xs">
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
                            className="group cursor-pointer transition-colors hover:bg-[#0a0b0e]/70"
                          >
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2.5">
                                <CryptoIcon symbol={h.asset} size="sm" />
                                <div>
                                  <div className="flex items-center gap-1.5 font-bold text-[#f4f5f7]">
                                    <span>{h.asset}</span>
                                    <span
                                      className={`text-xs font-semibold font-mono-tabular ${
                                        changePct >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                                      }`}
                                    >
                                      {changePct >= 0 ? '+' : ''}
                                      {changePct.toFixed(2)}%
                                    </span>
                                  </div>
                                  <div className="text-xs text-[#a1a5b4]">{market?.name || sym}</div>
                                </div>
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-[#f4f5f7]">
                              {hideBalance ? '••••' : h.quantity.toFixed(getQtyDecimals(mark))}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              <div className="font-semibold text-[#f4f5f7]">
                                ${formatUsd(mark, getPriceDecimals(mark))}
                              </div>
                              <div className="text-xs text-[#a1a5b4]">
                                Entry ${formatUsd(h.avg_entry_price, getPriceDecimals(h.avg_entry_price))}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-right">
                              <div className="font-bold text-[#f4f5f7]">{maskBalance(`$${formatUsd(val)}`)}</div>
                              <div className={`text-xs font-semibold ${pnlUsd >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'}`}>
                                {hideBalance
                                  ? '••••'
                                  : `${formatSignedUsd(pnlUsd)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}%)`}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-5 py-3 text-right">
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#ffb732] group-hover:underline">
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
                    <p className="text-[12px] leading-[16px] text-slate-400">No active Fixed Plan plans yet.</p>
                    <button
                      type="button"
                      onClick={() => onNavigate('staking')}
                      className="h-8 rounded-lg bg-[#ffb732] px-3 text-[11px] font-bold text-[#000000] transition-colors hover:bg-[#ffb732]"
                    >
                      Start Fixed Plan
                    </button>
                  </div>
                ) : (
                  activeStakingPositions.slice(0, 4).map((p) => (
                    <div key={p.id} className="space-y-2 rounded-xl border border-[#16181f] bg-[#0a0b0e] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] leading-[20px] font-semibold text-slate-50">
                          {p.duration_months} Months Vault
                        </span>
                        <span className="shrink-0 rounded bg-[#ffb732]/15 px-2 py-0.5 text-[11px] leading-[14px] font-semibold text-[#ffb732]">
                          {p.annual_roi_pct.toFixed(1)}% APY
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[12px] leading-[16px] text-slate-400">
                        <span>Fixed Plan Principal</span>
                        <span className="whitespace-nowrap font-mono-tabular text-slate-50">
                          {maskBalance(`$${formatUsd(p.principal_amount)}`)}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[12px] leading-[16px] text-slate-400">
                        <span>Profit Paid</span>
                        <span className="whitespace-nowrap font-mono-tabular text-[#059669]">
                          {hideBalance ? '••••' : `+$${formatUsd(p.total_profit_paid || 0)}`}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2 text-[12px] leading-[16px] text-slate-400">
                        <span>Next Payout</span>
                        <span className="whitespace-nowrap font-mono-tabular text-[#ffb732]">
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
            <div className="flex flex-1 flex-col justify-between gap-3 rounded-xl border border-[#16181f] bg-[#030304] p-5">
              <div className="flex items-center justify-between gap-2 border-b border-[#16181f] pb-2.5">
                <h2 className="text-[16px] leading-[22px] font-semibold text-slate-50">Recent Activity</h2>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById('overview-ledger')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="whitespace-nowrap text-[11px] font-semibold text-[#ffb732] transition-colors hover:text-[#22d3ee]"
                >
                  Full Ledger →
                </button>
              </div>

              <div className="flex flex-col gap-2">
                {recentActivity.length === 0 ? (
                  <p className="text-[12px] leading-[16px] text-slate-400">
                    No recent activity yet. Your deposits, trades and payouts will appear here.
                  </p>
                ) : (
                  recentActivity.slice(0, 3).map((e) => {
                    const amt = Number(e.amount || 0);
                    const pending = (e.status || 'SUCCESS').toUpperCase() === 'PENDING';
                    return (
                      <div
                        key={e.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-[#16181f] bg-[#0a0b0e] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12px] leading-[16px] font-semibold text-slate-50">
                            {recentActivityLabel(e.tx_type)}
                          </div>
                          <div className="truncate text-[11px] leading-[14px] text-slate-400 font-mono-tabular">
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
                              amt >= 0 ? 'text-[#059669]' : 'text-[#ff6b6b]'
                            }`}
                          >
                            {hideBalance ? '••••' : `${amt >= 0 ? '+' : '-'}$${formatUsd(Math.abs(amt))}`}
                          </div>
                          <span
                            className={`text-[10px] leading-[14px] font-semibold ${
                              pending ? 'text-[#ffb732]' : 'text-[#059669]'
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

              <div className="grid grid-cols-4 gap-2 border-t border-[#16181f] pt-2">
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
                      className="rounded-lg border border-[#16181f] bg-[#0a0b0e] px-2 py-2.5 text-center transition-colors hover:border-[#ffb732]/60"
                    >
                      <Icon className="mx-auto mb-0.5 h-4 w-4 text-[#ffb732]" />
                      <span className="block text-[11px] leading-[14px] text-slate-50">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

      </div>


    </>
  );
};
