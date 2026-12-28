import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';
import {
  ArrowDownRight,
  ArrowUpRight,
  CandlestickChart,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Minus,
  Plus,
  RotateCcw,
  Ruler,
  Search,
  Share2,
  Star,
  TrendingUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd, getPriceDecimals, getQtyDecimals } from '../lib/api';
import { positionLiquidationPrice } from '../lib/positionMath';
import type { CoinHolding, MarketPair, SpotTrade, UserProfile } from '../types';
import { CryptoIcon } from './CryptoIcon';
import { LoadingBars } from './LoadingBars';
import { SelectDropdown, useClickOutside } from './SelectDropdown';

interface SpotTradingViewProps {
  user: UserProfile;
  markets: MarketPair[];
  onRefresh: () => Promise<void>;
  onMainBalanceChange: (mainBalance: number) => void;
  spotMakerFeePct?: number;
  spotTakerFeePct?: number;
  initialSymbol?: string;
  openPairSheetNonce?: number;
}

type TradeMode = 'SPOT' | 'POSITION';
type OrderSide = 'BUY' | 'SELL';
type OrderType = 'LIMIT' | 'MARKET' | 'TPSL';
type ChartViewTab = 'CHART' | 'OVERVIEW' | 'DEPTH';
type CenterBookTab = 'ORDER_BOOK' | 'RECENT_TRADES';
type BookFilter = 'BOTH' | 'BIDS' | 'ASKS';
type BottomDockTab = 'OPEN_ORDERS' | 'HOLDINGS' | 'ORDER_HISTORY' | 'FUNDS';
interface Candle {
  open: number;
  high: number;
  low: number;
  close: number;
  vol: number;
  time: number;
}

type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '2h' | '4h' | '1d' | '7d' | '30d';

/** Default number of candles shown in the compact mobile chart. */
const MOBILE_DEFAULT_ZOOM = 40;

const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '30m': 1_800_000,
  '1h': 3_600_000,
  '2h': 7_200_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
  '7d': 604_800_000,
  '30d': 2_592_000_000,
};

const timeframeLabel = (tf: Timeframe): string => (tf.endsWith('d') ? tf.toUpperCase() : tf);

const formatCountdown = (ms: number): string => {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}:${pad(m)}:${pad(s)}`;
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
};

/** Floor `ts` to the start of the current candle bucket for `tf`. */
const floorToBucket = (ts: number, tf: Timeframe): number => {
  const intervalMs = TIMEFRAME_MS[tf] ?? TIMEFRAME_MS['15m'];
  const d = new Date(ts);
  const dayStart = () => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (tf === '1d') return dayStart();
  if (tf === '7d') {
    const day = dayStart();
    const dow = new Date(day).getUTCDay(); // 0 = Sunday
    return day - (dow === 0 ? 6 : dow - 1) * 86_400_000; // Binance weekly opens Monday
  }
  if (tf === '30d') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); // monthly
  return Math.floor(ts / intervalMs) * intervalMs;
};

/** End timestamp for a candle that opened at `start`. */
const candleEndFor = (start: number, tf: Timeframe): number => {
  if (tf === '30d') {
    const d = new Date(start);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  }
  return start + (TIMEFRAME_MS[tf] ?? TIMEFRAME_MS['15m']);
};

const bucketStartFor = (ts: number, intervalMs: number): number => {
  const d = new Date(ts);
  const dayStart = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  if (intervalMs === TIMEFRAME_MS['7d']) {
    const dow = new Date(dayStart).getUTCDay(); // 0 = Sunday
    return dayStart - (dow === 0 ? 6 : dow - 1) * 86_400_000; // Binance weekly opens Monday (UTC)
  }
  if (intervalMs === TIMEFRAME_MS['30d']) {
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); // Binance monthly opens on the 1st (UTC)
  }
  if (intervalMs === TIMEFRAME_MS['1d']) {
    return dayStart;
  }
  return Math.floor(ts / intervalMs) * intervalMs;
};

/**
 * Offline fallback: turn the live 1s tick history into proper OHLCV candles for
 * the *selected* timeframe. Previously every timeframe grouped a fixed number
 * of ticks, which produced candles a few seconds apart and an x-axis where all
 * labels repeated the same minute.
 */
const buildCandlesFromTicks = (
  ticks: { time: number; price: number; bid?: number; ask?: number }[],
  timeframe: Timeframe,
  limit = 120
): Candle[] => {
  const intervalMs = TIMEFRAME_MS[timeframe] ?? TIMEFRAME_MS['15m'];
  const sorted = [...ticks]
    .filter((t) => Number.isFinite(t.time) && Number.isFinite(t.price) && t.price > 0)
    .sort((a, b) => a.time - b.time);
  if (sorted.length === 0) return [];

  const buckets = new Map<number, { time: number; price: number; bid?: number; ask?: number }[]>();
  for (const tick of sorted) {
    const key = bucketStartFor(tick.time, intervalMs);
    const group = buckets.get(key);
    if (group) group.push(tick);
    else buckets.set(key, [tick]);
  }

  const candles: Candle[] = [];
  buckets.forEach((group, bucketStart) => {
    const highs = group.map((g) => Math.max(g.price, Number.isFinite(g.ask) ? (g.ask as number) : g.price));
    const lows = group.map((g) => Math.min(g.price, Number.isFinite(g.bid) ? (g.bid as number) : g.price));
    candles.push({
      time: bucketStart,
      open: group[0].price,
      high: Math.max(...highs),
      low: Math.max(0.00000001, Math.min(...lows)),
      close: group[group.length - 1].price,
      vol: group.length,
    });
  });

  return candles.sort((a, b) => a.time - b.time).slice(-limit);
};

const formatCompactNumber = (value: number) => {
  const v = Number(value || 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(2)}K`;
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

const UtcLiveClock = React.memo(() => {
  const [utcNow, setUtcNow] = useState(() => new Date().toISOString().slice(11, 19));
  useEffect(() => {
    const t = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        setUtcNow(new Date().toISOString().slice(11, 19));
      }
    }, 1000);
    return () => clearInterval(t);
  }, []);
  return <>{utcNow} UTC · Live Feed</>;
});

interface SpotSnapshotResponse {
  trades?: SpotTrade[];
  holdings?: CoinHolding[];
  main_balance?: number;
}

export const SpotTradingView: React.FC<SpotTradingViewProps> = ({
  user,
  markets,
  onRefresh,
  onMainBalanceChange,
  spotMakerFeePct = 0.02,
  spotTakerFeePct = 0.03,
  initialSymbol,
  openPairSheetNonce,
}) => {
  const makerPct = Number.isFinite(Number(spotMakerFeePct)) ? Number(spotMakerFeePct) : 0.02;
  const takerPct = Number.isFinite(Number(spotTakerFeePct)) ? Number(spotTakerFeePct) : 0.03;
  const makerRate = makerPct / 100;
  const takerRate = takerPct / 100;
  const [selectedSymbol, setSelectedSymbol] = useState(initialSymbol || 'BTC/USDT');
  const [mobilePairSheetOpen, setMobilePairSheetOpen] = useState(false);
  const [mobileFavoritesOnly, setMobileFavoritesOnly] = useState(false);
  const [mobileMarketPill, setMobileMarketPill] = useState<'All' | 'USDT' | 'BTC' | 'BNB' | 'Meme' | 'AI' | 'Layer 1'>('All');
  const [mobileMarketSortKey, setMobileMarketSortKey] = useState<'vol' | 'price' | 'chg' | null>(null);
  const [mobileMarketSortAsc, setMobileMarketSortAsc] = useState(false);
  const [mobileHideOtherPairs, setMobileHideOtherPairs] = useState(false);
  const [mobileChartExpanded, setMobileChartExpanded] = useState(true);
  const [mobileFullChartOpen, setMobileFullChartOpen] = useState(false);
  useHistoryOverlay(mobileFullChartOpen, () => setMobileFullChartOpen(false), 'spot-full-chart');
  useHistoryOverlay(mobilePairSheetOpen, () => setMobilePairSheetOpen(false), 'spot-pair-sheet');
  const [mobChartPeekTab, setMobChartPeekTab] = useState<'BOOK' | 'TRADES' | 'INFO'>('BOOK');
  const [pairMenuOpen, setPairMenuOpen] = useState(false);
  const [pairSearch, setPairSearch] = useState('');
  const pairMenuRef = useRef<HTMLDivElement>(null);
  const [favoriteSymbols, setFavoriteSymbols] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const parsed = JSON.parse(window.localStorage.getItem('nepefy.spot.favorites') || '[]');
      return Array.isArray(parsed) ? parsed.filter((v: unknown) => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });

  useClickOutside(pairMenuRef, pairMenuOpen, () => setPairMenuOpen(false));

  useEffect(() => {
    if (initialSymbol && markets.some((m) => m.symbol === initialSymbol)) {
      setSelectedSymbol(initialSymbol);
    }
  }, [initialSymbol, markets.length]);

  // The mobile Market tab bumps this nonce to ask for the pair sheet,
  // including while this view is already mounted. The Trade tab resets it
  // to 0, so returning to Trade never reopens the sheet on its own.
  useEffect(() => {
    if (openPairSheetNonce && openPairSheetNonce > 0) {
      setMobilePairSheetOpen(true);
    }
  }, [openPairSheetNonce]);

  // Chart state
  const [chartViewTab, setChartViewTab] = useState<ChartViewTab>('CHART');
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [chartStyle, setChartStyle] = useState<'CANDLES' | 'HOLLOW' | 'GRAPH'>('CANDLES');
  const [showMa, setShowMa] = useState(true);
  const [showEma, setShowEma] = useState(false);
  const [showBoll, setShowBoll] = useState(false);
  const [showRsi, setShowRsi] = useState(false);
  const [activeTool, setActiveTool] = useState<'CROSSHAIR' | 'TREND' | 'HLINE' | 'MEASURE'>('CROSSHAIR');
  const [zoomBars, setZoomBars] = useState(48);
  const [panOffset, setPanOffset] = useState(0);
  // Mobile compact chart: finger pinch zoom (visible candle count) + one-finger pan.
  const [mobileZoomCount, setMobileZoomCount] = useState(MOBILE_DEFAULT_ZOOM);
  const [mobilePanOffset, setMobilePanOffset] = useState(0);
  const mobilePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const mobilePinchRef = useRef<{ dist: number; count: number } | null>(null);
  const mobileDragRef = useRef<{ pointerId: number; startX: number; startOffset: number; count: number } | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverYPrice, setHoverYPrice] = useState<number | null>(null);
  const [trendLines, setTrendLines] = useState<{ x1Idx: number; p1: number; x2Idx: number; p2: number }[]>([]);
  const [hLines, setHLines] = useState<number[]>([]);
  const [draftPoint, setDraftPoint] = useState<{ idx: number; price: number } | null>(null);
  const [measureRange, setMeasureRange] = useState<{ a: { idx: number; price: number }; b: { idx: number; price: number } } | null>(null);
  const [depthHoverX, setDepthHoverX] = useState<number | null>(null);
  const chartSvgRef = useRef<SVGSVGElement>(null);
  const chartCanvasWrapRef = useRef<HTMLDivElement>(null);
  const mobileChartRef = useRef<HTMLDivElement>(null);
  const depthSvgRef = useRef<SVGSVGElement>(null);
  const [chartSize, setChartSize] = useState<{ w: number; h: number }>({ w: 680, h: 420 });

  // Live clock for the price tag next to the current price.
  const [clockNow, setClockNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Middle Order Book / Recent Trades state
  const [centerBookTab, setCenterBookTab] = useState<CenterBookTab>('ORDER_BOOK');
  const [bookFilter, setBookFilter] = useState<BookFilter>('BOTH');
  const [priceStepMultiplier, setPriceStepMultiplier] = useState<1 | 5 | 10>(1);

  // Right Trade Sidebar state
  const [tradeMode, setTradeMode] = useState<TradeMode>('SPOT');
  const [side, setSide] = useState<OrderSide>('BUY');
  const [orderType, setOrderType] = useState<OrderType>('LIMIT');
  const [priceInput, setPriceInput] = useState('');
  const [qtyInput, setQtyInput] = useState('');
  const [orderValueInput, setOrderValueInput] = useState('250');
  const [sliderPct, setSliderPct] = useState(0);
  const [enableTpSl, setEnableTpSl] = useState(false);
  const [tpPrice, setTpPrice] = useState('');
  const [slPrice, setSlPrice] = useState('');

  // Bottom dock & API state
  const [bottomTab, setBottomTab] = useState<BottomDockTab>('OPEN_ORDERS');
  const [trades, setTrades] = useState<SpotTrade[]>([]);
  const [holdings, setHoldings] = useState<CoinHolding[]>([]);
  const [liveKlines, setLiveKlines] = useState<Candle[]>(() => {
    try {
      const sym = initialSymbol || 'BTC/USDT';
      const cached = sessionStorage.getItem(`nepefy_klines_${sym}_15m`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [liveBookData, setLiveBookData] = useState<{
    asks: { price: number; qty: number; total: number }[];
    bids: { price: number; qty: number; total: number }[];
    recentTrades: { id: string; price: number; qty: number; isBuy: boolean; time: number }[];
  }>({ asks: [], bids: [], recentTrades: [] });
  const [liveMainBalance, setLiveMainBalance] = useState<number>(user.main_balance);
  const [busy, setBusy] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLiveMainBalance(user.main_balance);
  }, [user.main_balance]);

  const effectiveMainBalance = liveMainBalance;

  const pair = markets.find((m) => m.symbol === selectedSymbol) || markets[0];
  const isFavorite = pair ? favoriteSymbols.includes(pair.symbol) : false;
  const priceDecimals = pair ? getPriceDecimals(pair.current_price) : 2;
  const qtyDecimals = pair ? getQtyDecimals(pair.current_price) : 4;
  const bookQtyDecimals = Math.min(qtyDecimals, 6);

  // Compact mobile chart zoom/pan resets to the latest candles on pair/timeframe change.
  useEffect(() => {
    setMobileZoomCount(MOBILE_DEFAULT_ZOOM);
    setMobilePanOffset(0);
    mobilePointersRef.current.clear();
    mobilePinchRef.current = null;
    mobileDragRef.current = null;
  }, [pair?.symbol, timeframe]);

  const applySpotSnapshot = (snap: SpotSnapshotResponse) => {
    if (Array.isArray(snap.trades)) setTrades(snap.trades);
    if (Array.isArray(snap.holdings)) setHoldings(snap.holdings);
    if (typeof snap.main_balance === 'number' && Number.isFinite(snap.main_balance)) {
      setLiveMainBalance(snap.main_balance);
      onMainBalanceChange(snap.main_balance);
    }
  };

  const loadTrades = async () => {
    const res = await apiFetch<{ trades: SpotTrade[]; holdings: CoinHolding[] }>('/api/trades');
    setTrades(res.trades);
    setHoldings(res.holdings);
    return res.trades;
  };

  useEffect(() => {
    loadTrades().catch(() => {});
  }, []);

  // Measure chart canvas container so SVG fills standard full height cleanly without shrinking
  useEffect(() => {
    const el = chartCanvasWrapRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 100 && rect.height > 100) {
        setChartSize((prev) =>
          Math.abs(prev.w - Math.round(rect.width)) > 2 || Math.abs(prev.h - Math.round(rect.height)) > 2
            ? { w: Math.round(rect.width), h: Math.round(rect.height) }
            : prev
        );
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [chartViewTab, pair?.symbol]);

  // Fetch real-live klines whenever pair/timeframe changes (4s cadence, skipped while tab hidden)
  useEffect(() => {
    if (!pair?.symbol) return;
    let cancelled = false;
    const cacheKey = `nepefy_klines_${pair.symbol}_${timeframe}`;
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setLiveKlines(parsed);
        } else {
          setLiveKlines([]);
        }
      } else {
        setLiveKlines([]);
      }
    } catch {
      setLiveKlines([]);
    }

    const fetchCandles = async (isInitial = false) => {
      if (!isInitial && typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await apiFetch<{ candles: Candle[] }>(
          `/api/markets/klines?symbol=${encodeURIComponent(pair.symbol)}&interval=${timeframe}&limit=120`
        );
        if (!cancelled && Array.isArray(res.candles) && res.candles.length > 0) {
          setLiveKlines(res.candles);
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify(res.candles));
          } catch {
            // ignore storage quota errors
          }
        }
      } catch {
        // retain previous candles on transient failure
      }
    };
    fetchCandles(true);
    const timer = setInterval(() => fetchCandles(false), 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pair?.symbol, timeframe]);

  // Reset drawings & pan when switching market pair
  useEffect(() => {
    setTrendLines([]);
    setHLines([]);
    setDraftPoint(null);
    setMeasureRange(null);
    setPanOffset(0);
  }, [selectedSymbol]);

  // Fetch real-live order book & recent market trades (3s cadence, skipped while tab hidden)
  useEffect(() => {
    if (!pair?.symbol) return;
    let cancelled = false;
    const fetchBook = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await apiFetch<{
          asks: { price: number; qty: number; total: number }[];
          bids: { price: number; qty: number; total: number }[];
          recentTrades: { id: string; price: number; qty: number; isBuy: boolean; time: number }[];
        }>(`/api/markets/book?symbol=${encodeURIComponent(pair.symbol)}`);
        if (!cancelled) {
          setLiveBookData({
            asks: res.asks || [],
            bids: res.bids || [],
            recentTrades: res.recentTrades || [],
          });
        }
      } catch {
        // fallback cleanly to pair bid/ask
      }
    };
    fetchBook();
    const timer = setInterval(fetchBook, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pair?.symbol]);

  // Initialize price/qty when pair changes
  useEffect(() => {
    if (!pair) return;
    const refPrice = side === 'BUY' ? pair.ask : pair.bid;
    setPriceInput(refPrice.toFixed(priceDecimals));
    if (orderValueInput && Number(orderValueInput) > 0 && refPrice > 0) {
      setQtyInput((Number(orderValueInput) / refPrice).toFixed(qtyDecimals));
    }
  }, [selectedSymbol, markets.length]);

  // Lightweight check for open orders/positions (only refreshes full profile when an open trade settles)
  const openCountRef = useRef(0);
  const openOrdersCount = trades.reduce((cnt, t) => cnt + (t.status === 'OPEN' ? 1 : 0), 0);
  openCountRef.current = openOrdersCount;
  const hasOpenTrades = openOrdersCount > 0;
  useEffect(() => {
    if (!hasOpenTrades) return;
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const prevOpen = openCountRef.current;
      loadTrades()
        .then((nextTrades) => {
          const nextOpen = nextTrades.reduce((cnt, t) => cnt + (t.status === 'OPEN' ? 1 : 0), 0);
          if (nextOpen < prevOpen) {
            void onRefresh().catch(() => {});
          }
        })
        .catch(() => {});
    }, 3500);
    return () => clearInterval(timer);
  }, [hasOpenTrades, onRefresh]);

  const currentHolding = pair ? holdings.find((h) => h.asset === pair.base_asset) : undefined;
  const availableCoin = currentHolding ? currentHolding.quantity : 0;

  // Order book: real live Binance depth (with spread/admin-override fallback)
  const orderBook = useMemo(() => {
    if (!pair) return { asks: [], bids: [], bidRatio: 50, askRatio: 50 };
    const levels = bookFilter === 'BOTH' ? 8 : 15;
    const useLiveDepth = !pair.target_price && liveBookData.asks.length > 0 && liveBookData.bids.length > 0 && priceStepMultiplier === 1;

    if (useLiveDepth) {
      const slicedAsks = liveBookData.asks.slice(0, levels);
      const slicedBids = liveBookData.bids.slice(0, levels);
      const maxAskTotal = slicedAsks[slicedAsks.length - 1]?.total || 1;
      const maxBidTotal = slicedBids[slicedBids.length - 1]?.total || 1;

      const asks = slicedAsks
        .slice()
        .reverse()
        .map((a) => ({
          ...a,
          depthPct: Math.min(100, Math.max(8, (a.total / maxAskTotal) * 100)),
        }));

      const bids = slicedBids.map((b) => ({
        ...b,
        depthPct: Math.min(100, Math.max(8, (b.total / maxBidTotal) * 100)),
      }));

      const totalVol = maxBidTotal + maxAskTotal;
      const bidRatio = Math.round((maxBidTotal / totalVol) * 100);
      return { asks, bids, bidRatio, askRatio: 100 - bidRatio };
    }

    const minStep = pair.current_price < 0.001 ? 0.00000001 : pair.current_price < 1 ? 0.00005 : pair.current_price < 10 ? 0.001 : pair.current_price * 0.00035;
    const baseStep = Math.max(minStep, (pair.ask - pair.bid) * 0.5);
    const step = baseStep * priceStepMultiplier;
    const asks = [];
    const bids = [];

    let askCum = 0;
    const askRowsRaw = [];
    for (let i = 0; i < levels; i++) {
      const p = Number((pair.ask + i * step).toFixed(priceDecimals));
      const seed = Math.abs(Math.sin((p * 13.7 + i) * 1.9));
      const qtyScale = pair.current_price < 0.001 ? 1200000 : pair.current_price < 1 ? 1500 : pair.current_price < 50 ? 150 : 1;
      const qty = Number(((0.02 + seed * 1.65) * qtyScale).toFixed(qtyDecimals));
      askCum = Number((askCum + qty).toFixed(qtyDecimals));
      askRowsRaw.push({ price: p, qty, total: askCum, seed });
    }
    const maxAskTotal = askCum || 1;
    for (let i = askRowsRaw.length - 1; i >= 0; i--) {
      asks.push({
        ...askRowsRaw[i],
        depthPct: Math.min(100, Math.max(8, (askRowsRaw[i].total / maxAskTotal) * 100)),
      });
    }

    let bidCum = 0;
    for (let i = 0; i < levels; i++) {
      const p = Number(Math.max(0.00000001, pair.bid - i * step).toFixed(priceDecimals));
      const seed = Math.abs(Math.cos((p * 11.3 + i) * 2.1));
      const qtyScale = pair.current_price < 0.001 ? 1200000 : pair.current_price < 1 ? 1500 : pair.current_price < 50 ? 150 : 1;
      const qty = Number(((0.02 + seed * 1.65) * qtyScale).toFixed(qtyDecimals));
      bidCum = Number((bidCum + qty).toFixed(qtyDecimals));
      bids.push({
        price: p,
        qty,
        total: bidCum,
        seed,
        depthPct: 0,
      });
    }
    const maxBidTotal = bidCum || 1;
    bids.forEach((b) => {
      b.depthPct = Math.min(100, Math.max(8, (b.total / maxBidTotal) * 100));
    });

    const totalVol = maxBidTotal + maxAskTotal;
    const bidRatio = Math.round((maxBidTotal / totalVol) * 100);
    return { asks, bids, bidRatio, askRatio: 100 - bidRatio };
  }, [pair?.ask, pair?.bid, pair?.current_price, pair?.target_price, liveBookData, bookFilter, priceStepMultiplier, priceDecimals, qtyDecimals]);

  // Recent trades tape: real-live executed trades
  const recentTrades = useMemo(() => {
    if (!pair) return [];
    if (!pair.target_price && liveBookData.recentTrades.length > 0) {
      return liveBookData.recentTrades.slice(0, 18).map((tr) => ({
        id: tr.id,
        price: tr.price,
        qty: tr.qty,
        isBuy: tr.isBuy,
        timeStr: new Date(tr.time).toLocaleTimeString('en-US', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      }));
    }
    if (!pair.history) return [];
    const pts = [...pair.history].slice(-18).reverse();
    return pts.map((pt, idx) => {
      const prev = pts[idx + 1] || pt;
      const isBuy = pt.price >= prev.price;
      const seed = Math.abs(Math.sin(pt.time * 0.001 + idx));
      const qty = Number(((0.005 + seed * 0.85) * (pair.current_price < 50 ? 120 : 1)).toFixed(qtyDecimals));
      const timeStr = new Date(pt.time).toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      return { price: pt.price, qty, isBuy, timeStr, id: `${pt.time}-${idx}` };
    });
  }, [pair?.history, pair?.current_price, pair?.target_price, liveBookData.recentTrades, qtyDecimals]);

  // Full candle series (120 bars) + visible window slice for accurate indicators
  const allCandles = useMemo<Candle[]>(() => {
    if (!pair) return [];
    if (liveKlines.length > 0 && !pair.target_price) {
      const cloned = liveKlines.map((c) => ({ ...c }));
      const last = cloned[cloned.length - 1];
      if (last && pair.current_price > 0) {
        last.close = pair.current_price;
        last.high = Math.max(last.high, pair.current_price);
        last.low = Math.min(last.low, pair.current_price);
      }
      return cloned;
    }

    // Avoid flashing a single deformed candle while live klines load on initial login
    const tickCandles = buildCandlesFromTicks(pair.history || [], timeframe, 120);
    return tickCandles.length >= 5 || pair.target_price ? tickCandles : [];
  }, [liveKlines, pair, timeframe]);

  const maxPanOffset = Math.max(0, allCandles.length - zoomBars);
  const clampedPan = Math.min(panOffset, maxPanOffset);
  const visibleEndIdx = Math.max(0, allCandles.length - clampedPan);
  const visibleStartIdx = Math.max(0, visibleEndIdx - zoomBars);
  const candles = useMemo(
    () => allCandles.slice(visibleStartIdx, visibleEndIdx),
    [allCandles, visibleStartIdx, visibleEndIdx]
  );

  const high24h = useMemo(() => {
    if (!pair) return 0;
    if (pair.high_24h && pair.high_24h > 0) return Math.max(pair.high_24h, pair.current_price);
    const histMax = pair.history.length ? Math.max(...pair.history.map((h) => h.price)) : pair.current_price;
    return Math.max(histMax, pair.current_price);
  }, [pair]);

  const low24h = useMemo(() => {
    if (!pair) return 0;
    if (pair.low_24h && pair.low_24h > 0) return Math.min(pair.low_24h, pair.current_price);
    const histMin = pair.history.length ? Math.min(...pair.history.map((h) => h.price)) : pair.current_price;
    return Math.min(histMin, pair.current_price);
  }, [pair]);

  const range24hPct = useMemo(() => {
    if (!pair || high24h <= low24h) return 50;
    return Math.min(100, Math.max(0, ((pair.current_price - low24h) / (high24h - low24h)) * 100));
  }, [pair, high24h, low24h]);

  const turnover24h = useMemo(() => {
    if (!pair) return 0;
    if (pair.turnover_24h && pair.turnover_24h > 0) return pair.turnover_24h;
    return pair.current_price * 7482;
  }, [pair]);

  // Active reference quote for calculations
  const activeQuotePrice =
    orderType === 'MARKET' || tradeMode === 'POSITION'
      ? side === 'BUY'
        ? pair?.ask || 0
        : pair?.bid || 0
      : Number(priceInput || 0);

  const handlePriceInputChange = (val: string) => {
    setPriceInput(val);
    const p = Number(val);
    if (p > 0 && qtyInput) {
      setOrderValueInput((Number(qtyInput) * p).toFixed(2));
    }
  };

  // Floors a derived quantity to the server's 8-decimal precision (display
  // rounding to qtyDecimals could round UP past the user's actual holding and
  // get a 100% sell rejected as insufficient balance).
  const floorQty8Text = (n: number) => {
    const fixed = (Math.floor(n * 1e8) / 1e8).toFixed(8);
    if (!fixed.includes('.')) return fixed;
    return fixed.replace(/0+$/, '').replace(/\.$/, '') || '0';
  };

  const handleQtyChange = (val: string) => {
    setQtyInput(val);
    const q = Number(val);
    if (activeQuotePrice > 0 && val !== '' && q >= 0) {
      setOrderValueInput((q * activeQuotePrice).toFixed(2));
    } else if (val === '') {
      setOrderValueInput('');
    }
  };

  const handleOrderValueChange = (val: string) => {
    setOrderValueInput(val);
    const v = Number(val);
    if (activeQuotePrice > 0 && val !== '' && v >= 0) {
      setQtyInput(floorQty8Text(v / activeQuotePrice));
    } else if (val === '') {
      setQtyInput('');
    }
  };

  const nudgePrice = (dir: 1 | -1) => {
    if (!pair) return;
    const tick = Math.pow(10, -priceDecimals);
    const base = Number(priceInput) || (side === 'BUY' ? pair.ask : pair.bid) || pair.current_price || 0;
    if (base <= 0) return;
    handlePriceInputChange((base + dir * tick).toFixed(priceDecimals));
  };

  const nudgeQty = (dir: 1 | -1) => {
    if (!pair) return;
    const tick = Math.pow(10, -qtyDecimals);
    const base = Number(qtyInput) || 0;
    handleQtyChange(Math.max(0, base + dir * tick).toFixed(qtyDecimals));
  };

  const nudgeTotal = (dir: 1 | -1) => {
    const tick = 1;
    const base = Number(orderValueInput) || 0;
    handleOrderValueChange(Math.max(0, base + dir * tick).toFixed(2));
  };

  const toggleFavorite = (symbol: string) => {
    setFavoriteSymbols((prev) => {
      const next = prev.includes(symbol) ? prev.filter((s) => s !== symbol) : [...prev, symbol];
      try {
        window.localStorage.setItem('nepefy.spot.favorites', JSON.stringify(next));
      } catch {
        // ignore storage failures (private mode / quota)
      }
      return next;
    });
  };

  const sharePair = async (symbol: string) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/?symbol=${encodeURIComponent(symbol)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${symbol} on Nepefy`, url });
        return;
      }
      await navigator.clipboard?.writeText(url);
      setNotice({ type: 'ok', text: 'Pair link copied to clipboard.' });
    } catch {
      // user cancelled share or clipboard unavailable
    }
  };

  const focusChart = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      mobileChartRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const applySliderPercentage = (pct: number) => {
    setSliderPct(pct);
    if (!pair) return;
    if (tradeMode === 'POSITION' || side === 'BUY') {
      const usd = Number(((effectiveMainBalance * pct) / 100).toFixed(2));
      setOrderValueInput(String(usd));
      if (activeQuotePrice > 0) {
        setQtyInput(floorQty8Text(usd / activeQuotePrice));
      }
    } else {
      const qty = Math.min(
        Math.floor(((availableCoin * pct) / 100) * 1e8) / 1e8,
        Math.floor(availableCoin * 1e8) / 1e8
      );
      setQtyInput(floorQty8Text(qty));
      if (activeQuotePrice > 0) {
        setOrderValueInput((qty * activeQuotePrice).toFixed(2));
      }
    }
  };

  const syncSliderPct = (pctValue: number) => {
    if (!Number.isFinite(pctValue)) {
      setSliderPct(0);
      return;
    }
    setSliderPct(Math.min(100, Math.max(0, Math.round(pctValue / 5) * 5)));
  };

  const handleSelectBookPrice = (clickedPrice: number) => {
    setTradeMode('SPOT');
    if (orderType === 'MARKET') setOrderType('LIMIT');
    const formatted = clickedPrice.toFixed(priceDecimals);
    setPriceInput(formatted);
    if (orderValueInput && Number(orderValueInput) > 0) {
      setQtyInput(floorQty8Text(Number(orderValueInput) / clickedPrice));
    } else if (qtyInput && Number(qtyInput) > 0) {
      setOrderValueInput((Number(qtyInput) * clickedPrice).toFixed(2));
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pair) return;
    setNotice(null);
    setBusy(true);
    try {
      if (tradeMode === 'POSITION') {
        const posSide = side === 'BUY' ? 'LONG' : 'SHORT';
        const stake = Number(orderValueInput);
        const res = await apiFetch<SpotSnapshotResponse & { trade: SpotTrade }>('/api/trades/position', {
          method: 'POST',
          body: JSON.stringify({
            symbol: pair.symbol,
            side: posSide,
            amount_usd: stake,
            ...(enableTpSl && tpPrice ? { tp_price: Number(tpPrice) } : {}),
            ...(enableTpSl && slPrice ? { sl_price: Number(slPrice) } : {}),
          }),
        });
        applySpotSnapshot(res);
        setTpPrice('');
        setSlPrice('');
        setNotice({ type: 'ok', text: `Opened ${posSide} position on ${pair.symbol} ($${formatUsd(stake)}).` });
        setBottomTab('OPEN_ORDERS');
      } else {
        const isLimit = orderType !== 'MARKET';
        const payload =
          side === 'BUY'
            ? {
                symbol: pair.symbol,
                side: 'BUY',
                order_type: isLimit ? 'LIMIT' : 'MARKET',
                limit_price: isLimit ? Number(priceInput) : undefined,
                amount_usd: Number(orderValueInput),
                quantity: qtyInput ? Number(qtyInput) : undefined,
              }
            : {
                symbol: pair.symbol,
                side: 'SELL',
                order_type: isLimit ? 'LIMIT' : 'MARKET',
                limit_price: isLimit ? Number(priceInput) : undefined,
                quantity: Number(qtyInput),
              };

        const res = await apiFetch<
          SpotSnapshotResponse & { status: string; qty: number; execPrice: number; usd: number }
        >('/api/trades/spot', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        applySpotSnapshot(res);

        if (res.status === 'OPEN') {
          setNotice({
            type: 'ok',
            text: `Limit ${side} placed: ${res.qty} ${pair.base_asset} @ $${formatUsd(res.execPrice, priceDecimals)}.`,
          });
          setBottomTab('OPEN_ORDERS');
        } else {
          setNotice({
            type: 'ok',
            text: `${orderType} ${side} filled: ${res.qty} ${pair.base_asset} @ $${formatUsd(res.execPrice, priceDecimals)} ($${formatUsd(res.usd)}).`,
          });
          if (side === 'BUY') {
            setBottomTab('OPEN_ORDERS');
          }
        }
      }
      void onRefresh().catch(() => {});
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleClosePosition = async (tradeId: string) => {
    setNotice(null);
    setClosingId(tradeId);
    try {
      const res = await apiFetch<SpotSnapshotResponse & { trade: SpotTrade }>(`/api/trades/position/${tradeId}/close`, {
        method: 'POST',
      });
      applySpotSnapshot(res);
      const exitP = res.trade.exit_price || res.trade.entry_price;
      const pDec = getPriceDecimals(exitP);
      setNotice({
        type: 'ok',
        text: `Closed ${res.trade.side} ${res.trade.symbol} @ $${formatUsd(exitP, pDec)} · Realized P&L: ${
          res.trade.pnl_usd >= 0 ? '+' : '-'
        }$${formatUsd(Math.abs(res.trade.pnl_usd))}`,
      });
      void onRefresh().catch(() => {});
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setClosingId(null);
    }
  };

  const handleCloseSpotHolding = async (asset: string) => {
    setNotice(null);
    const key = `HOLDING:${asset}`;
    setClosingId(key);
    try {
      const res = await apiFetch<
        SpotSnapshotResponse & {
          asset: string;
          qty: number;
          execPrice: number;
          netProceeds: number;
          realizedPnl: number;
        }
      >('/api/trades/spot/close-holding', {
        method: 'POST',
        body: JSON.stringify({ asset }),
      });
      applySpotSnapshot(res);
      const pDec = getPriceDecimals(res.execPrice);
      setNotice({
        type: 'ok',
        text: `Closed Spot ${res.asset} @ $${formatUsd(res.execPrice, pDec)} · Net Value: $${formatUsd(
          res.netProceeds
        )} · P&L: ${res.realizedPnl >= 0 ? '+' : '-'}$${formatUsd(Math.abs(res.realizedPnl))}`,
      });
      void onRefresh().catch(() => {});
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setClosingId(null);
    }
  };

  const handleCancelLimit = async (tradeId: string) => {
    setNotice(null);
    setClosingId(tradeId);
    try {
      const res = await apiFetch<SpotSnapshotResponse>(`/api/trades/limit/${tradeId}/cancel`, { method: 'POST' });
      applySpotSnapshot(res);
      setNotice({ type: 'ok', text: `Cancelled limit order ${tradeId}.` });
      void onRefresh().catch(() => {});
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setClosingId(null);
    }
  };

  const computeLivePnl = (t: SpotTrade): number => {
    if (!t.entry_price) return 0;
    const m = markets.find((x) => x.symbol === t.symbol);
    const livePrice = m ? m.current_price : t.entry_price;
    if (t.admin_override === 'FORCE_WIN') return Number((t.amount_usd * 0.35).toFixed(2));
    if (t.admin_override === 'FORCE_LOSS') return Number((-t.amount_usd * 0.45).toFixed(2));
    const movePct = (livePrice - t.entry_price) / t.entry_price;
    const dir = t.side === 'LONG' ? movePct : -movePct;
    return Number(Math.max(-t.amount_usd, t.amount_usd * dir * 5).toFixed(2));
  };

  // Chart SVG coordinates & full-history technical indicator series (MA, EMA, BOLL, RSI)
  const isCompactChart = chartSize.w > 0 && chartSize.w < 460;
  const axisReserve = isCompactChart ? 82 : 112;
  const svgW = Math.max(isCompactChart ? 300 : 420, chartSize.w);
  const svgH = Math.max(isCompactChart ? 160 : 380, chartSize.h);
  const plotW = svgW - axisReserve;
  const pricePlotH = showRsi ? Math.round(svgH * 0.59) : Math.round(svgH * 0.74);
  const volTop = pricePlotH + 8;
  const volH = showRsi ? Math.round(svgH * 0.11) : Math.round(svgH * 0.16);
  const rsiTop = showRsi ? volTop + volH + 10 : 0;
  const rsiH = showRsi ? Math.max(44, svgH - rsiTop - 24) : 0;
  const xAxisY = svgH - 5;
  const xAxisIndices =
    candles.length <= 5
      ? candles.map((_, idx) => idx)
      : [0.12, 0.32, 0.52, 0.72, 0.9].map((ratio) =>
          Math.floor(ratio * Math.max(0, candles.length - 1))
        );

  const indicators = useMemo(() => {
    const computeSma = (period: number) =>
      allCandles.map((_, idx) => {
        const start = Math.max(0, idx - period + 1);
        const slice = allCandles.slice(start, idx + 1);
        return slice.reduce((acc, c) => acc + c.close, 0) / Math.max(1, slice.length);
      });

    const computeEma = (period: number) => {
      const k = 2 / (period + 1);
      const out: number[] = [];
      allCandles.forEach((c, idx) => {
        if (idx === 0) out.push(c.close);
        else out.push(c.close * k + out[idx - 1] * (1 - k));
      });
      return out;
    };

    const bollMid = computeSma(20);
    const bollUpper: number[] = [];
    const bollLower: number[] = [];
    allCandles.forEach((_, idx) => {
      const start = Math.max(0, idx - 19);
      const slice = allCandles.slice(start, idx + 1);
      const mean = bollMid[idx];
      const variance = slice.reduce((acc, c) => acc + (c.close - mean) ** 2, 0) / Math.max(1, slice.length);
      const sd = Math.sqrt(variance);
      bollUpper.push(mean + 2 * sd);
      bollLower.push(Math.max(0.00000001, mean - 2 * sd));
    });

    // RSI(14)
    const rsi: number[] = [];
    let avgGain = 0;
    let avgLoss = 0;
    allCandles.forEach((c, idx) => {
      if (idx === 0) {
        rsi.push(50);
        return;
      }
      const change = c.close - allCandles[idx - 1].close;
      const gain = Math.max(0, change);
      const loss = Math.max(0, -change);
      if (idx <= 14) {
        avgGain += gain / 14;
        avgLoss += loss / 14;
      } else {
        avgGain = (avgGain * 13 + gain) / 14;
        avgLoss = (avgLoss * 13 + loss) / 14;
      }
      const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      rsi.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + rs));
    });

    return {
      ma7: computeSma(7).slice(visibleStartIdx, visibleEndIdx),
      ma25: computeSma(25).slice(visibleStartIdx, visibleEndIdx),
      ema12: computeEma(12).slice(visibleStartIdx, visibleEndIdx),
      ema26: computeEma(26).slice(visibleStartIdx, visibleEndIdx),
      bollUpper: bollUpper.slice(visibleStartIdx, visibleEndIdx),
      bollMid: bollMid.slice(visibleStartIdx, visibleEndIdx),
      bollLower: bollLower.slice(visibleStartIdx, visibleEndIdx),
      rsi: rsi.slice(visibleStartIdx, visibleEndIdx),
    };
  }, [allCandles, visibleStartIdx, visibleEndIdx]);

  const allLows = [
    ...candles.map((c) => c.low),
    ...(showBoll ? indicators.bollLower : []),
  ];
  const allHighs = [
    ...candles.map((c) => c.high),
    ...(showBoll ? indicators.bollUpper : []),
  ];
  const cMin = allLows.length ? Math.min(...allLows) : 0;
  const cMax = allHighs.length ? Math.max(...allHighs) : 1;
  const cPad = (cMax - cMin) * 0.14 || cMin * 0.002 || 1;
  const yMin = cMin - cPad;
  const yMax = cMax + cPad;
  const maxVol = candles.length ? Math.max(...candles.map((c) => c.vol)) : 1;
  const priceToY = (p: number) => pricePlotH - ((p - yMin) / (yMax - yMin)) * (pricePlotH - 22) - 11;
  const yToPrice = (y: number) => {
    const norm = (pricePlotH - 11 - y) / (pricePlotH - 22);
    return yMin + norm * (yMax - yMin);
  };
  const idxToX = (idx: number) => {
    const slotW = plotW / Math.max(1, candles.length);
    return idx * slotW + slotW / 2;
  };
  const rsiToY = (val: number) => rsiTop + rsiH - (Math.max(0, Math.min(100, val)) / 100) * (rsiH - 10) - 5;

  // Visible Peak High & Trough Low indices for chart annotations
  const peakHighIdx = useMemo(() => {
    if (candles.length === 0) return -1;
    let best = 0;
    for (let i = 1; i < candles.length; i++) {
      if (candles[i].high > candles[best].high) best = i;
    }
    return best;
  }, [candles]);

  const troughLowIdx = useMemo(() => {
    if (candles.length === 0) return -1;
    let best = 0;
    for (let i = 1; i < candles.length; i++) {
      if (candles[i].low < candles[best].low) best = i;
    }
    return best;
  }, [candles]);

  const formatCandleTime = (ts: number) => {
    const d = new Date(ts);
    if (TIMEFRAME_MS[timeframe] >= TIMEFRAME_MS['1d']) {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
    return d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });
  };

  const clampMobileZoomCount = (n: number) => Math.max(8, Math.min(60, n));

  const handleMobileChartPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture is best-effort (e.g. synthetic events).
    }
    const pointers = mobilePointersRef.current;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const a = pts[0];
      const b = pts[1];
      if (a && b) {
        mobilePinchRef.current = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), count: mobileZoomCount };
      }
      mobileDragRef.current = null;
    } else if (pointers.size === 1) {
      mobileDragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startOffset: mobilePanOffset,
        count: mobileZoomCount,
      };
    }
  };

  const handleMobileChartPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = mobilePointersRef.current;
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (mobilePinchRef.current && pointers.size >= 2) {
      const pts = [...pointers.values()];
      const a = pts[0];
      const b = pts[1];
      if (a && b) {
        const dist = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        setMobileZoomCount(
          clampMobileZoomCount(Math.round((mobilePinchRef.current.count * mobilePinchRef.current.dist) / dist))
        );
      }
    } else if (mobileDragRef.current && mobileDragRef.current.pointerId === e.pointerId) {
      const rect = e.currentTarget.getBoundingClientRect();
      const pxPerCandle = Math.max(1, (rect.width * 0.85) / Math.max(1, mobileDragRef.current.count));
      const maxOffset = Math.max(0, candles.length - mobileDragRef.current.count);
      const next = Math.round(
        mobileDragRef.current.startOffset + (e.clientX - mobileDragRef.current.startX) / pxPerCandle
      );
      setMobilePanOffset(Math.max(0, Math.min(maxOffset, next)));
    }
  };

  const endMobileChartPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = mobilePointersRef.current;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) mobilePinchRef.current = null;
    if (mobileDragRef.current && mobileDragRef.current.pointerId === e.pointerId) {
      mobileDragRef.current = null;
      if (pointers.size === 1) {
        const first = [...pointers.entries()][0];
        if (first) {
          const [pid, pt] = first;
          mobileDragRef.current = {
            pointerId: pid,
            startX: pt.x,
            startOffset: mobilePanOffset,
            count: mobileZoomCount,
          };
        }
      }
    }
  };

  const handleChartMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!chartSvgRef.current || candles.length === 0) return;
    const rect = chartSvgRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const relX = ((e.clientX - rect.left) / rect.width) * svgW;
    const relY = ((e.clientY - rect.top) / rect.height) * svgH;

    const clampedX = Math.max(0, Math.min(plotW - 1, relX));
    const slotW = plotW / Math.max(1, candles.length);
    const idx = Math.max(0, Math.min(candles.length - 1, Math.floor(clampedX / slotW)));
    setHoverIdx(idx);

    if (relY >= 0 && relY <= pricePlotH) {
      setHoverYPrice(yToPrice(relY));
    } else {
      setHoverYPrice(null);
    }
  };

  const handleChartClick = () => {
    if (hoverIdx === null || !candles[hoverIdx]) return;
    const clickedPrice = hoverYPrice ?? candles[hoverIdx].close;
    if (activeTool === 'HLINE') {
      setHLines((prev) => [...prev, Number(clickedPrice.toFixed(priceDecimals))]);
      return;
    }
    if (activeTool === 'TREND') {
      if (!draftPoint) {
        setDraftPoint({ idx: hoverIdx, price: clickedPrice });
      } else {
        setTrendLines((prev) => [
          ...prev,
          { x1Idx: draftPoint.idx, p1: draftPoint.price, x2Idx: hoverIdx, p2: clickedPrice },
        ]);
        setDraftPoint(null);
      }
    } else if (activeTool === 'MEASURE') {
      if (!draftPoint) {
        setDraftPoint({ idx: hoverIdx, price: clickedPrice });
        setMeasureRange(null);
      } else {
        setMeasureRange({ a: draftPoint, b: { idx: hoverIdx, price: clickedPrice } });
        setDraftPoint(null);
      }
    }
  };

  const handleChartWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    if (Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
      const step = e.deltaY > 0 ? 4 : -4;
      setZoomBars((z) => Math.max(14, Math.min(100, z + step)));
    } else if (Math.abs(e.deltaX) > 2) {
      const panStep = e.deltaX > 0 ? -3 : 3;
      setPanOffset((p) => Math.max(0, Math.min(maxPanOffset, p + panStep)));
    }
  };

  const activeIdx = hoverIdx !== null && candles[hoverIdx] ? hoverIdx : candles.length - 1;
  const activeCandle = candles[activeIdx];
  const activeMa7 = indicators.ma7[activeIdx];
  const activeMa25 = indicators.ma25[activeIdx];
  const activeEma12 = indicators.ema12[activeIdx];
  const activeEma26 = indicators.ema26[activeIdx];
  const activeRsi = indicators.rsi[activeIdx];

  // A LIMIT order that already crosses the best bid/ask fills immediately as a
  // taker at the market price on the server, so the preview must use taker
  // rate + market execution price for those, and maker + limit price otherwise.
  const previewLimitPrice = Number(priceInput || 0);
  const isCrossingLimitPreview =
    tradeMode === 'SPOT' &&
    orderType !== 'MARKET' &&
    previewLimitPrice > 0 &&
    !!pair &&
    (side === 'BUY' ? pair.ask <= previewLimitPrice : pair.bid >= previewLimitPrice);
  const previewExecPrice = isCrossingLimitPreview
    ? side === 'BUY'
      ? pair?.ask || 0
      : pair?.bid || 0
    : activeQuotePrice;
  const buyPreviewFeeRate =
    tradeMode === 'SPOT' && orderType !== 'MARKET' && !isCrossingLimitPreview ? makerRate : takerRate;
  const maxBuyCoin =
    previewExecPrice > 0
      ? (Math.max(0, effectiveMainBalance - Number((effectiveMainBalance * buyPreviewFeeRate).toFixed(2))) /
          previewExecPrice) *
        (tradeMode === 'POSITION' ? 5 : 1)
      : 0;
  const openOrders = useMemo(() => trades.filter((t) => t.status === 'OPEN'), [trades]);
  const activeHoldings = useMemo(() => holdings.filter((h) => Number(h.quantity) > 0), [holdings]);
  const openOrdersTotalPnl = useMemo(() => {
    let pnl = 0;
    let cost = 0;
    for (const t of openOrders) {
      if (t.order_mode !== 'POSITION') continue;
      cost += Number(t.amount_usd || 0);
      pnl += computeLivePnl(t);
    }
    const totalPnl = Number(pnl.toFixed(2));
    const totalPct = cost > 0 ? (totalPnl / cost) * 100 : 0;
    return { totalPnl, totalPct, hasPnl: cost > 0 };
  }, [openOrders]);
  const holdingsTotalPnl = useMemo(() => {
    let pnl = 0;
    let cost = 0;
    for (const h of activeHoldings) {
      const m = markets.find((x) => x.base_asset === h.asset);
      const liveP = m ? m.current_price : Number(h.avg_entry_price || 0);
      const c = Number((Number(h.quantity) * Number(h.avg_entry_price || 0)).toFixed(2));
      const v = Number((Number(h.quantity) * liveP).toFixed(2));
      cost += c;
      pnl += v - c;
    }
    const totalPnl = Number(pnl.toFixed(2));
    const totalPct = cost > 0 ? (totalPnl / cost) * 100 : 0;
    return { totalPnl, totalPct, hasPnl: cost > 0 };
  }, [activeHoldings, markets]);
  const headerPnl = bottomTab === 'HOLDINGS' ? holdingsTotalPnl : openOrdersTotalPnl;
  const pairOpenOrders = useMemo(
    () => (pair ? openOrders.filter((t) => t.symbol === pair.symbol) : []),
    [openOrders, pair]
  );
  const historyOrders = useMemo(
    () =>
      trades.filter((t) => {
        if (t.status === 'OPEN') return false;
        if (t.status === 'SETTLED' && t.side === 'BUY' && (t.order_mode === 'SPOT' || t.order_mode === 'LIMIT')) {
          return false;
        }
        return true;
      }),
    [trades]
  );
  const filteredMarkets = useMemo(() => {
    const q = pairSearch.trim().toLowerCase();
    if (!q) return markets;
    return markets.filter((m) => m.symbol.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
  }, [markets, pairSearch]);

  return (
    <div className="space-y-3">
      {/* Error popup (project-wide): wrong message উপরে banner নয়, popup box-এ */}
      <ErrorPopupModal
        open={notice?.type === 'err'}
        message={notice?.text || ''}
        onClose={() => setNotice(null)}
      />
      {notice && notice.type === 'ok' && (
        <div
          className={`border text-xs px-4 py-2.5 rounded-lg flex items-center justify-between ${
            notice.type === 'ok'
              ? 'border-[#10b981]/30 bg-[#10b981]/12 text-[#10b981]'
              : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/12 text-[#ff3b3b]'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="font-medium hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {/* MOBILE SPOT TRADING (BINANCE STYLE, < 1024px) */}
      {pair && (
        <div className="lg:hidden flex flex-col w-full gap-2 px-0 pb-4 bg-[#0a0c10] text-[#f4f5f7] overflow-x-hidden">
          {/* 1. Pair Header (pair + star, big price, 24h stats, timeframe/tools) */}
          <section className="bg-[#11141c] border border-[#262d3f]/60 rounded-xl px-3 py-2 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setMobilePairSheetOpen(true)}
                className="flex min-w-0 cursor-pointer items-center gap-1.5"
              >
                <CryptoIcon symbol={pair.base_asset} size="sm" />
                <span className="truncate text-[17px] leading-[22px] text-on-surface font-bold tracking-tight">
                  {pair.symbol}
                </span>
                <span className="material-symbols-outlined text-[#b2b7c7] text-[18px]">arrow_drop_down</span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] leading-[13px] font-semibold tabular-nums font-mono-tabular ${
                    pair.change_24h_pct >= 0
                      ? 'bg-[#10b981]/15 text-[#10b981]'
                      : 'bg-[#ff3b3b]/15 text-[#ff3b3b]'
                  }`}
                >
                  {pair.change_24h_pct >= 0 ? '+' : ''}
                  {pair.change_24h_pct.toFixed(2)}%
                </span>
              </button>

              <button
                type="button"
                aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                aria-pressed={isFavorite}
                onClick={() => toggleFavorite(pair.symbol)}
                className={`flex h-8 w-10 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                  isFavorite
                    ? 'border-[#ffb732]/60 bg-[#ffb732]/10 text-[#ffb732]'
                    : 'border-white/15 bg-white/[0.03] text-on-surface-variant hover:text-[#ffb732]'
                }`}
              >
                <Star size={15} fill={isFavorite ? 'currentColor' : 'none'} />
              </button>
            </div>

            {/* Big price + 24h Vol (left) · 24h High/Low/Turnover (right) */}
            <div className="mt-1 flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-col">
                <span
                  className={`text-[22px] leading-[28px] font-bold tabular-nums font-mono-tabular ${
                    pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {formatUsd(pair.current_price, priceDecimals)}
                </span>
                <span className="truncate text-[10px] leading-[13px] text-[#b2b7c7] tabular-nums font-mono-tabular">
                  ≈ {formatCompactNumber(pair.current_price > 0 ? turnover24h / pair.current_price : 0)}{' '}
                  {pair.base_asset} 24h Vol
                </span>
              </div>
              <div className="grid shrink-0 grid-cols-[auto_auto] gap-x-3 gap-y-[3px] text-right">
                <span className="whitespace-nowrap text-[10px] leading-[13px] text-[#b2b7c7]">24h High</span>
                <span className="whitespace-nowrap text-[10px] leading-[13px] font-semibold text-on-surface tabular-nums font-mono-tabular">
                  {formatUsd(high24h, priceDecimals)}
                </span>
                <span className="whitespace-nowrap text-[10px] leading-[13px] text-[#b2b7c7]">24h Low</span>
                <span className="whitespace-nowrap text-[10px] leading-[13px] font-semibold text-on-surface tabular-nums font-mono-tabular">
                  {formatUsd(low24h, priceDecimals)}
                </span>
                <span className="whitespace-nowrap text-[10px] leading-[13px] text-[#b2b7c7]">24h Turnover</span>
                <span className="whitespace-nowrap text-[10px] leading-[13px] font-semibold text-on-surface tabular-nums font-mono-tabular">
                  {formatCompactNumber(turnover24h)}
                </span>
              </div>
            </div>

            {/* Time / timeframes / chart tools */}
            <div className="flex items-center justify-between gap-1 mt-2 pt-1.5 border-t border-surface-high/50">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="text-[10px] text-[#b2b7c7] shrink-0">Time</span>
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0">
                  {(['15m', '30m', '1h', '2h', '1d', '7d'] as const).map((tf) => {
                    const active = timeframe === tf;
                    return (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setTimeframe(tf)}
                        className={`px-1 py-0.5 text-[11px] relative transition-colors shrink-0 ${
                          active
                            ? 'font-bold text-[#f4f5f7]'
                            : 'font-medium text-[#a1a5b4] hover:text-[#f4f5f7]'
                        }`}
                      >
                        {timeframeLabel(tf)}
                        {active && (
                          <span className="absolute -bottom-[1px] left-0.5 right-0.5 h-[2px] bg-[#ffb732] rounded-full" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label="Depth"
                  onClick={() => setMobileFullChartOpen(true)}
                  className="flex items-center gap-1 text-[11px] font-medium text-[#a1a5b4] hover:text-[#f4f5f7] px-1"
                >
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" className="shrink-0">
                    <line x1="6" y1="3" x2="6" y2="21" stroke="#0ECB81" strokeWidth="1.6" />
                    <rect x="3" y="7" width="6" height="9" rx="1" fill="#0ECB81" />
                    <line x1="18" y1="3" x2="18" y2="21" stroke="#ff3b3b" strokeWidth="1.6" />
                    <rect x="15" y="9" width="6" height="9" rx="1" fill="#ff3b3b" />
                  </svg>
                  Depth
                </button>
              </div>
            </div>
          </section>

          {/* 2. Compact Binance-Style Live Candlestick & MA Chart */}
          {mobileChartExpanded && (
            <section className="bg-[#11141c] border border-[#262d3f]/60 rounded-xl p-2 shadow-sm flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-1 px-0.5 border-b border-[#262d3f]/50 pb-1">
                <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide text-[#a1a5b4]">Indicators</span>
                <div className="flex min-w-0 items-center gap-1">
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    <button
                      type="button"
                      aria-pressed={showMa}
                      onClick={() => setShowMa((v) => !v)}
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        showMa ? 'bg-[#ffb732]/15 text-[#ffb732]' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      MA
                    </button>
                    <button
                      type="button"
                      aria-pressed={showEma}
                      onClick={() => setShowEma((v) => !v)}
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        showEma ? 'bg-[#ffb732]/15 text-[#ffb732]' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      EMA
                    </button>
                    <button
                      type="button"
                      aria-pressed={showBoll}
                      onClick={() => setShowBoll((v) => !v)}
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        showBoll ? 'bg-[#ffb732]/15 text-[#ffb732]' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      BOLL
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-label="Open full Binance chart"
                    onClick={() => setMobileFullChartOpen(true)}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#000000] text-[#a1a5b4] hover:text-[#ffb732]"
                  >
                    <span className="material-symbols-outlined text-[15px]">open_in_full</span>
                  </button>
                </div>
              </div>

              {(() => {
                const totalCandles = candles.length;
                const wantCount = Math.max(1, Math.min(mobileZoomCount, totalCandles));
                const maxPanOffset = Math.max(0, totalCandles - wantCount);
                const panOff = Math.min(mobilePanOffset, maxPanOffset);
                const endIdx = Math.max(wantCount, totalCandles - panOff);
                const startIdx = Math.max(0, endIdx - wantCount);
                const slice = candles.slice(startIdx, endIdx);
                const ma7Slice = indicators.ma7.slice(startIdx);
                const ma25Slice = indicators.ma25.slice(startIdx);
                const ema12Slice = indicators.ema12.slice(startIdx);
                const bollUpSlice = indicators.bollUpper.slice(startIdx);
                const bollMidSlice = indicators.bollMid.slice(startIdx);
                const bollLowSlice = indicators.bollLower.slice(startIdx);
                if (slice.length === 0) {
                  return (
                    <div className="w-full h-[240px] bg-[#000000] rounded-lg flex items-center justify-center text-[11px] text-[#a1a5b4]">
                      Loading market candles...
                    </div>
                  );
                }
                const highs = slice.map((c) => c.high);
                const lows = slice.map((c) => c.low);
                const maxP = Math.max(...highs);
                const minP = Math.min(...lows);
                const span = Math.max(maxP - minP, maxP * 0.002 || 1);
                const maxVol = Math.max(...slice.map((c) => c.vol || 1), 1);
                const W = 310;
                const H = 240;
                const chartTop = 12;
                const chartBottom = 165;
                const volTop = 177;
                const volBottom = 232;
                const yFor = (val: number) => chartTop + ((maxP - val) / span) * (chartBottom - chartTop);
                const stepX = W / Math.max(1, slice.length);
                const barW = Math.max(3, Math.min(18, stepX * 0.72));

                const buildPath = (arr: (number | null)[]) =>
                  arr
                    .map((v, idx) => {
                      if (v === null || !Number.isFinite(v)) return null;
                      const x = idx * stepX + stepX / 2;
                      const y = yFor(v);
                      return `${idx === 0 || arr[idx - 1] === null ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                    })
                    .filter(Boolean)
                    .join(' ');

                const maxIdx = highs.indexOf(maxP);
                const minIdx = lows.indexOf(minP);
                const lastY = yFor(pair.current_price);
                const liveTopPx = Math.max(4, Math.min(chartBottom - 20, lastY - 8));
                const miniTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => maxP - r * span);

                // Countdown until the current candle closes (Binance-style timer under live price).
                // Tie the boundary to the selected timeframe so a stale candle from the
                // previous interval cannot stretch the remaining time.
                const bucketStart = floorToBucket(clockNow, timeframe);
                const lastCandleTime = slice[slice.length - 1]?.time;
                const boundaryStart =
                  lastCandleTime != null &&
                  Number.isFinite(lastCandleTime) &&
                  lastCandleTime === bucketStart
                    ? lastCandleTime
                    : bucketStart;
                const candleEnd = candleEndFor(boundaryStart, timeframe);
                const remainingMs = Math.max(0, candleEnd - clockNow);

                return (
                  <>
                  <div
                    className="w-full h-[240px] bg-[#000000] rounded-lg overflow-hidden relative flex touch-none select-none cursor-grab active:cursor-grabbing"
                    onPointerDown={handleMobileChartPointerDown}
                    onPointerMove={handleMobileChartPointerMove}
                    onPointerUp={endMobileChartPointer}
                    onPointerCancel={endMobileChartPointer}
                    onDoubleClick={() => {
                      setMobileZoomCount(MOBILE_DEFAULT_ZOOM);
                      setMobilePanOffset(0);
                    }}
                  >
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <span className="text-[26px] font-extrabold tracking-[0.35em] text-white/[0.045] select-none">NEPEFY</span>
                    </div>
                    <svg viewBox={`0 0 ${W} ${H}`} className="flex-1 min-w-0 h-full" preserveAspectRatio="none">
                      {[0.25, 0.5, 0.75, 1].map((r) => (
                        <line
                          key={r}
                          x1="0"
                          y1={chartTop + r * (chartBottom - chartTop)}
                          x2={W}
                          y2={chartTop + r * (chartBottom - chartTop)}
                          stroke="#262626"
                          strokeWidth="1"
                          strokeDasharray="3 3"
                          strokeOpacity="0.55"
                        />
                      ))}
                      <line x1="0" y1={volTop - 4} x2={W} y2={volTop - 4} stroke="#1c1c1c" strokeWidth="1" />
                      <line
                        x1="0"
                        y1={lastY}
                        x2={W}
                        y2={lastY}
                        stroke={pair.change_24h_pct >= 0 ? '#0ECB81' : '#ff3b3b'}
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        strokeOpacity="0.85"
                      />
{maxIdx >= 0 && (
                        <text x={Math.min(W - 42, Math.max(4, maxIdx * stepX + stepX / 2))} y={Math.max(10, yFor(maxP) - 4)} fill="#848E9C" fontSize="8.5" fontFamily="monospace">
                          {formatUsd(maxP, priceDecimals)}
                        </text>
                      )}
                      {minIdx >= 0 && (
                        <text x={Math.min(W - 42, Math.max(4, minIdx * stepX + stepX / 2))} y={Math.min(chartBottom - 2, yFor(minP) + 10)} fill="#848E9C" fontSize="8.5" fontFamily="monospace">
                          {formatUsd(minP, priceDecimals)}
                        </text>
                      )}
                      {slice.map((c, idx) => {
                        const xCenter = idx * stepX + stepX / 2;
                        const isGreen = c.close >= c.open;
                        const color = isGreen ? '#0ECB81' : '#ff3b3b';
                        const yHigh = yFor(c.high);
                        const yLow = yFor(c.low);
                        const yOpen = yFor(c.open);
                        const yClose = yFor(c.close);
                        const bodyTop = Math.min(yOpen, yClose);
                        const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
                        return (
                          <g key={c.time || idx}>
                            <line x1={xCenter} y1={yHigh} x2={xCenter} y2={yLow} stroke={color} strokeWidth="1.1" />
                            <rect
                              x={xCenter - barW / 2}
                              y={bodyTop}
                              width={barW}
                              height={bodyH}
                              fill={color}
                            />
                          </g>
                        );
                      })}
                      {slice.map((c, idx) => {
                        const xCenter = idx * stepX + stepX / 2;
                        const volH = Math.max(1, ((c.vol || 0) / maxVol) * (volBottom - volTop));
                        const isGreen = c.close >= c.open;
                        return (
                          <rect
                            key={`vol-${c.time || idx}`}
                            x={xCenter - barW / 2}
                            y={volBottom - volH}
                            width={barW}
                            height={volH}
                            fill={isGreen ? '#0ECB81' : '#ff3b3b'}
                            fillOpacity="0.45"
                          />
                        );
                      })}
                      <text x="2" y={volTop + 8} fill="#b2b7c7" fontSize="7.5" fontFamily="monospace">VOL</text>
{showBoll && (
                        <>
                          <path d={buildPath(bollUpSlice)} fill="none" opacity="0.75" stroke="#F0B90B" strokeWidth="1" strokeDasharray="2 2" />
                          <path d={buildPath(bollMidSlice)} fill="none" opacity="0.75" stroke="#E879F9" strokeWidth="1" />
                          <path d={buildPath(bollLowSlice)} fill="none" opacity="0.75" stroke="#38BDF8" strokeWidth="1" strokeDasharray="2 2" />
                        </>
                      )}
                      {showMa && (
                        <>
                          <path d={buildPath(ma7Slice)} fill="none" stroke="#F0B90B" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                          <path d={buildPath(ma25Slice)} fill="none" stroke="#E879F9" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                        </>
                      )}
                      {showEma && (
                        <path d={buildPath(ema12Slice)} fill="none" stroke="#38BDF8" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
                      )}
                    </svg>

                    <div className="w-[15%] min-w-[52px] shrink-0 h-full flex flex-col py-2 pr-1.5 text-[8.5px] text-[#a1a5b4] relative select-none font-mono-tabular border-l border-[#000000]/70">
                      <div
                        className="flex flex-col justify-between"
                        style={{ height: `${(chartBottom / H) * 100}%` }}
                      >
                        {miniTicks.map((tk, idx) => (
                          <span key={idx} className="truncate tabular-nums text-right">
                            {formatUsd(tk, priceDecimals)}
                          </span>
                        ))}
                      </div>
                      <div className="flex-1 flex items-end justify-end text-[8px] text-[#b2b7c7]">Vol</div>
                      <div
                        className={`absolute right-0 flex flex-col items-end px-1.5 py-0.5 rounded-l tabular-nums text-[#000000] ${
                          pair.change_24h_pct >= 0 ? 'bg-[#10b981]' : 'bg-[#ff3b3b]'
                        }`}
                        style={{ top: `${liveTopPx}px` }}
                      >
                        <span className="text-[9px] leading-[11px] font-bold">{formatUsd(pair.current_price, priceDecimals)}</span>
                        <span className="text-[8px] leading-[10px] font-medium opacity-80">
                          {formatCountdown(remainingMs)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between w-[85%] pt-1 text-[#a1a5b4] text-[10px] tabular-nums font-mono-tabular">
                    {[0, 0.25, 0.5, 0.75, 1].map((r, idx) => {
                      const c = slice[Math.min(slice.length - 1, Math.floor(r * (slice.length - 1)))];
                      return (
                        <span key={idx}>
                          {c?.time
                            ? TIMEFRAME_MS[timeframe] >= TIMEFRAME_MS['1d']
                              ? new Date(c.time).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' })
                              : new Date(c.time).toLocaleTimeString('en-US', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: false,
                                })
                            : ''}
                        </span>
                      );
                    })}
                  </div>
                  </>
                );
              })()}
            </section>
          )}

          {/* 3. Main Split Layout (Order Book left, Trade Form right on mobile) */}
          <section className="grid grid-cols-12 gap-2 items-stretch min-w-0">
            {/* LEFT COLUMN: Trade Order Form */}
            <form
              onSubmit={handleSubmitOrder}
              className="order-2 col-span-7 min-w-0 overflow-hidden bg-surface-low border border-white/[0.08] rounded-xl p-2 flex flex-col gap-2 shadow-sm"
            >
              {/* Buy / Sell Segmented Toggle */}
              <div className="grid grid-cols-2 gap-1 bg-surface-lowest p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setSide('BUY')}
                  className={`py-1.5 rounded text-center text-[14px] leading-[20px] transition-all ${
                    side === 'BUY'
                      ? 'bg-[#10b981] text-white font-bold shadow-sm'
                      : 'text-[#b2b7c7] hover:text-[#10b981] font-semibold'
                  }`}
                >
                  {tradeMode === 'SPOT' ? 'Buy' : 'Long'}
                </button>
                <button
                  type="button"
                  onClick={() => setSide('SELL')}
                  className={`py-1.5 rounded text-center text-[14px] leading-[20px] transition-all ${
                    side === 'SELL'
                      ? 'bg-[#ff3b3b] text-white font-bold shadow-sm'
                      : 'text-[#b2b7c7] hover:text-[#ff3b3b] font-semibold'
                  }`}
                >
                  {tradeMode === 'SPOT' ? 'Sell' : 'Short'}
                </button>
              </div>

              {/* Order Type Selector */}
              <button
                type="button"
                onClick={() => {
                  // Mobile cycles Limit <-> Market only: spot stop-limit and
                  // post-only are not supported server-side, and Position
                  // entry is always at market (TP/SL is set in the desktop
                  // Position ticket).
                  const next: OrderType = orderType === 'LIMIT' ? 'MARKET' : 'LIMIT';
                  setOrderType(next);
                }}
                className="flex items-center justify-between bg-surface-container border border-white/[0.09] px-2 py-1.5 rounded-lg text-on-surface"
              >
                <div className="flex items-center gap-1">
                  <span className="material-symbols-outlined text-[#b2b7c7] text-[15px]">info</span>
                  <span className="text-[12px] leading-[16px] font-semibold">
                    {orderType === 'MARKET' ? 'Market' : 'Limit'}
                  </span>
                </div>
                <span className="material-symbols-outlined text-[#b2b7c7] text-[16px]">arrow_drop_down</span>
              </button>

              {/* Price (USDT) Input */}
              <div className="flex items-center bg-surface-container border border-white/[0.12] focus-within:border-[#ffb732]/50 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  aria-label="Decrease Price"
                  disabled={orderType === 'MARKET' || tradeMode === 'POSITION'}
                  onClick={() => nudgePrice(-1)}
                  className="w-7 h-8 flex items-center justify-center text-[#b2b7c7] hover:text-on-surface font-bold text-lg disabled:opacity-40"
                >
                  -
                </button>
                <div className="flex-1 flex flex-col items-center min-w-0">
                  <span className="text-[10px] text-[#b2b7c7] leading-tight">Price (USDT)</span>
                  {orderType === 'MARKET' || tradeMode === 'POSITION' ? (
                    <span className="text-[13px] font-bold text-[#b2b7c7] py-0.5">Market Price</span>
                  ) : (
                    <input
                      type="number"
                      step="any"
                      value={priceInput}
                      onChange={(e) => handlePriceInputChange(e.target.value)}
                      className="w-full bg-transparent text-center text-[14px] leading-[20px] text-on-surface font-bold focus:outline-none tabular-nums font-mono-tabular p-0 border-0 focus:ring-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Increase Price"
                  disabled={orderType === 'MARKET' || tradeMode === 'POSITION'}
                  onClick={() => nudgePrice(1)}
                  className="w-7 h-8 flex items-center justify-center text-[#b2b7c7] hover:text-on-surface font-bold text-lg disabled:opacity-40"
                >
                  +
                </button>
              </div>

              {/* Amount (Base) Input */}
              <div className="flex items-center bg-surface-container border border-white/[0.12] focus-within:border-[#ffb732]/50 rounded-lg px-1.5 py-1">
                <button
                  type="button"
                  aria-label="Decrease Amount"
                  onClick={() => nudgeQty(-1)}
                  className="w-7 h-8 flex items-center justify-center text-[#b2b7c7] hover:text-on-surface font-bold text-lg"
                >
                  -
                </button>
                <div className="flex-1 flex flex-col items-center min-w-0">
                  <span className="text-[10px] text-[#b2b7c7] leading-tight">Amount ({pair.base_asset})</span>
                  <input
                    type="number"
                    step="any"
                    value={qtyInput}
                    onChange={(e) => handleQtyChange(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-transparent text-center text-[14px] leading-[20px] text-on-surface font-bold focus:outline-none tabular-nums font-mono-tabular placeholder:text-[#8a91a4] p-0 border-0 focus:ring-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </div>
                <button
                  type="button"
                  aria-label="Increase Amount"
                  onClick={() => nudgeQty(1)}
                  className="w-7 h-8 flex items-center justify-center text-[#b2b7c7] hover:text-on-surface font-bold text-lg"
                >
                  +
                </button>
              </div>

              {/* 4-step Percentage Selector */}
              <div className="grid grid-cols-4 gap-1">
                {[25, 50, 75, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applySliderPercentage(pct)}
                    className={`py-1 rounded text-center text-[11px] font-semibold transition-colors ${
                      sliderPct === pct
                        ? 'bg-surface-high text-[#ffb732]'
                        : 'bg-surface-container text-on-surface-variant hover:text-[#ffb732] hover:bg-surface-high'
                    }`}
                  >
                    {pct}%
                  </button>
                ))}
              </div>

              {/* Total (USDT) Input */}
              <div className="flex items-center bg-surface-container border border-white/[0.14] focus-within:border-[#ffb732]/60 rounded-lg px-1.5 py-2">
                <button
                  type="button"
                  aria-label="Decrease Total"
                  onClick={() => nudgeTotal(-1)}
                  className="w-7 h-8 flex items-center justify-center text-[#b2b7c7] hover:text-on-surface font-bold text-lg"
                >
                  -
                </button>
                <div className="flex flex-col items-center flex-1 min-w-0">
                  <span className="text-[10px] text-[#b2b7c7] leading-tight">Total (USDT)</span>
                  <input
                    type="number"
                    step="any"
                    value={orderValueInput}
                    onChange={(e) => handleOrderValueChange(e.target.value)}
                    placeholder="0.00"
                    className="w-full bg-transparent text-center text-[18px] leading-[24px] text-on-surface font-bold focus:outline-none tabular-nums font-mono-tabular placeholder:text-[#8a91a4] p-0 border-0 focus:ring-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </div>
                <button
                  type="button"
                  aria-label="Increase Total"
                  onClick={() => nudgeTotal(1)}
                  className="w-7 h-8 flex items-center justify-center text-[#b2b7c7] hover:text-on-surface font-bold text-lg"
                >
                  +
                </button>
              </div>

              {/* Avail Balance Row */}
              <div className="flex items-center justify-between text-[#b2b7c7] text-[11px] pt-0.5">
                <span>Avail</span>
                <span className="text-on-surface font-semibold tabular-nums font-mono-tabular">
                  {side === 'BUY' || tradeMode === 'POSITION'
                    ? `${formatUsd(effectiveMainBalance)} USDT`
                    : `${availableCoin.toFixed(Math.min(4, qtyDecimals))} ${pair.base_asset}`}
                </span>
              </div>

              {/* Estimated fee preview (same rates the server charges) */}
              {(() => {
                const feeBase =
                  side === 'SELL' && tradeMode === 'SPOT'
                    ? Number(qtyInput || 0) * previewExecPrice
                    : Number(orderValueInput || 0);
                const oneFee = Number((Math.max(0, feeBase) * buyPreviewFeeRate).toFixed(2));
                const totalEstFee = tradeMode === 'POSITION' ? Number((oneFee * 2).toFixed(2)) : oneFee;
                const feeLabel =
                  tradeMode === 'POSITION'
                    ? `Est. Fee · Open + Close (${takerPct.toFixed(2)}%)`
                    : buyPreviewFeeRate === makerRate
                      ? `Est. Fee · Maker (${makerPct.toFixed(2)}%)`
                      : `Est. Fee · Taker (${takerPct.toFixed(2)}%)`;
                return (
                  <div className="flex items-center justify-between text-[#b2b7c7] text-[11px]">
                    <span>{feeLabel}</span>
                    <span className="text-on-surface font-semibold tabular-nums font-mono-tabular">
                      ${formatUsd(totalEstFee)}
                    </span>
                  </div>
                );
              })()}

              {/* Submit CTA */}
              <button
                type="submit"
                disabled={busy}
                className={`w-full py-2.5 rounded-lg text-[16px] leading-[22px] font-bold shadow-md hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center mt-auto disabled:opacity-50 ${
                  side === 'BUY' ? 'bg-[#10b981] text-white' : 'bg-[#ff3b3b] text-white'
                }`}
              >
                <span>
                  {busy ? (
                    <LoadingBars />
                  ) : tradeMode === 'POSITION' ? (
                    `${side === 'BUY' ? 'Long' : 'Short'} ${pair.base_asset}`
                  ) : (
                    `${side === 'BUY' ? 'Buy' : 'Sell'} ${pair.base_asset}`
                  )}
                </span>
              </button>
            </form>

            {/* RIGHT COLUMN: Live Order Book */}
            <div className="order-1 col-span-5 min-w-0 overflow-hidden bg-surface-low rounded-xl p-2 flex flex-col justify-between shadow-sm">
              <div className="flex items-center justify-between text-[#b2b7c7] text-[10px] mb-1 px-0.5">
                <span>Price (USDT)</span>
                <span className="text-right">Amount ({pair.base_asset})</span>
              </div>

              {/* 5 Red Ask Rows */}
              <div className="flex flex-col gap-0.5 text-right text-[11px] tabular-nums font-mono-tabular">
                {orderBook.asks.slice(-5).map((row, idx) => (
                  <button
                    key={`mob2-ask-${idx}`}
                    type="button"
                    onClick={() => handleSelectBookPrice(row.price)}
                    className="relative flex items-center justify-between py-0.5 px-0.5 rounded overflow-hidden w-full text-left"
                  >
                    <div
                      className="absolute right-0 top-0 bottom-0 bg-[#ff3b3b]/15 pointer-events-none"
                      style={{ width: `${row.depthPct}%` }}
                    />
                    <span className="text-[#ff3b3b] font-semibold z-10 text-[11px]">
                      {formatUsd(row.price, priceDecimals)}
                    </span>
                    <span className="text-on-surface-variant z-10 text-[11px]">
                      {row.qty.toFixed(Math.min(3, qtyDecimals))}
                    </span>
                  </button>
                ))}
              </div>

              {/* Prominent Current Price */}
              <div className="my-1.5 py-1.5 px-1.5 bg-surface-container rounded flex flex-col justify-center">
                <div className="flex items-center gap-0.5">
                  <span
                    className={`text-[13px] font-bold tabular-nums font-mono-tabular leading-tight truncate ${
                      pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {formatUsd(pair.current_price, priceDecimals)}
                  </span>
                  <span
                    className={`material-symbols-outlined text-[15px] ${
                      pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {pair.change_24h_pct >= 0 ? 'arrow_upward' : 'arrow_downward'}
                  </span>
                </div>
                <span className="text-[10px] text-[#b2b7c7] tabular-nums font-mono-tabular">
                  ≈ ${formatUsd(pair.current_price, priceDecimals)}
                </span>
              </div>

              {/* 5 Green Bid Rows */}
              <div className="flex flex-col gap-0.5 text-right text-[11px] tabular-nums font-mono-tabular">
                {orderBook.bids.slice(0, 5).map((row, idx) => (
                  <button
                    key={`mob2-bid-${idx}`}
                    type="button"
                    onClick={() => handleSelectBookPrice(row.price)}
                    className="relative flex items-center justify-between py-0.5 px-0.5 rounded overflow-hidden w-full text-left"
                  >
                    <div
                      className="absolute right-0 top-0 bottom-0 bg-[#10b981]/15 pointer-events-none"
                      style={{ width: `${row.depthPct}%` }}
                    />
                    <span className="text-[#10b981] font-semibold z-10 text-[11px]">
                      {formatUsd(row.price, priceDecimals)}
                    </span>
                    <span className="text-on-surface-variant z-10 text-[11px]">
                      {row.qty.toFixed(Math.min(3, qtyDecimals))}
                    </span>
                  </button>
                ))}
              </div>

              {/* Bottom Row: Precision Toggle */}
              <div className="mt-2 pt-1 flex items-center justify-between text-[#b2b7c7] text-[11px]">
                <button
                  type="button"
                  onClick={() => setPriceStepMultiplier((prev) => (prev === 1 ? 5 : prev === 5 ? 10 : 1))}
                  className="bg-surface-container px-2 py-0.5 rounded text-on-surface flex items-center gap-0.5 text-[11px] font-mono-tabular"
                >
                  {(Math.pow(10, -priceDecimals) * priceStepMultiplier).toFixed(priceDecimals)}
                  <span className="material-symbols-outlined text-[14px]">expand_more</span>
                </button>
                <span className="text-[10px] font-mono-tabular">
                  <span className="text-[#10b981]">{orderBook.bidRatio}%</span> /{' '}
                  <span className="text-[#ff3b3b]">{orderBook.askRatio}%</span>
                </span>
              </div>
            </div>
          </section>

          {/* 4. Bottom Section: Open Orders, Funds, Order History */}
          <section className="bg-surface-low rounded-xl px-2 py-3 flex flex-col gap-2 shadow-sm">
            <div className="flex items-center justify-between border-b border-surface-high/60 pb-1">
              <div className="flex items-center gap-4">
                {(
                  [
                    { key: 'OPEN_ORDERS', label: `Open Orders (${openOrders.length})` },
                    { key: 'HOLDINGS', label: `Holdings (${activeHoldings.length})` },
                  ] as const
                ).map((t) => {
                  const active = bottomTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setBottomTab(t.key)}
                      className={`text-[13px] leading-[18px] relative pb-1.5 transition-colors ${
                        active ? 'text-[#ffb732] font-bold' : 'text-[#b2b7c7] hover:text-on-surface font-semibold'
                      }`}
                    >
                      {t.label}
                      {active && <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#ffb732] rounded-full" />}
                    </button>
                  );
                })}
              </div>
              {(bottomTab === 'OPEN_ORDERS' || bottomTab === 'HOLDINGS') && headerPnl.hasPnl && (
                <span className="flex items-baseline gap-2 whitespace-nowrap text-[11px] leading-[14px]">
                  <span className="font-medium text-on-surface-variant">Total PnL</span>
                  <span
                    className={`font-bold font-mono-tabular ${
                      headerPnl.totalPnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {headerPnl.totalPnl >= 0
                      ? `+$${formatUsd(headerPnl.totalPnl)}`
                      : `-$${formatUsd(Math.abs(headerPnl.totalPnl))}`}
                  </span>
                </span>
              )}
            </div>

            {bottomTab === 'OPEN_ORDERS' && (
              <>
                <div className="flex items-center justify-between py-0.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={mobileHideOtherPairs}
                      onChange={(e) => setMobileHideOtherPairs(e.target.checked)}
                      className="w-3.5 h-3.5 rounded bg-surface-container border-[#262d3f] text-[#ffb732]"
                    />
                    <span className="text-[11px] text-on-surface-variant">Hide Other Pairs</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setBottomTab('ORDER_HISTORY')}
                    className="text-[#b2b7c7] hover:text-[#ffb732] transition-colors flex items-center gap-0.5 text-[11px]"
                  >
                    <span className="material-symbols-outlined text-[15px]">receipt_long</span>
                    <span>All</span>
                  </button>
                </div>

                {(() => {
                  const list = mobileHideOtherPairs ? pairOpenOrders : openOrders;

                  if (list.length === 0) {
                    return (
                      <div className="py-6 text-center text-xs text-[#b2b7c7]">
                        No open trades or limit orders for {mobileHideOtherPairs ? pair.symbol : 'any pair'}.
                      </div>
                    );
                  }
                  return (
                    <div className="flex flex-col gap-2">
                      {list.map((ord) => {
                        const isPos = ord.order_mode === 'POSITION';
                        const isOrdBuy = ord.side === 'BUY' || ord.side === 'LONG';
                        const m = markets.find((x) => x.symbol === ord.symbol);
                        const entryP = Number(ord.limit_price || ord.entry_price || 0);
                        const liveP = m ? m.current_price : entryP;
                        const pDec = getPriceDecimals(entryP || liveP);
                        const qDec = getQtyDecimals(entryP || liveP);
                        const pnl = isPos ? computeLivePnl(ord) : 0;
                        const pnlPct = ord.amount_usd > 0 ? (pnl / ord.amount_usd) * 100 : 0;
                        const isBusyRow = closingId === ord.id;

                        return (
                          <div key={ord.id} className="bg-surface-container rounded-lg p-2.5 flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedSymbol(ord.symbol)}
                                className="flex items-center gap-1.5 text-left min-w-0"
                              >
                                <span
                                  className={`text-[11px] px-1.5 py-0.5 rounded font-bold ${
                                    isOrdBuy ? 'bg-[#10b981]/20 text-[#10b981]' : 'bg-[#ff3b3b]/20 text-[#ff3b3b]'
                                  }`}
                                >
                                  {ord.side}
                                </span>
                                <span className="text-[13px] text-on-surface font-bold truncate">{ord.symbol}</span>
                                <span className="text-[11px] text-[#b2b7c7] shrink-0">
                                  {isPos ? 'Margin' : ord.order_mode}
                                </span>
                              </button>

                              {isPos ? (
                                <button
                                  type="button"
                                  disabled={isBusyRow}
                                  onClick={() => handleClosePosition(ord.id)}
                                  className={`px-2.5 py-1 rounded text-[11px] font-semibold text-white shrink-0 disabled:opacity-60 ${
                                    pnl >= 0 ? 'bg-[#10b981] hover:bg-[#10b981]' : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                                  }`}
                                >
                                  {isBusyRow ? 'Closing...' : 'Close'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusyRow}
                                  onClick={() => handleCancelLimit(ord.id)}
                                  className="px-2.5 py-1 bg-surface-high text-on-surface-variant hover:text-[#ff3b3b] rounded text-[11px] font-semibold transition-colors shrink-0 disabled:opacity-60"
                                >
                                  {isBusyRow ? 'Cancelling...' : 'Cancel'}
                                </button>
                              )}
                            </div>

                            <div className="grid grid-cols-3 gap-1 text-left">
                              <div className="flex flex-col">
                                <span className="text-[10px] text-[#b2b7c7]">{isPos ? 'Entry (USDT)' : 'Price (USDT)'}</span>
                                <span className="text-[12px] text-on-surface font-semibold tabular-nums font-mono-tabular">
                                  {formatUsd(entryP, pDec)}
                                </span>
                              </div>
                              <div className="flex flex-col">
                                <span className="text-[10px] text-[#b2b7c7]">{isPos ? 'Live / Qty' : 'Amount'}</span>
                                <span className="text-[12px] text-on-surface font-semibold tabular-nums font-mono-tabular">
                                  {isPos
                                    ? `${formatUsd(liveP, pDec)}`
                                    : Number(ord.quantity || 0).toFixed(Math.min(4, qDec))}
                                </span>
                              </div>
                              <div className="flex flex-col text-right">
                                <span className="text-[10px] text-[#b2b7c7]">{isPos ? 'Live PnL' : 'Total (USDT)'}</span>
                                {isPos ? (
                                  <span
                                    className={`text-[12px] font-semibold tabular-nums font-mono-tabular ${
                                      pnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                                    }`}
                                  >
                                    {pnl >= 0 ? `+$${formatUsd(pnl)}` : `-$${formatUsd(Math.abs(pnl))}`} (
                                    {pnlPct >= 0 ? '+' : ''}
                                    {pnlPct.toFixed(1)}%)
                                  </span>
                                ) : (
                                  <span
                                    className={`text-[12px] font-semibold tabular-nums font-mono-tabular ${
                                      isOrdBuy ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                                    }`}
                                  >
                                    ${formatUsd(Number(ord.amount_usd || 0))}
                                  </span>
                                )}
                              </div>
                            </div>

                            {isPos && ord.admin_override === 'NONE' && (
                              <div className="flex items-center justify-between border-t border-[#262d3f]-variant/20 pt-1.5">
                                <span className="text-[10px] text-[#b2b7c7]">Liq. Price</span>
                                <span className="text-[12px] font-semibold text-on-surface tabular-nums font-mono-tabular">
                                  {formatUsd(positionLiquidationPrice(entryP, ord.side), pDec)}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}

                    </div>
                  );
                })()}
              </>
            )}

            {bottomTab === 'HOLDINGS' && (
              <div className="flex flex-col gap-2 pt-1">
                {activeHoldings.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#b2b7c7]">No spot holdings yet.</div>
                ) : (
                  <>
                      {activeHoldings.map((h) => {
                        const m = markets.find((x) => x.base_asset === h.asset);
                        const sym = m ? m.symbol : `${h.asset}/USDT`;
                        const entryP = Number(h.avg_entry_price || 0);
                        const livePrice = m ? m.current_price : entryP;
                        const pDec = getPriceDecimals(livePrice || entryP);
                        const qDec = getQtyDecimals(livePrice || entryP);
                        const costBasis = Number((Number(h.quantity) * entryP).toFixed(2));
                        const currentValue = Number((Number(h.quantity) * livePrice).toFixed(2));
                        const livePnl = Number((currentValue - costBasis).toFixed(2));
                        const pnlPct = costBasis > 0 ? (livePnl / costBasis) * 100 : 0;
                        const isBusyRow = closingId === `HOLDING:${h.asset}`;

                        return (
                          <div key={`mob-hold-${h.asset}`} className="bg-surface-container rounded-lg p-2.5 flex flex-col gap-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedSymbol(sym)}
                                className="flex items-center gap-1.5 text-left min-w-0"
                              >
                                <span className="text-[11px] px-1.5 py-0.5 rounded font-bold bg-[#10b981]/20 text-[#10b981]">
                                  Buy
                                </span>
                                <span className="text-[13px] text-on-surface font-bold truncate">{sym}</span>
                                <span className="text-[11px] text-[#b2b7c7] font-mono-tabular shrink-0">
                                  {Number(h.quantity).toFixed(Math.min(4, qDec))}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusyRow}
                                onClick={() => handleCloseSpotHolding(h.asset)}
                                className={`px-2.5 py-1 rounded text-[11px] font-semibold text-white shrink-0 disabled:opacity-60 ${
                                  livePnl >= 0 ? 'bg-[#10b981] hover:bg-[#10b981]' : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                                }`}
                              >
                                {isBusyRow ? 'Closing...' : 'Close Spot'}
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-1 text-left">
                              <div className="flex flex-col">
                                <span className="text-[10px] text-[#b2b7c7]">Avg Entry</span>
                                <span className="text-[12px] text-on-surface font-semibold tabular-nums font-mono-tabular">
                                  {formatUsd(entryP, pDec)}
                                </span>
                              </div>
                              <div className="flex flex-col">
                                <span className="text-[10px] text-[#b2b7c7]">Live Mark</span>
                                <span className="text-[12px] text-on-surface font-semibold tabular-nums font-mono-tabular">
                                  {formatUsd(livePrice, pDec)}
                                </span>
                              </div>
                              <div className="flex flex-col text-right">
                                <span className="text-[10px] text-[#b2b7c7]">Live PnL</span>
                                <span
                                  className={`text-[12px] font-semibold tabular-nums font-mono-tabular ${
                                    livePnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                                  }`}
                                >
                                  {livePnl >= 0 ? `+$${formatUsd(livePnl)}` : `-$${formatUsd(Math.abs(livePnl))}`} (
                                  {pnlPct >= 0 ? '+' : ''}
                                  {pnlPct.toFixed(1)}%)
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center justify-between border-t border-[#262d3f]-variant/20 pt-1.5">
                              <span className="text-[10px] text-[#b2b7c7]">Spot Trading (USDT)</span>
                              <span className="text-[12px] tabular-nums font-mono-tabular">
                                <span className="font-semibold text-on-surface">${formatUsd(costBasis)}</span>
                                <span className="text-[#b2b7c7] font-medium">
                                  {' · Live $'}
                                  {formatUsd(currentValue)}
                                </span>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                  </>
                )}
              </div>
            )}

            {bottomTab === 'FUNDS' && (
              <div className="flex flex-col gap-2 pt-1">
                <div className="bg-surface-container rounded-lg p-2.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-on-surface">Main USDT</span>
                  <span className="text-xs font-bold text-[#ffb732] font-mono-tabular">
                    ${formatUsd(effectiveMainBalance)} USDT
                  </span>
                </div>
                {activeHoldings.map((h) => (
                  <div key={h.asset} className="bg-surface-container rounded-lg p-2.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-on-surface">{h.asset}</span>
                    <span className="text-xs font-bold text-on-surface font-mono-tabular">
                      {Number(h.quantity).toFixed(4)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {bottomTab === 'ORDER_HISTORY' && (
              <div className="flex flex-col gap-2 pt-1">
                {historyOrders.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#b2b7c7]">No order history yet.</div>
                ) : (
                  historyOrders.slice(0, 10).map((ord) => {
                    const isOrdBuy = ord.side === 'BUY' || ord.side === 'LONG';
                    return (
                      <div key={ord.id} className="bg-surface-container rounded-lg p-2.5 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                              isOrdBuy ? 'bg-[#10b981]/20 text-[#10b981]' : 'bg-[#ff3b3b]/20 text-[#ff3b3b]'
                            }`}
                          >
                            {ord.side}
                          </span>
                          <div>
                            <div className="text-xs font-bold text-on-surface">{ord.symbol}</div>
                            <div className="text-[10px] text-[#b2b7c7]">{formatDateTime(ord.created_at)}</div>
                          </div>
                        </div>
                        <div className="text-right font-mono-tabular">
                          <div className="text-xs font-semibold text-on-surface">${formatUsd(Number(ord.amount_usd || 0))}</div>
                          <div className="text-[10px] text-[#b2b7c7]">{ord.status}</div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* MAIN TERMINAL SHELL: FULL-WIDTH PAIR TICKER + 3 / 6 / 3 (ORDER TICKET LEFT | CHART CENTER | BOOK RIGHT) */}
      {pair && (
        <div className="hidden lg:block lg:space-y-2.5">
          {/* TOP PAIR TICKER BAR (Desktop Binance/Bybit Style) */}
          <div className="hidden lg:flex border border-[#16181f] rounded-xl bg-[#000000] px-4 py-2.5 items-center justify-between gap-4 relative">
            <div className="w-full flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-5">
              {/* Pair Selector Dropdown */}
              <div ref={pairMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setPairMenuOpen((prev) => !prev)}
                  aria-expanded={pairMenuOpen}
                  className="flex items-center gap-2.5 text-left hover:bg-[#030304] px-2 py-1 -ml-2 rounded-lg transition-colors"
                >
                  <CryptoIcon symbol={pair.base_asset} size="md" />
                  <div>
                    <div className="flex items-center gap-1 text-base font-bold text-[#f4f5f7]">
                      <span>{pair.symbol}</span>
                      <ChevronDown
                        className={`w-4 h-4 text-[#a1a5b4] transition-transform ${pairMenuOpen ? 'rotate-180' : ''}`}
                      />
                    </div>
                    <div className="text-xs text-[#a1a5b4]">Spot</div>
                  </div>
                </button>

                {pairMenuOpen && (
                  <div className="absolute left-0 top-full mt-2 w-80 bg-[#030304] border border-[#16181f] rounded-xl shadow-2xl z-40 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#a1a5b4] px-0.5">
                      <span className="font-semibold text-[#f4f5f7]">Spot Markets</span>
                      <span className="font-mono-tabular">{filteredMarkets.length} / {markets.length} Coins</span>
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#a1a5b4] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={pairSearch}
                        onChange={(e) => setPairSearch(e.target.value)}
                        placeholder="Search top 30 coins (e.g. BTC, SOL, PEPE)..."
                        className="w-full h-8 pl-8 pr-2 text-xs bg-[#000000] border border-[#16181f] text-[#f4f5f7] placeholder-[#a1a5b4] rounded-lg focus:outline-none focus:border-[#ffb732]"
                      />
                    </div>
                    <div className="divide-y divide-[#030304] max-h-72 overflow-y-auto">
                      {filteredMarkets.map((m) => {
                        const mDec = getPriceDecimals(m.current_price);
                        return (
                          <button
                            key={m.symbol}
                            type="button"
                            onClick={() => {
                              setSelectedSymbol(m.symbol);
                              setPairMenuOpen(false);
                            }}
                            className={`w-full py-2 px-2 flex items-center justify-between text-xs hover:bg-[#030304] rounded ${
                              m.symbol === pair.symbol ? 'bg-[#ffb732]/12' : ''
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <CryptoIcon symbol={m.base_asset} size="sm" />
                              <span className="text-left truncate">
                                <span className="font-semibold text-[#f4f5f7]">{m.base_asset}</span>
                                <span className="text-[#a1a5b4]">/USDT</span>
                              </span>
                            </span>
                            <span
                              className={`font-mono-tabular ${
                                m.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                              }`}
                            >
                              ${formatUsd(m.current_price, mDec)}
                            </span>
                            <span
                              className={`font-mono-tabular font-medium w-14 text-right ${
                                m.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                              }`}
                            >
                              {m.change_24h_pct >= 0 ? '+' : ''}
                              {m.change_24h_pct.toFixed(2)}%
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="h-7 w-px bg-[#030304]" />

              {/* Live Price */}
              <div>
                <div
                  className={`text-lg font-bold font-mono-tabular ${
                    pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {formatUsd(pair.current_price, priceDecimals)}
                </div>
                <div className="text-xs font-mono-tabular text-[#a1a5b4]">
                  ≈${formatUsd(pair.current_price, priceDecimals)} USD
                </div>
              </div>
            </div>

            {/* 24H Range */}
            <div className="hidden xl:flex flex-col justify-center gap-1.5 flex-1 min-w-[160px] max-w-[300px] mx-1">
              <div className="relative h-1.5 rounded-full bg-[#030304]">
                <div className="absolute inset-0 rounded-full bg-gradient-to-r from-[#ff3b3b]/50 via-[#ffb732]/50 to-[#10b981]/50" />
                <span
                  className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#000000] bg-[#f4f5f7]"
                  style={{ left: `${range24hPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] leading-[12px] font-mono-tabular text-[#a1a5b4]">
                <span className="text-[#ff3b3b]">{formatUsd(low24h, priceDecimals)}</span>
                <span className="text-[#f4f5f7]">24H Range · {range24hPct.toFixed(0)}%</span>
                <span className="text-[#10b981]">{formatUsd(high24h, priceDecimals)}</span>
              </div>
            </div>

            {/* 24H Stats */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
              <div>
                <div className="text-xs text-[#a1a5b4]">24H Change</div>
                <div
                  className={`font-mono-tabular font-semibold ${
                    pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {pair.change_24h_pct >= 0 ? '+' : ''}
                  {pair.change_24h_pct.toFixed(2)}%
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">24H Open</div>
                <div className="font-mono-tabular font-medium text-[#f4f5f7]">
                  {formatUsd(
                    pair.change_24h_pct > -100
                      ? pair.current_price / (1 + pair.change_24h_pct / 100)
                      : pair.current_price,
                    priceDecimals
                  )}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">24H High</div>
                <div className="font-mono-tabular font-medium text-[#f4f5f7]">
                  {formatUsd(high24h, priceDecimals)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">24H Low</div>
                <div className="font-mono-tabular font-medium text-[#f4f5f7]">
                  {formatUsd(low24h, priceDecimals)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">24H Vol({pair.base_asset})</div>
                <div className="font-mono-tabular font-medium text-[#f4f5f7]">
                  {formatCompactNumber(pair.current_price > 0 ? turnover24h / pair.current_price : 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">24H Turnover(USDT)</div>
                <div className="font-mono-tabular font-medium text-[#f4f5f7]">
                  {formatUsd(turnover24h, 0)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">Best Bid</div>
                <div className="font-mono-tabular font-medium text-[#10b981]">
                  {formatUsd(pair.bid, priceDecimals)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">Best Ask</div>
                <div className="font-mono-tabular font-medium text-[#ff3b3b]">
                  {formatUsd(pair.ask, priceDecimals)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#a1a5b4]">Spread</div>
                <div className="font-mono-tabular font-medium text-[#ffb732]">
                  {(pair.spread_bps / 100).toFixed(2)}% ({pair.spread_bps} bps)
                </div>
              </div>
            </div>
            </div>
          </div>

          {/* BINANCE / BYBIT 3-COLUMN DESKTOP TERMINAL: Chart (Left) | Order Book (Middle) | Order Ticket (Right) */}
          <div className="w-full grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_225px_335px] xl:grid-cols-[minmax(0,1fr)_250px_370px] gap-2.5 items-stretch">
            {/* CHART PANEL */}
            <div ref={mobileChartRef} className="min-w-0 lg:order-1 border border-[#16181f] rounded-xl bg-[#000000] flex flex-col overflow-hidden">
                {/* Chart Top Sub-nav */}
                <div className="max-lg:hidden px-4 min-h-[42px] py-1.5 border-b border-[#16181f] flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs">
                  <div className="flex items-center gap-5">
                    {(['CHART', 'OVERVIEW', 'DEPTH'] as ChartViewTab[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setChartViewTab(t)}
                        className={`py-1.5 border-b-2 font-semibold transition-colors whitespace-nowrap ${
                          chartViewTab === t
                            ? 'border-[#ffb732] text-[#f4f5f7]'
                            : 'border-transparent text-[#a1a5b4] hover:text-[#f4f5f7]'
                        }`}
                      >
                        {t === 'CHART' ? 'Price Chart' : t === 'OVERVIEW' ? 'Market Info' : 'Order Depth'}
                      </button>
                    ))}
                  </div>

                  {/* Chart Render Mode */}
                  <div className="flex items-center gap-0.5 p-0.5 bg-[#000000] border border-[#16181f] rounded-lg max-lg:p-0 max-lg:bg-transparent max-lg:border-x-0 max-lg:border-t-0 max-lg:border-b max-lg:border-b-[#1f1f1f] max-lg:rounded-none">
                    {(
                      [
                        ['CANDLES', 'Candles'],
                        ['HOLLOW', 'Hollow'],
                        ['GRAPH', 'Area'],
                      ] as const
                    ).map(([modeKey, label]) => (
                      <button
                        key={modeKey}
                        type="button"
                        onClick={() => {
                          setChartStyle(modeKey);
                          if (chartViewTab !== 'CHART') setChartViewTab('CHART');
                        }}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap max-lg:px-2.5 max-lg:py-2 max-lg:rounded-none max-lg:border-b-2 ${
                          chartStyle === modeKey
                            ? 'bg-[#030304] text-[#ffb732] font-semibold max-lg:bg-transparent max-lg:border-b-[#F0B90B]'
                            : 'text-[#a1a5b4] hover:text-[#f4f5f7] max-lg:border-b-transparent'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Timeframe & Indicator Toggle Bar */}
                <div className="px-4 max-lg:px-0 py-1.5 max-lg:py-0 border-b border-[#16181f] max-lg:border-b max-lg:border-[#16181f] flex flex-wrap items-center justify-between gap-2 text-xs bg-[#000000] max-lg:bg-[#000000]">
                  <div className="flex items-center gap-1 max-lg:gap-0 max-lg:flex-1 max-lg:justify-start flex-wrap max-lg:flex-nowrap max-lg:overflow-x-auto max-lg:no-scrollbar">
                    {(['15m', '30m', '1h', '2h', '1d', '7d'] as const).map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => {
                          setTimeframe(tf);
                          setPanOffset(0);
                        }}
                        className={`px-2 py-0.5 rounded font-medium transition-colors max-lg:px-3 max-lg:py-2.5 max-lg:rounded-none max-lg:border-b-2 max-lg:text-[12.5px] max-lg:shrink-0 ${
                          timeframe === tf
                            ? 'bg-[#ffb732] text-[#000000] font-bold max-lg:bg-transparent max-lg:border-b-[#FCD535] max-lg:text-[#ffb732] max-lg:font-semibold'
                            : 'text-[#a1a5b4] hover:bg-[#030304] hover:text-[#f4f5f7] max-lg:border-b-transparent max-lg:text-[#a1a5b4]'
                        }`}
                      >
                        {timeframeLabel(tf)}
                      </button>
                    ))}
                  </div>

                  {/* Indicator Toggles (desktop) */}
                  <div className="max-lg:hidden flex items-center gap-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setShowMa((v) => !v)}
                      className={`px-2 py-0.5 rounded font-medium transition-colors ${
                        showMa ? 'bg-[#ffb732]/15 text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      MA
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowEma((v) => !v)}
                      className={`px-2 py-0.5 rounded font-medium transition-colors ${
                        showEma ? 'bg-violet-500/15 text-violet-400 font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      EMA
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBoll((v) => !v)}
                      className={`px-2 py-0.5 rounded font-medium transition-colors ${
                        showBoll ? 'bg-sky-500/15 text-sky-400 font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      BOLL
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRsi((v) => !v)}
                      className={`px-2 py-0.5 rounded font-medium transition-colors ${
                        showRsi ? 'bg-amber-500/15 text-amber-400 font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      RSI
                    </button>
                  </div>

                  {/* Chart style toggle (mobile) */}
                  <button
                    type="button"
                    onClick={() => setChartStyle(chartStyle === 'GRAPH' ? 'CANDLES' : 'GRAPH')}
                    aria-label="Toggle chart style"
                    className="hidden max-lg:inline-flex items-center justify-center min-w-[32px] min-h-[36px] text-[#a1a5b4] active:text-[#ffb732]"
                  >
                    <CandlestickChart className="w-4 h-4" />
                  </button>
                </div>

                {/* Live OHLCV & Active Indicator Readout Strip */}
                <div className="max-lg:hidden px-4 py-1.5 border-b border-[#16181f] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs bg-[#000000]">

                  {activeCandle && (
                    <div className="flex flex-wrap items-center gap-2.5 font-mono-tabular text-[#a1a5b4]">
                      <span className="font-semibold text-[#f4f5f7]">{formatCandleTime(activeCandle.time)}</span>
                      <span>
                        O <strong className="text-[#f4f5f7]">{formatUsd(activeCandle.open, priceDecimals)}</strong>
                      </span>
                      <span>
                        H <strong className="text-[#10b981]">{formatUsd(activeCandle.high, priceDecimals)}</strong>
                      </span>
                      <span>
                        L <strong className="text-[#ff3b3b]">{formatUsd(activeCandle.low, priceDecimals)}</strong>
                      </span>
                      <span>
                        C <strong className="text-[#f4f5f7]">{formatUsd(activeCandle.close, priceDecimals)}</strong>
                      </span>
                      {(() => {
                        const cPct =
                          activeCandle.open > 0
                            ? ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100
                            : 0;
                        return (
                          <span className={`font-semibold ${cPct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}`}>
                            {cPct >= 0 ? '+' : ''}
                            {cPct.toFixed(2)}%
                          </span>
                        );
                      })()}
                      {showMa && chartStyle !== 'GRAPH' && (
                        <>
                          <span className="text-[#ffb732]">
                            MA7 <strong>{formatUsd(activeMa7 || activeCandle.close, priceDecimals)}</strong>
                          </span>
                          <span className="text-[#ffb732]">
                            MA25 <strong>{formatUsd(activeMa25 || activeCandle.close, priceDecimals)}</strong>
                          </span>
                        </>
                      )}
                      {showEma && (
                        <>
                          <span className="text-violet-400">
                            EMA12 <strong>{formatUsd(activeEma12 || activeCandle.close, priceDecimals)}</strong>
                          </span>
                          <span className="text-cyan-400">
                            EMA26 <strong>{formatUsd(activeEma26 || activeCandle.close, priceDecimals)}</strong>
                          </span>
                        </>
                      )}
                      {showRsi && (
                        <span className="text-amber-400">
                          RSI14 <strong>{(activeRsi ?? 50).toFixed(1)}</strong>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Chart Body with Left Drawing Tool Rail */}
                {chartViewTab === 'CHART' && (
                  <div className="flex-1 flex min-h-[395px] max-lg:min-h-0">
                    {/* Left Drawing Toolbar */}
                    <div className="hidden sm:flex w-10 border-r border-[#16181f] bg-[#000000] py-2.5 flex-col items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        title="Crosshair"
                        onClick={() => {
                          setActiveTool('CROSSHAIR');
                          setDraftPoint(null);
                        }}
                        className={`p-1.5 rounded-md transition-colors ${
                          activeTool === 'CROSSHAIR' ? 'bg-[#ffb732]/15 text-[#ffb732]' : 'text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304]'
                        }`}
                      >
                        <Crosshair className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Trendline (click 2 points)"
                        onClick={() => {
                          setActiveTool('TREND');
                          setDraftPoint(null);
                        }}
                        className={`p-1.5 rounded-md transition-colors ${
                          activeTool === 'TREND' ? 'bg-[#ffb732]/15 text-[#ffb732]' : 'text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304]'
                        }`}
                      >
                        <TrendingUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Horizontal Support / Resistance Line"
                        onClick={() => {
                          setActiveTool('HLINE');
                          setDraftPoint(null);
                        }}
                        className={`p-1.5 rounded-md transition-colors ${
                          activeTool === 'HLINE' ? 'bg-[#ffb732]/15 text-[#ffb732]' : 'text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304]'
                        }`}
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Price Range Measure (click 2 points)"
                        onClick={() => {
                          setActiveTool('MEASURE');
                          setDraftPoint(null);
                        }}
                        className={`p-1.5 rounded-md transition-colors ${
                          activeTool === 'MEASURE' ? 'bg-[#ffb732]/15 text-[#ffb732]' : 'text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304]'
                        }`}
                      >
                        <Ruler className="w-4 h-4" />
                      </button>
                      <div className="w-5 h-px bg-[#030304] my-1" />
                      <button
                        type="button"
                        title="Zoom In"
                        onClick={() => setZoomBars((z) => Math.max(14, z - 6))}
                        className="p-1.5 rounded-md text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304]"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Zoom Out"
                        onClick={() => setZoomBars((z) => Math.min(100, z + 6))}
                        className="p-1.5 rounded-md text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304]"
                      >
                        <ZoomOut className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Reset View & Clear Drawings"
                        onClick={() => {
                          setZoomBars(48);
                          setPanOffset(0);
                          setTrendLines([]);
                          setHLines([]);
                          setDraftPoint(null);
                          setMeasureRange(null);
                        }}
                        className="p-1.5 rounded-md text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304]"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Interactive Candlestick + Indicator SVG Canvas */}
                    <div className="flex-1 px-2.5 pt-2 pb-2 max-lg:px-0 max-lg:pt-0 max-lg:pb-0 flex flex-col gap-1.5 relative min-w-0 bg-[#000000] max-lg:bg-transparent">
                      <div ref={chartCanvasWrapRef} className="flex-1 min-h-[270px] sm:min-h-[430px] lg:min-h-[470px] max-lg:flex-none max-lg:min-h-[220px] max-lg:h-[220px] relative">
                        <svg
                          ref={chartSvgRef}
                          viewBox={`0 0 ${svgW} ${svgH}`}
                          className="w-full h-full block overflow-visible select-none cursor-crosshair"
                          onMouseMove={handleChartMouseMove}
                          onClick={handleChartClick}
                          onWheel={handleChartWheel}
                          onMouseLeave={() => {
                            setHoverIdx(null);
                            setHoverYPrice(null);
                          }}
                        >
                        <defs>
                          <linearGradient id="nepefy-area-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#F0B90B" stopOpacity="0.24" />
                            <stop offset="100%" stopColor="#F0B90B" stopOpacity="0.01" />
                          </linearGradient>
                          <linearGradient id="nepefy-boll-grad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.10" />
                            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.02" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal Grid + Right Price Axis */}
                        {[0.12, 0.32, 0.52, 0.72, 0.92].map((ratio) => {
                          const y = ratio * pricePlotH;
                          const val = yMax - ratio * (yMax - yMin);
                          return (
                            <g key={ratio}>
                              <line x1="0" y1={y} x2={plotW} y2={y} stroke="#171717" strokeDasharray="3 3" />
                              <text
                                x={svgW - 6}
                                y={y + 4.5}
                                textAnchor="end"
                                fontSize={isCompactChart ? '10.5' : '13'}
                                fontWeight="600"
                                fill="#9B8F79"
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                              >
                                {formatUsd(val, priceDecimals)}
                              </text>
                            </g>
                          );
                        })}

                        <text
                          x="6"
                          y={volTop + 13}
                          fontSize="11"
                          fontWeight="500"
                          fill="#9B8F79"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                        >
                          Vol: {formatCompactNumber(activeCandle?.vol ?? 0)}
                        </text>
                        <text
                          x={svgW - 6}
                          y={volTop + 13}
                          textAnchor="end"
                          fontSize="11"
                          fontWeight="500"
                          fill="#9B8F79"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                        >
                          {formatCompactNumber(maxVol)}
                        </text>
                        <text
                          x={svgW - 6}
                          y={volTop + volH}
                          textAnchor="end"
                          fontSize="11"
                          fontWeight="500"
                          fill="#9B8F79"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                        >
                          0
                        </text>

                        {/* Vertical Grid & X-axis Timestamps */}
                        {xAxisIndices.map((sampleIdx, tickIdx) => {
                          const gx = idxToX(sampleIdx);
                          const sampleTime = candles[sampleIdx]?.time;
                          const textAnchor =
                            candles.length <= 5
                              ? tickIdx === 0
                                ? 'start'
                                : tickIdx === xAxisIndices.length - 1
                                  ? 'end'
                                  : 'middle'
                              : 'middle';
                          return (
                            <g key={`v-${sampleIdx}`}>
                              <line x1={gx} y1="0" x2={gx} y2={showRsi ? rsiTop + rsiH : volTop + volH} stroke="#1a1a1a" />
                              {sampleTime && (
                                <text
                                  x={gx}
                                  y={xAxisY}
                                  textAnchor={textAnchor}
                                  fontSize="11.5"
                                  fontWeight="500"
                                  fill="#9B8F79"
                                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  {formatCandleTime(sampleTime)}
                                </text>
                              )}
                            </g>
                          );
                        })}

                        {/* Plot & Volume Divider */}
                        <line x1="0" y1={volTop - 4} x2={plotW} y2={volTop - 4} stroke="#262626" strokeOpacity="0.85" />
                        <line x1={plotW} y1="0" x2={plotW} y2={showRsi ? rsiTop + rsiH : volTop + volH} stroke="#262626" />

                        {/* Bollinger Bands Shaded Channel */}
                        {showBoll && candles.length > 2 && (
                          <g pointerEvents="none">
                            <polygon
                              fill="url(#nepefy-boll-grad)"
                              points={[
                                ...indicators.bollUpper.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`),
                                ...indicators.bollLower
                                  .slice()
                                  .reverse()
                                  .map((v, ri) => `${idxToX(candles.length - 1 - ri).toFixed(1)},${priceToY(v).toFixed(1)}`),
                              ].join(' ')}
                            />
                            <polyline
                              fill="none"
                              stroke="#38BDF8"
                              strokeWidth="1"
                              strokeOpacity="0.6"
                              points={indicators.bollUpper.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(' ')}
                            />
                            <polyline
                              fill="none"
                              stroke="#38BDF8"
                              strokeWidth="1"
                              strokeDasharray="3 3"
                              strokeOpacity="0.45"
                              points={indicators.bollMid.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(' ')}
                            />
                            <polyline
                              fill="none"
                              stroke="#38BDF8"
                              strokeWidth="1"
                              strokeOpacity="0.6"
                              points={indicators.bollLower.map((v, i) => `${idxToX(i).toFixed(1)},${priceToY(v).toFixed(1)}`).join(' ')}
                            />
                          </g>
                        )}

                        {/* Area Graph Mode */}
                        {chartStyle === 'GRAPH' && candles.length > 0 && (
                          <g>
                            <polygon
                              fill="url(#nepefy-area-grad)"
                              points={[
                                `${idxToX(0).toFixed(1)},${pricePlotH}`,
                                ...candles.map((c, idx) => `${idxToX(idx).toFixed(1)},${priceToY(c.close).toFixed(1)}`),
                                `${idxToX(candles.length - 1).toFixed(1)},${pricePlotH}`,
                              ].join(' ')}
                            />
                            <polyline
                              fill="none"
                              stroke="#F0B90B"
                              strokeWidth="2.2"
                              strokeLinejoin="round"
                              strokeLinecap="round"
                              points={candles
                                .map((c, idx) => `${idxToX(idx).toFixed(1)},${priceToY(c.close).toFixed(1)}`)
                                .join(' ')}
                            />
                            {clampedPan === 0 && (
                              <>
                                <circle
                                  cx={idxToX(candles.length - 1)}
                                  cy={priceToY(candles[candles.length - 1].close)}
                                  r="6"
                                  fill="#F0B90B"
                                  fillOpacity="0.24"
                                />
                                <circle
                                  cx={idxToX(candles.length - 1)}
                                  cy={priceToY(candles[candles.length - 1].close)}
                                  r="3.2"
                                  fill="#F0B90B"
                                  stroke="#000000"
                                  strokeWidth="1.5"
                                />
                              </>
                            )}
                          </g>
                        )}

                        {/* Candlesticks (Filled & Hollow Modes) */}
                        {chartStyle !== 'GRAPH' &&
                          candles.map((c, idx) => {
                            const slotW = plotW / Math.max(1, candles.length);
                            const cx = idxToX(idx);
                            const candleW = Math.max(3.5, Math.min(13, slotW * 0.64));
                            const isUp = c.close >= c.open;
                            const color = isUp ? '#3FE397' : '#ff3b3b';
                            const yHigh = priceToY(c.high);
                            const yLow = priceToY(c.low);
                            const yOpen = priceToY(c.open);
                            const yClose = priceToY(c.close);
                            const bodyTop = Math.min(yOpen, yClose);
                            const bodyH = Math.max(2, Math.abs(yClose - yOpen));

                            const hollowFill = chartStyle === 'HOLLOW' && isUp ? '#0a0a0a' : color;

                            return (
                              <g key={`${c.time}-${idx}`}>
                                <line x1={cx} y1={yHigh} x2={cx} y2={yLow} stroke={color} strokeWidth="1.25" />
                                <rect
                                  x={cx - candleW / 2}
                                  y={bodyTop}
                                  width={candleW}
                                  height={bodyH}
                                  fill={hollowFill}
                                  stroke={color}
                                  strokeWidth={chartStyle === 'HOLLOW' && isUp ? '1.25' : '0'}
                                  rx="1"
                                />
                              </g>
                            );
                          })}

                        {/* Volume Bars (All Chart Modes) */}
                        {candles.map((c, idx) => {
                          const slotW = plotW / Math.max(1, candles.length);
                          const cx = idxToX(idx);
                          const barW = Math.max(3, Math.min(12, slotW * 0.62));
                          const isUp = c.close >= c.open;
                          const vBarH = Math.max(2, (c.vol / maxVol) * volH);
                          return (
                            <rect
                              key={`vol-${c.time}-${idx}`}
                              x={cx - barW / 2}
                              y={volTop + (volH - vBarH)}
                              width={barW}
                              height={vBarH}
                              fill={isUp ? '#3FE397' : '#ff3b3b'}
                              fillOpacity="0.32"
                              rx="1"
                            />
                          );
                        })}

                        {/* RSI(14) Sub-Panel */}
                        {showRsi && (
                          <g>
                            <line x1="0" y1={rsiTop - 5} x2={plotW} y2={rsiTop - 5} stroke="#262626" strokeOpacity="0.85" />
                            <line x1="0" y1={rsiToY(70)} x2={plotW} y2={rsiToY(70)} stroke="#171717" strokeDasharray="3 3" />
                            <line x1="0" y1={rsiToY(30)} x2={plotW} y2={rsiToY(30)} stroke="#171717" strokeDasharray="3 3" />
                            <polyline
                              fill="none"
                              stroke="#F0B90B"
                              strokeWidth="1.4"
                              strokeLinejoin="round"
                              points={indicators.rsi
                                .map((val, idx) => `${idxToX(idx).toFixed(1)},${rsiToY(val).toFixed(1)}`)
                                .join(' ')}
                            />
                            <text x={svgW - 6} y={rsiToY(70) + 4} textAnchor="end" fontSize="11" fontWeight="500" fill="#9B8F79" fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace">
                              70
                            </text>
                            <text x={svgW - 6} y={rsiToY(30) + 4} textAnchor="end" fontSize="11" fontWeight="500" fill="#9B8F79" fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace">
                              30
                            </text>
                          </g>
                        )}

                        {/* MA(7) & MA(25) Smooth Lines */}
                        {showMa && chartStyle !== 'GRAPH' && candles.length > 2 && (
                          <g pointerEvents="none">
                            <polyline
                              fill="none"
                              stroke="#F0B90B"
                              strokeWidth="1.4"
                              strokeLinejoin="round"
                              strokeLinecap="round"
                              points={indicators.ma7
                                .map((val, idx) => `${idxToX(idx).toFixed(1)},${priceToY(val).toFixed(1)}`)
                                .join(' ')}
                            />
                            <polyline
                              fill="none"
                              stroke="#38BDF8"
                              strokeWidth="1.35"
                              strokeLinejoin="round"
                              strokeLinecap="round"
                              points={indicators.ma25
                                .map((val, idx) => `${idxToX(idx).toFixed(1)},${priceToY(val).toFixed(1)}`)
                                .join(' ')}
                            />
                          </g>
                        )}

                        {/* EMA(12) & EMA(26) Smooth Lines */}
                        {showEma && candles.length > 2 && (
                          <g pointerEvents="none">
                            <polyline
                              fill="none"
                              stroke="#A78BFA"
                              strokeWidth="1.35"
                              strokeLinejoin="round"
                              points={indicators.ema12
                                .map((val, idx) => `${idxToX(idx).toFixed(1)},${priceToY(val).toFixed(1)}`)
                                .join(' ')}
                            />
                            <polyline
                              fill="none"
                              stroke="#22D3EE"
                              strokeWidth="1.35"
                              strokeLinejoin="round"
                              points={indicators.ema26
                                .map((val, idx) => `${idxToX(idx).toFixed(1)},${priceToY(val).toFixed(1)}`)
                                .join(' ')}
                            />
                          </g>
                        )}

                        {/* Visible Peak High & Trough Low Labels */}
                        {peakHighIdx >= 0 && candles[peakHighIdx] && (
                          <g pointerEvents="none">
                            <text
                              x={Math.max(46, Math.min(plotW - 46, idxToX(peakHighIdx)))}
                              y={Math.max(14, priceToY(candles[peakHighIdx].high) - 6)}
                              textAnchor="middle"
                              fontSize="12.5"
                              fontWeight="700"
                              fill="#3FE397"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                            >
                              {formatUsd(candles[peakHighIdx].high, priceDecimals)}
                            </text>
                          </g>
                        )}
                        {troughLowIdx >= 0 && candles[troughLowIdx] && (
                          <g pointerEvents="none">
                            <text
                              x={Math.max(46, Math.min(plotW - 46, idxToX(troughLowIdx)))}
                              y={Math.min(pricePlotH - 3, priceToY(candles[troughLowIdx].low) + 15)}
                              textAnchor="middle"
                              fontSize="12.5"
                              fontWeight="700"
                              fill="#ff3b3b"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                            >
                              {formatUsd(candles[troughLowIdx].low, priceDecimals)}
                            </text>
                          </g>
                        )}

                        {/* Open Orders / Position Entry Price Lines */}
                        {pairOpenOrders.slice(0, 4).map((ord) => {
                          const targetP = ord.limit_price || ord.entry_price;
                          if (!targetP || targetP < yMin || targetP > yMax) return null;
                          const oy = priceToY(targetP);
                          const isBuyOrd = ord.side === 'BUY' || ord.side === 'LONG';
                          const col = isBuyOrd ? '#3FE397' : '#ff3b3b';
                          return (
                            <g key={`ord-line-${ord.id}`} pointerEvents="none">
                              <line x1="0" y1={oy} x2={plotW} y2={oy} stroke={col} strokeWidth="1" strokeDasharray="4 2" />
                              <rect x="6" y={oy - 10} width="96" height="20" rx="4" fill={col} />
                              <text
                                x="54"
                                y={oy + 3.5}
                                textAnchor="middle"
                                fontSize="10.5"
                                fontWeight="700"
                                fill="#000000"
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                              >
                                {ord.order_mode === 'LIMIT' ? `Limit ${ord.side}` : `Entry ${ord.side}`}
                              </text>
                            </g>
                          );
                        })}

                        {/* User Drawn Horizontal Support/Resistance Lines */}
                        {hLines.map((hp, i) => {
                          if (hp < yMin || hp > yMax) return null;
                          const hy = priceToY(hp);
                          return (
                            <g key={`hl-${i}`} pointerEvents="none">
                              <line x1="0" y1={hy} x2={plotW} y2={hy} stroke="#F0B90B" strokeWidth="1.25" strokeDasharray="5 3" />
                              <rect x={plotW - 76} y={hy - 10} width="72" height="20" rx="4" fill="#171717" stroke="#F0B90B" />
                              <text
                                x={plotW - 40}
                                y={hy + 3.5}
                                textAnchor="middle"
                                fontSize="10.5"
                                fontWeight="700"
                                fill="#F0B90B"
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                              >
                                {formatUsd(hp, priceDecimals)}
                              </text>
                            </g>
                          );
                        })}

                        {/* User Drawn Trendlines */}
                        {trendLines.map((tl, i) => (
                          <line
                            key={`tl-${i}`}
                            x1={idxToX(tl.x1Idx)}
                            y1={priceToY(tl.p1)}
                            x2={idxToX(tl.x2Idx)}
                            y2={priceToY(tl.p2)}
                            stroke="#F0B90B"
                            strokeWidth="1.75"
                          />
                        ))}
                        {activeTool === 'TREND' && draftPoint && hoverIdx !== null && (
                          <line
                            x1={idxToX(draftPoint.idx)}
                            y1={priceToY(draftPoint.price)}
                            x2={idxToX(hoverIdx)}
                            y2={priceToY(hoverYPrice ?? candles[hoverIdx]?.close ?? draftPoint.price)}
                            stroke="#F0B90B"
                            strokeDasharray="4 3"
                            strokeWidth="1.5"
                          />
                        )}

                        {/* Measurement Overlay Box */}
                        {(() => {
                          const activeMeasure =
                            activeTool === 'MEASURE' && draftPoint && hoverIdx !== null
                              ? { a: draftPoint, b: { idx: hoverIdx, price: hoverYPrice ?? candles[hoverIdx]?.close ?? draftPoint.price } }
                              : measureRange;
                          if (!activeMeasure) return null;
                          const x1 = idxToX(activeMeasure.a.idx);
                          const x2 = idxToX(activeMeasure.b.idx);
                          const y1 = priceToY(activeMeasure.a.price);
                          const y2 = priceToY(activeMeasure.b.price);
                          const diff = activeMeasure.b.price - activeMeasure.a.price;
                          const pct = activeMeasure.a.price > 0 ? (diff / activeMeasure.a.price) * 100 : 0;
                          const barsDelta = Math.abs(activeMeasure.b.idx - activeMeasure.a.idx);
                          const isPos = diff >= 0;
                          const rx = Math.min(x1, x2);
                          const ry = Math.min(y1, y2);
                          const rw = Math.max(4, Math.abs(x2 - x1));
                          const rh = Math.max(4, Math.abs(y2 - y1));
                          return (
                            <g pointerEvents="none">
                              <rect
                                x={rx}
                                y={ry}
                                width={rw}
                                height={rh}
                                fill={isPos ? '#3FE397' : '#ff3b3b'}
                                fillOpacity="0.14"
                                stroke={isPos ? '#3FE397' : '#ff3b3b'}
                                strokeDasharray="3 2"
                              />
                              <rect
                                x={Math.max(4, Math.min(plotW - 160, rx + rw / 2 - 78))}
                                y={Math.max(4, ry - 25)}
                                width="156"
                                height="22"
                                rx="4"
                                fill={isPos ? '#00C77E' : '#ff3b3b'}
                              />
                              <text
                                x={Math.max(82, Math.min(plotW - 82, rx + rw / 2))}
                                y={Math.max(4, ry - 25) + 14.5}
                                textAnchor="middle"
                                fontSize="11"
                                fontWeight="700"
                                fill="#ffffff"
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                              >
                                {isPos ? '+' : ''}
                                {pct.toFixed(2)}% · {barsDelta} bars
                              </text>
                            </g>
                          );
                        })()}

                        {/* Live Price Horizontal Line & Right Axis Badge */}
                        {(() => {
                          const liveColor =
                            chartStyle === 'GRAPH'
                              ? '#F0B90B'
                              : pair.change_24h_pct >= 0
                              ? '#3FE397'
                              : '#ff3b3b';
                          const liveTextColor = chartStyle === 'GRAPH' || pair.change_24h_pct >= 0 ? '#000000' : '#ffffff';
                          const liveY = Math.max(15, Math.min(pricePlotH - 15, priceToY(pair.current_price)));
                          return (
                            <g pointerEvents="none">
                              <line
                                x1="0"
                                y1={liveY}
                                x2={plotW}
                                y2={liveY}
                                stroke={liveColor}
                                strokeDasharray="2 2"
                                strokeWidth="1"
                              />
                              <rect x={svgW - (axisReserve - 4)} y={liveY - 14} width={axisReserve - 4} height="28" rx="4" fill={liveColor} />
                              <text
                                x={svgW - (axisReserve - 4) / 2}
                                y={liveY + 5}
                                textAnchor="middle"
                                fontSize={isCompactChart ? '11.5' : '14'}
                                fontWeight="700"
                                fill={liveTextColor}
                                fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                              >
                                {formatUsd(pair.current_price, priceDecimals)}
                              </text>
                            </g>
                          );
                        })()}

                        {/* Interactive Mouse Hover Crosshair + Axis Tags */}
                        {hoverIdx !== null && candles[hoverIdx] && (
                          <g pointerEvents="none">
                            <line
                              x1={idxToX(hoverIdx)}
                              y1="0"
                              x2={idxToX(hoverIdx)}
                              y2={showRsi ? rsiTop + rsiH : volTop + volH}
                              stroke="#4A4D55"
                              strokeDasharray="3 3"
                              strokeWidth="1"
                            />
                            {hoverYPrice !== null && (
                              <>
                                <line
                                  x1="0"
                                  y1={priceToY(hoverYPrice)}
                                  x2={plotW}
                                  y2={priceToY(hoverYPrice)}
                                  stroke="#4A4D55"
                                  strokeDasharray="3 3"
                                  strokeWidth="1"
                                />
                                <rect
                                  x={svgW - (axisReserve - 4)}
                                  y={Math.max(0, Math.min(pricePlotH - 26, priceToY(hoverYPrice) - 13))}
                                  width={axisReserve - 4}
                                  height="26"
                                  rx="4"
                                  fill="#262626"
                                  stroke="#4A4D55"
                                />
                                <text
                                  x={svgW - (axisReserve - 4) / 2}
                                  y={Math.max(0, Math.min(pricePlotH - 26, priceToY(hoverYPrice) - 13)) + 17.5}
                                  textAnchor="middle"
                                  fontSize={isCompactChart ? '11' : '13.5'}
                                  fontWeight="700"
                                  fill="#E2E2EA"
                                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  {formatUsd(hoverYPrice, priceDecimals)}
                                </text>
                              </>
                            )}
                            <rect
                              x={Math.max(2, Math.min(plotW - 64, idxToX(hoverIdx) - 31))}
                              y={(showRsi ? rsiTop + rsiH : volTop + volH) + 3}
                              width="62"
                              height="20"
                              rx="4"
                              fill="#262626"
                              stroke="#4A4D55"
                            />
                            <text
                              x={Math.max(33, Math.min(plotW - 33, idxToX(hoverIdx)))}
                              y={(showRsi ? rsiTop + rsiH : volTop + volH) + 16.5}
                              textAnchor="middle"
                              fontSize="11"
                              fontWeight="700"
                              fill="#E2E2EA"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                            >
                              {formatCandleTime(candles[hoverIdx].time)}
                            </text>
                          </g>
                        )}
                        </svg>
                      </div>

                      {/* Bottom Chart Controls Bar */}
                      <div className="max-lg:hidden pt-2 border-t border-[#16181f] flex flex-wrap items-center justify-between gap-2 text-xs text-[#a1a5b4]">
                        <div className="flex items-center gap-2.5">
                          {(
                            [
                              ['1D', 24],
                              ['5D', 36],
                              ['1M', 48],
                              ['3M', 72],
                              ['ALL', 100],
                            ] as const
                          ).map(([label, bars]) => (
                            <button
                              key={label}
                              type="button"
                              onClick={() => {
                                setZoomBars(bars);
                                setPanOffset(0);
                              }}
                              className={`font-medium transition-colors ${
                                zoomBars === bars ? 'text-[#ffb732] font-semibold' : 'hover:text-[#f4f5f7]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}

                          <div className="flex items-center gap-0.5 pl-2 border-l border-[#16181f]">
                            <button
                              type="button"
                              title="Pan Back"
                              disabled={clampedPan >= maxPanOffset}
                              onClick={() => setPanOffset((p) => Math.min(maxPanOffset, p + 8))}
                              className="p-0.5 rounded hover:bg-[#030304] hover:text-[#f4f5f7] disabled:opacity-30"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Pan Forward"
                              disabled={clampedPan <= 0}
                              onClick={() => setPanOffset((p) => Math.max(0, p - 8))}
                              className="p-0.5 rounded hover:bg-[#030304] hover:text-[#f4f5f7] disabled:opacity-30"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                            {clampedPan > 0 && (
                              <button
                                type="button"
                                onClick={() => setPanOffset(0)}
                                className="px-1.5 py-0.5 text-xs font-semibold text-[#ffb732] hover:bg-[#ffb732]/10 rounded"
                              >
                                Live
                              </button>
                            )}
                          </div>

                          {activeTool !== 'CROSSHAIR' && (
                            <span className="text-[#ffb732] font-medium pl-2 border-l border-[#16181f]">
                              {activeTool === 'HLINE'
                                ? 'Click chart to place S/R level'
                                : activeTool === 'TREND'
                                ? draftPoint
                                  ? 'Click 2nd point for Trendline'
                                  : 'Click 1st point for Trendline'
                                : draftPoint
                                ? 'Click 2nd point to Measure'
                                : 'Click 1st point to Measure'}
                            </span>
                          )}
                        </div>
                        <div className="font-mono-tabular text-[#a1a5b4]">
                          <UtcLiveClock />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {chartViewTab === 'OVERVIEW' && (
                  <div className="p-6 space-y-4 text-xs">
                    <h3 className="text-sm font-semibold text-[#f4f5f7]">
                      {pair.name} ({pair.base_asset}) Market Summary
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-[#16181f] pt-4">
                      <div>
                        <div className="text-[#a1a5b4]">Spot Pair</div>
                        <div className="mt-1 font-semibold text-[#f4f5f7]">{pair.symbol}</div>
                      </div>
                      <div>
                        <div className="text-[#a1a5b4]">Live Mark Price</div>
                        <div
                          className={`mt-1 font-mono-tabular font-semibold ${
                            pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                          }`}
                        >
                          ${formatUsd(pair.current_price, priceDecimals)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#a1a5b4]">Spread (bps)</div>
                        <div className="mt-1 font-mono-tabular text-[#ffb732]">{pair.spread_bps} bps</div>
                      </div>
                      <div>
                        <div className="text-[#a1a5b4]">Best Bid</div>
                        <div className="mt-1 font-mono-tabular text-[#10b981]">${formatUsd(pair.bid, priceDecimals)}</div>
                      </div>
                      <div>
                        <div className="text-[#a1a5b4]">Best Ask</div>
                        <div className="mt-1 font-mono-tabular text-[#ff3b3b]">${formatUsd(pair.ask, priceDecimals)}</div>
                      </div>
                      <div>
                        <div className="text-[#a1a5b4]">Settlement Currency</div>
                        <div className="mt-1 font-semibold text-[#f4f5f7]">USDT (Live Feed)</div>
                      </div>
                    </div>
                  </div>
                )}

                {chartViewTab === 'DEPTH' && (
                  <div className="p-5 space-y-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#f4f5f7]">Interactive Order Depth</span>
                      <span className="font-mono-tabular text-[#a1a5b4]">
                        Bids <strong className="text-[#10b981]">{orderBook.bidRatio}%</strong> · Asks{' '}
                        <strong className="text-[#ff3b3b]">{orderBook.askRatio}%</strong>
                      </span>
                    </div>

                    {/* Cumulative Bid/Ask Depth Area Graph with Hover Inspection */}
                    {(() => {
                      const depthBids = [...orderBook.bids].sort((a, b) => a.price - b.price);
                      const depthAsks = [...orderBook.asks].sort((a, b) => a.price - b.price);
                      const maxDepth = Math.max(
                        1,
                        ...depthBids.map((b) => b.total),
                        ...depthAsks.map((a) => a.total)
                      );
                      const dw = 640;
                      const dh = 180;
                      const halfW = dw / 2 - 6;

                      const bidPointsData = depthBids.map((b, i) => ({
                        x: depthBids.length <= 1 ? halfW : (i / (depthBids.length - 1)) * halfW,
                        y: dh - 18 - (b.total / maxDepth) * (dh - 34),
                        price: b.price,
                        total: b.total,
                        side: 'BID' as const,
                      }));

                      const askPointsData = depthAsks.map((a, i) => ({
                        x: dw / 2 + 6 + (depthAsks.length <= 1 ? 0 : (i / (depthAsks.length - 1)) * halfW),
                        y: dh - 18 - (a.total / maxDepth) * (dh - 34),
                        price: a.price,
                        total: a.total,
                        side: 'ASK' as const,
                      }));

                      const allDepthPts = [...bidPointsData, ...askPointsData];
                      const hoveredDepth =
                        depthHoverX !== null && allDepthPts.length > 0
                          ? allDepthPts.reduce((best, p) =>
                              Math.abs(p.x - depthHoverX) < Math.abs(best.x - depthHoverX) ? p : best
                            )
                          : null;

                      const bidPts = bidPointsData.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`);
                      const askPts = askPointsData.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`);

                      return (
                        <div className="border border-[#16181f] rounded-xl bg-[#000000] p-2.5">
                          <svg
                            ref={depthSvgRef}
                            viewBox={`0 0 ${dw} ${dh}`}
                            className="w-full h-44 cursor-crosshair select-none"
                            onMouseMove={(e) => {
                              if (!depthSvgRef.current) return;
                              const rect = depthSvgRef.current.getBoundingClientRect();
                              if (rect.width <= 0) return;
                              setDepthHoverX(((e.clientX - rect.left) / rect.width) * dw);
                            }}
                            onMouseLeave={() => setDepthHoverX(null)}
                          >
                            <line x1={dw / 2} y1="6" x2={dw / 2} y2={dh - 18} stroke="#262626" strokeDasharray="3 3" />
                            {bidPts.length > 0 && (
                              <>
                                <polygon
                                  fill="#3FE397"
                                  fillOpacity="0.16"
                                  points={`0,${dh - 18} ${bidPts.join(' ')} ${halfW},${dh - 18}`}
                                />
                                <polyline fill="none" stroke="#3FE397" strokeWidth="2" points={bidPts.join(' ')} />
                              </>
                            )}
                            {askPts.length > 0 && (
                              <>
                                <polygon
                                  fill="#ff3b3b"
                                  fillOpacity="0.16"
                                  points={`${dw / 2 + 6},${dh - 18} ${askPts.join(' ')} ${dw},${dh - 18}`}
                                />
                                <polyline fill="none" stroke="#ff3b3b" strokeWidth="2" points={askPts.join(' ')} />
                              </>
                            )}
                            {hoveredDepth && (
                              <g pointerEvents="none">
                                <line
                                  x1={hoveredDepth.x}
                                  y1="6"
                                  x2={hoveredDepth.x}
                                  y2={dh - 18}
                                  stroke="#4A4D55"
                                  strokeDasharray="3 3"
                                />
                                <circle
                                  cx={hoveredDepth.x}
                                  cy={hoveredDepth.y}
                                  r="4"
                                  fill={hoveredDepth.side === 'BID' ? '#3FE397' : '#ff3b3b'}
                                  stroke="#000000"
                                  strokeWidth="1.5"
                                />
                                <rect
                                  x={Math.max(4, Math.min(dw - 154, hoveredDepth.x - 75))}
                                  y="6"
                                  width="150"
                                  height="20"
                                  rx="4"
                                  fill="#262626"
                                  stroke="#4A4D55"
                                />
                                <text
                                  x={Math.max(79, Math.min(dw - 79, hoveredDepth.x))}
                                  y="19"
                                  textAnchor="middle"
                                  fontSize="9"
                                  fontWeight="600"
                                  fill="#E2E2EA"
                                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                                >
                                  ${formatUsd(hoveredDepth.price, priceDecimals)} · {hoveredDepth.total.toFixed(qtyDecimals)}
                                </text>
                              </g>
                            )}
                            <text
                              x={dw / 2}
                              y={dh - 4}
                              textAnchor="middle"
                              fontSize="9.5"
                              fill="#9B8F79"
                              fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                            >
                              Mid ${formatUsd(pair.current_price, priceDecimals)}
                            </text>
                          </svg>
                        </div>
                      );
                    })()}

                    <div className="grid grid-cols-2 gap-4 text-xs font-mono-tabular">
                      <div className="space-y-1">
                        <div className="text-[#10b981] font-semibold mb-2">Buy Liquidity (Bids)</div>
                        {orderBook.bids.slice(0, 6).map((b, i) => (
                          <div key={i} className="flex items-center justify-between gap-3 py-1 px-2 bg-[#10b981]/10 rounded">
                            <span className="text-[#10b981] shrink-0">${formatUsd(b.price, priceDecimals)}</span>
                            <span className="text-[#f4f5f7] truncate">{b.total.toFixed(qtyDecimals)}</span>
                          </div>
                        ))}
                      </div>
                      <div className="space-y-1">
                        <div className="text-[#ff3b3b] font-semibold mb-2">Sell Liquidity (Asks)</div>
                        {orderBook.asks.slice(-6).reverse().map((a, i) => (
                          <div key={i} className="flex items-center justify-between gap-3 py-1 px-2 bg-[#ff3b3b]/10 rounded">
                            <span className="text-[#ff3b3b] shrink-0">${formatUsd(a.price, priceDecimals)}</span>
                            <span className="text-[#f4f5f7] truncate">{a.total.toFixed(qtyDecimals)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
            </div>

              {/* RIGHT COLUMN ON DESKTOP: BYBIT/BINANCE TRADE ORDER TICKET */}
            <form
              onSubmit={handleSubmitOrder}
              className="lg:order-3 min-w-0 flex flex-col border border-[#16181f] rounded-xl bg-[#000000] p-3.5"
            >
            {(() => {
              const isBuy = side === 'BUY';
              const numericVal = Math.max(0, Number(orderValueInput || 0));
              const numericQty = Math.max(0, Number(qtyInput || 0));
              const isMakerPreview = tradeMode === 'SPOT' && orderType !== 'MARKET' && !isCrossingLimitPreview;
              const feeRate = isMakerPreview ? makerRate : takerRate;
              // Sell-side preview must be priced off the live execution price
              // (market bid / crossing bid), not the stale typed total.
              const previewSellGrossUsd =
                orderType === 'MARKET' || isCrossingLimitPreview
                  ? numericQty * (isBuy ? pair.ask : pair.bid)
                  : numericVal;
              const feeBaseUsd = isBuy ? numericVal : previewSellGrossUsd;
              const estFeeUsd = Number((feeBaseUsd * feeRate).toFixed(2));
              const estBuyReceiveQty =
                previewExecPrice > 0 && numericVal > 0
                  ? Math.max(0, numericVal - estFeeUsd) / previewExecPrice
                  : Math.max(0, numericQty * (1 - feeRate));
              const estSellProceedsUsd = Math.max(0, previewSellGrossUsd - estFeeUsd);
              const estMaxSellUsd =
                tradeMode === 'POSITION'
                  ? Math.max(0, effectiveMainBalance - Number((effectiveMainBalance * takerRate).toFixed(2))) * 5
                  : Math.max(
                      0,
                      availableCoin * pair.bid - Number((availableCoin * pair.bid * takerRate).toFixed(2))
                    );
              const focusRing = isBuy
                ? 'focus-within:border-[#10b981] focus-within:bg-[#000000]'
                : 'focus-within:border-[#ff3b3b] focus-within:bg-[#000000]';
              const noSpinInput =
                'bg-transparent focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none';
              const accentText = isBuy ? 'text-[#10b981]' : 'text-[#ff3b3b]';
              const accentBg = isBuy ? 'bg-[#10b981]' : 'bg-[#ff3b3b]';

              return (
                <>
                  {/* Mode Header Tabs: Spot | 5x Margin */}
                  <div className="hidden lg:flex items-center justify-between border-b border-[#16181f]">
                    <div className="flex items-center gap-4 text-xs">
                      <button
                        type="button"
                        onClick={() => setTradeMode('SPOT')}
                        className={`pb-2 border-b-2 font-semibold transition-colors whitespace-nowrap ${
                          tradeMode === 'SPOT'
                            ? 'border-[#ffb732] text-[#f4f5f7]'
                            : 'border-transparent text-[#a1a5b4] hover:text-[#f4f5f7]'
                        }`}
                      >
                        Spot
                      </button>
                      <button
                        type="button"
                        onClick={() => setTradeMode('POSITION')}
                        className={`pb-2 border-b-2 font-semibold transition-colors whitespace-nowrap ${
                          tradeMode === 'POSITION'
                            ? 'border-[#ffb732] text-[#f4f5f7]'
                            : 'border-transparent text-[#a1a5b4] hover:text-[#f4f5f7]'
                        }`}
                      >
                        5x Margin
                      </button>
                    </div>
                    {tradeMode === 'SPOT' && (
                      <div className="flex items-center gap-3 pb-2 text-xs">
                        {(
                          [
                            ['LIMIT', 'Limit'],
                            ['MARKET', 'Market'],
                          ] as [OrderType, string][]
                        ).map(([t, label]) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setOrderType(t)}
                            className={`font-semibold transition-colors whitespace-nowrap ${
                              orderType === t
                                ? 'text-[#ffb732]'
                                : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Buy / Sell Segmented Toggle */}
                  <div className="grid grid-cols-2 gap-0 lg:gap-1 lg:p-0.5 lg:bg-[#030304] lg:rounded-md max-lg:rounded-lg max-lg:overflow-hidden max-lg:border max-lg:border-[#16181f]">
                    <button
                      type="button"
                      onClick={() => {
                        setSide('BUY');
                        setPriceInput(pair.ask.toFixed(priceDecimals));
                      }}
                      className={`h-11 lg:h-8 text-sm lg:text-xs font-bold max-lg:rounded-none lg:rounded transition-colors whitespace-nowrap ${
                        isBuy
                          ? 'bg-[#10b981] text-white'
                          : 'bg-[#000000] lg:bg-transparent text-[#f4f5f7] lg:text-[#a1a5b4] hover:text-white'
                      }`}
                    >
                      {tradeMode === 'SPOT' ? 'Buy' : 'Long 5x'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSide('SELL');
                        setPriceInput(pair.bid.toFixed(priceDecimals));
                      }}
                      className={`h-11 lg:h-8 text-sm lg:text-xs font-bold max-lg:rounded-none lg:rounded transition-colors whitespace-nowrap ${
                        !isBuy
                          ? 'bg-[#ff3b3b] text-white'
                          : 'bg-[#000000] lg:bg-transparent text-[#f4f5f7] lg:text-[#a1a5b4] hover:text-white'
                      }`}
                    >
                      {tradeMode === 'SPOT' ? 'Sell' : 'Short 5x'}
                    </button>
                  </div>

                  {/* Order Type Tabs (mobile) */}
                  {tradeMode === 'SPOT' && (
                    <div className="flex lg:hidden items-center justify-between gap-2 text-xs">
                      <div className="inline-flex items-center gap-3">
                      {(
                        [
                          ['LIMIT', 'Limit'],
                          ['MARKET', 'Market'],
                        ] as [OrderType, string][]
                      ).map(([t, label]) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setOrderType(t);
                          }}
                          className={`text-xs font-semibold transition-colors whitespace-nowrap ${
                            orderType === t
                              ? 'text-[#ffb732]'
                              : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                      </div>
                      {/* Info icon */}
                      <button
                        type="button"
                        onClick={() => setTradeMode((mode) => (mode === 'SPOT' ? 'POSITION' : 'SPOT'))}
                        className="ml-auto max-lg:ml-1 px-2 h-7 lg:h-6 lg:hidden inline-flex items-center justify-center gap-1 text-[11px] font-medium text-[#a1a5b4] hover:text-[#ffb732] shrink-0"
                        aria-label="Switch between Spot and 5x Margin"
                      >
                        {tradeMode === 'SPOT' ? 'Spot' : '5x Margin'}
                        <ChevronDown className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {tradeMode !== 'SPOT' && (
                    <button
                      type="button"
                      onClick={() => setTradeMode('SPOT')}
                      className="lg:hidden self-end px-2 py-1 text-[11px] font-medium text-[#ffb732]"
                    >
                      Switch to Spot
                    </button>
                  )}

                  {/* Avbl Row */}
                  <div className="hidden lg:flex items-center justify-between text-xs my-3">
                    <span className="text-[#a1a5b4] font-medium">Available</span>
                    <button
                      type="button"
                      onClick={() => applySliderPercentage(100)}
                      className="inline-flex items-center gap-1 font-mono-tabular font-semibold text-[#f4f5f7] hover:text-[#ffb732] hover:underline underline-offset-2 transition-colors"
                      title="Click to use 100% available balance"
                    >
                      <span>
                        {tradeMode === 'SPOT' && !isBuy
                          ? `${availableCoin.toFixed(qtyDecimals)} ${pair.base_asset}`
                          : `${formatUsd(effectiveMainBalance)} USDT`}
                      </span>
                    </button>
                  </div>

                  {/* Uniform Input Fields Stack */}
                  <div className="space-y-2">
                    {/* 1. Price Row */}
                    <div
                      className={`rounded-xl lg:rounded-lg lg:h-11 border border-[#454850] bg-[#030304] lg:bg-[#1C1C20] px-3 lg:px-2.5 py-2 lg:py-0 flex flex-col lg:flex-row items-stretch lg:items-center justify-center lg:justify-between gap-0.5 lg:gap-2 transition-colors ${
                        orderType === 'MARKET' || tradeMode === 'POSITION' ? 'lg:bg-[#030304]' : focusRing
                      }`}
                    >
                      <span className="text-[11px] lg:text-xs font-medium text-[#a1a5b4] lg:text-[#a1a5b4] shrink-0">
                        Price ({pair.symbol.split('/')[1] || 'USDT'})
                      </span>
                      {orderType === 'MARKET' || tradeMode === 'POSITION' ? (
                        <div className="flex items-center justify-start lg:justify-end gap-1.5 flex-1 min-w-0">
                          <span className="text-[14px] lg:text-xs font-mono-tabular font-semibold text-[#a1a5b4] lg:text-[#a1a5b4] truncate">
                            Market Price
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between max-lg:grid max-lg:grid-cols-[2rem_minmax(0,1fr)_2rem] gap-2.5 max-lg:gap-3 flex-1 min-w-0">
                          <div className="flex lg:hidden items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => nudgePrice(-1)}
                              aria-label="Decrease price"
                              className="w-7 h-7 mx-auto inline-flex items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-[#f4f5f7] active:opacity-60 shrink-0"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <input
                            type="number"
                            step="any"
                            value={priceInput}
                            onChange={(e) => handlePriceInputChange(e.target.value)}
                            className={`w-full min-w-0 flex-1 text-center lg:text-right text-[15px] lg:text-xs font-mono-tabular font-bold lg:font-semibold text-[#f4f5f7] lg:text-[#f4f5f7] bg-transparent ${noSpinInput}`}
                          />
                          <span className="max-lg:hidden inline-flex items-center gap-2 shrink-0 text-[11px] leading-[14px]">
                            <button
                              type="button"
                              onClick={() => handlePriceInputChange(pair.current_price.toFixed(priceDecimals))}
                              className="font-semibold text-[#ffb732] hover:underline underline-offset-2"
                              title="Fill Last Price"
                            >
                              Last
                            </button>
                            <span className="text-[#0a0b0e]" aria-hidden="true">|</span>
                            <button
                              type="button"
                              onClick={() =>
                                handlePriceInputChange((isBuy ? pair.ask : pair.bid).toFixed(priceDecimals))
                              }
                              className="font-medium text-[#a1a5b4] hover:text-[#f4f5f7] hover:underline underline-offset-2"
                              title="Fill Best Bid/Ask"
                            >
                              BBO
                            </button>
                            <span className="font-semibold text-[#a1a5b4] border-l border-[#16181f] pl-2">
                              {pair.symbol.split('/')[1] || 'USDT'}
                            </span>
                          </span>
                          <div className="flex lg:hidden items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => nudgePrice(1)}
                              aria-label="Increase price"
                              className="w-7 h-7 mx-auto inline-flex items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-[#f4f5f7] active:opacity-60 shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* 2. Amount Row (Spot Mode) */}
                    {tradeMode === 'SPOT' && (
                      <div
                        className={`rounded-xl lg:rounded-lg lg:h-11 border border-[#454850] bg-[#030304] lg:bg-[#1C1C20] px-3 lg:px-2.5 py-2 lg:py-0 flex flex-col lg:flex-row items-stretch lg:items-center justify-center lg:justify-between gap-0.5 lg:gap-2 transition-colors ${focusRing}`}
                      >
                        <span className="text-[11px] lg:text-xs font-medium text-[#a1a5b4] lg:text-[#a1a5b4] shrink-0">
                          Amount ({pair.base_asset})
                        </span>
                        <div className="flex items-center justify-between max-lg:grid max-lg:grid-cols-[2rem_minmax(0,1fr)_2rem] gap-1.5 max-lg:gap-3 flex-1 min-w-0">
                          <div className="flex lg:hidden items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => nudgeQty(-1)}
                              aria-label="Decrease amount"
                              className="w-7 h-7 mx-auto inline-flex items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-[#f4f5f7] active:opacity-60 shrink-0"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <input
                            type="number"
                            step="any"
                            placeholder="Enter amount"
                            value={qtyInput}
                            onChange={(e) => {
                              const q = Number(e.target.value);
                              const px = activeQuotePrice > 0 ? activeQuotePrice : Number(priceInput) || 0;
                              if (side === 'BUY') {
                                syncSliderPct(effectiveMainBalance > 0 && px > 0 ? ((q * px) / effectiveMainBalance) * 100 : 0);
                              } else {
                                syncSliderPct(availableCoin > 0 ? (q / availableCoin) * 100 : 0);
                              }
                              handleQtyChange(e.target.value);
                            }}
                            className={`w-full min-w-0 flex-1 text-center lg:text-right text-[15px] lg:text-xs font-mono-tabular font-bold lg:font-semibold text-[#f4f5f7] lg:text-[#f4f5f7] placeholder-[#a1a5b4] lg:placeholder-[#a1a5b4] bg-transparent ${noSpinInput}`}
                          />
                          <span className="max-lg:hidden text-xs font-semibold text-[#a1a5b4] border-l border-[#16181f] pl-2.5 shrink-0">{pair.base_asset}</span>
                          <div className="flex lg:hidden items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => nudgeQty(1)}
                              aria-label="Increase amount"
                              className="w-7 h-7 mx-auto inline-flex items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-[#f4f5f7] active:opacity-60 shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* 3. Percentage Slider */}
                    <div className="pt-1 pb-0.5 px-0.5 space-y-1.5">
                      <div className="relative h-6 lg:h-3.5 flex items-center">
                        <div className="w-full h-[2px] max-lg:h-[3px] bg-[#030304] max-lg:bg-[#030304] relative rounded-full">
                          <div
                            className={`h-full rounded-full transition-all duration-150 max-lg:bg-[#ffb732] ${accentBg}`}
                            style={{ width: `${Math.min(100, Math.max(0, sliderPct))}%` }}
                          />
                          <span
                            className="hidden max-lg:block absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#ffb732] pointer-events-none"
                            style={{ left: `${Math.min(100, Math.max(0, sliderPct))}%` }}
                          />
                          {[0, 25, 50, 75, 100].map((mark) => {
                            const reached = sliderPct >= mark;
                            return (
                              <span
                                key={mark}
                                className={`max-lg:hidden w-2 h-2 rotate-45 rounded-[1px] border absolute top-1/2 -translate-y-1/2 -translate-x-1/2 pointer-events-none transition-colors ${
                                  reached
                                    ? isBuy
                                      ? 'bg-[#10b981] border-[#10b981]'
                                      : 'bg-[#ff3b3b] border-[#ff3b3b]'
                                    : 'bg-[#000000] border-[#0a0b0e]'
                                }`}
                                style={{ left: `${mark}%` }}
                              />
                            );
                          })}
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={sliderPct}
                          onChange={(e) => applySliderPercentage(Number(e.target.value))}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                          aria-label="Allocation percentage"
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs font-mono-tabular">
                        {[0, 25, 50, 75, 100].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => applySliderPercentage(pct)}
                            className={`font-medium transition-colors ${
                              sliderPct === pct
                                ? `max-lg:text-[#ffb732] ${accentText} font-semibold`
                                : 'text-[#a1a5b4] max-lg:text-[#a1a5b4] hover:text-[#f4f5f7]'
                            }`}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 4. Total / Margin Row */}
                    <div
                      className={`rounded-xl lg:rounded-lg lg:h-11 border border-[#454850] bg-[#030304] lg:bg-[#1C1C20] px-3 lg:px-2.5 py-2 lg:py-0 flex flex-col lg:flex-row items-stretch lg:items-center justify-center lg:justify-between gap-0.5 lg:gap-2 transition-colors ${focusRing}`}
                    >
                      <span className="text-[11px] lg:text-xs font-medium text-[#a1a5b4] lg:text-[#a1a5b4] shrink-0">
                        {tradeMode === 'SPOT' ? 'Total (USDT)' : 'Margin (USDT)'}
                      </span>
                      <div className="flex items-center justify-between max-lg:grid max-lg:grid-cols-[2rem_minmax(0,1fr)_2rem] gap-1.5 max-lg:gap-3 flex-1 min-w-0">
                        <div className="flex lg:hidden items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => nudgeTotal(-1)}
                            aria-label="Decrease total"
                            className="w-7 h-7 mx-auto inline-flex items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-[#f4f5f7] active:opacity-60 shrink-0"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <input
                          type="number"
                          step="any"
                          placeholder="--"
                          value={orderValueInput}
                          onChange={(e) => {
                            const t = Number(e.target.value);
                            const px = activeQuotePrice > 0 ? activeQuotePrice : Number(priceInput) || 0;
                            if (tradeMode === 'POSITION' || side === 'BUY') {
                              syncSliderPct(effectiveMainBalance > 0 ? (t / effectiveMainBalance) * 100 : 0);
                            } else {
                              syncSliderPct(availableCoin > 0 && px > 0 ? ((t / px) / availableCoin) * 100 : 0);
                            }
                            handleOrderValueChange(e.target.value);
                          }}
                          className={`w-full min-w-0 flex-1 text-center lg:text-right text-[15px] lg:text-xs font-mono-tabular font-bold lg:font-semibold text-[#f4f5f7] lg:text-[#f4f5f7] placeholder-[#a1a5b4] lg:placeholder-[#a1a5b4] bg-transparent ${noSpinInput}`}
                        />
                        <span className="max-lg:hidden text-xs font-semibold text-[#a1a5b4] border-l border-[#16181f] pl-2.5 shrink-0">USDT</span>
                        <div className="flex lg:hidden items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => nudgeTotal(1)}
                            aria-label="Increase total"
                            className="w-7 h-7 mx-auto inline-flex items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-[#f4f5f7] active:opacity-60 shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* TP/SL & Post-Only Options */}
                  {/* TP/SL is only honoured for Position orders server-side;
                      spot stop-limit / post-only controls were removed because
                      the server never received them. */}
                  {tradeMode === 'POSITION' && (
                  <div className="space-y-2 text-xs max-lg:[&>div:first-child]:hidden">
                    <div className="flex items-center justify-between gap-3">
                      <label className="flex items-center gap-1.5 text-[#f4f5f7] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={enableTpSl}
                          onChange={(e) => setEnableTpSl(e.target.checked)}
                          className="rounded border-[#0a0b0e] bg-[#030304] accent-[#F0B90B]"
                        />
                        <span>TP/SL</span>
                      </label>
                    </div>
                    {enableTpSl && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="number"
                          step="any"
                          placeholder="TP Price ($)"
                          value={tpPrice}
                          onChange={(e) => setTpPrice(e.target.value)}
                          className={`h-8 px-2 text-xs font-mono-tabular border border-[#16181f] bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] rounded-md focus:border-[#10b981] ${noSpinInput}`}
                        />
                        <input
                          type="number"
                          step="any"
                          placeholder="SL Price ($)"
                          value={slPrice}
                          onChange={(e) => setSlPrice(e.target.value)}
                          className={`h-8 px-2 text-xs font-mono-tabular border border-[#16181f] bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] rounded-md focus:border-[#ff3b3b] ${noSpinInput}`}
                        />
                      </div>
                    )}
                  </div>
                  )}

                  {/* Summary Breakdown Anchored Above CTA */}
                  <div className="max-lg:hidden rounded-lg border border-[#16181f] bg-[#030304] px-3 py-2.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">{isBuy ? 'Max Buy' : 'Max Sell'}</span>
                      <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                        {isBuy
                          ? `${maxBuyCoin.toFixed(qtyDecimals)} ${pair.base_asset}`
                          : `${formatUsd(estMaxSellUsd)} USDT`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">
                        {tradeMode === 'POSITION' ? '5x Notional' : isBuy ? 'Est. Receive' : 'Est. Proceeds'}
                      </span>
                      <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                        {tradeMode === 'POSITION'
                          ? `${formatUsd(numericVal * 5)} USDT`
                          : isBuy
                          ? `${estBuyReceiveQty.toFixed(qtyDecimals)} ${pair.base_asset}`
                          : `${formatUsd(estSellProceedsUsd)} USDT`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">
                        Est. Fee ({isMakerPreview ? `${makerPct.toFixed(2)}%` : `${takerPct.toFixed(2)}%`}
                        {tradeMode === 'POSITION' ? ' · Open + Close' : ''})
                      </span>
                      <span className="font-mono-tabular text-[#f4f5f7]">
                        ${formatUsd(tradeMode === 'POSITION' ? Number((estFeeUsd * 2).toFixed(2)) : estFeeUsd)}
                      </span>
                    </div>
                  </div>

                  {/* Primary Execution CTA Button */}
                  <button
                    type="submit"
                    disabled={busy}
                    className={`w-full h-10 max-lg:h-14 max-lg:mt-2 text-white text-sm max-lg:text-[16px] font-bold rounded-md max-lg:rounded-md transition-colors disabled:opacity-60 flex items-center justify-center gap-1.5 ${
                      isBuy ? 'bg-[#10b981] hover:bg-[#0CBF79]' : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                    }`}
                  >
                    <span>
                      {busy ? (
                        <LoadingBars />
                      ) : tradeMode === 'SPOT' ? (
                        `${isBuy ? 'Buy' : 'Sell'} ${pair.base_asset}`
                      ) : (
                        `Open ${isBuy ? 'Long' : 'Short'} ${pair.base_asset}`
                      )}
                    </span>
                    {!busy && numericVal > 0 && (
                      <span className="hidden lg:inline text-xs font-mono-tabular opacity-90">
                        · ${formatUsd(numericVal)}
                      </span>
                    )}
                  </button>

                  {/* Assets Footer */}
                  <div className="max-lg:hidden mt-3 rounded-lg border border-[#16181f] bg-[#030304] px-3 py-2.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#f4f5f7]">Assets</span>
                      <span className="text-xs font-mono-tabular text-[#a1a5b4]">
                        {pair.base_asset}/USDT
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#a1a5b4]">USDT Available</span>
                      <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                        {formatUsd(effectiveMainBalance)} USDT
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#a1a5b4]">{pair.base_asset} Available</span>
                      <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                        {availableCoin.toFixed(qtyDecimals)} {pair.base_asset}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#a1a5b4]">In Orders / Escrow</span>
                      <span className="font-mono-tabular text-[#f4f5f7]">
                        ${formatUsd(user.locked_balance)}
                      </span>
                    </div>
                  </div>
                  {/* Balance Info */}
                </>
              );
            })()}
            </form>

            {/* MIDDLE COLUMN ON DESKTOP: ORDER BOOK & RECENT TRADES */}
              <div className="hidden lg:flex lg:order-2 min-w-0 border border-[#16181f] rounded-xl bg-[#000000] flex-col overflow-hidden">
                {/* Tabs: Order Book | Recent Trades */}
                <div className="px-2 h-10 border-b border-[#16181f] flex items-center gap-2.5 text-xs xl:text-xs">
                  <button
                    type="button"
                    onClick={() => setCenterBookTab('ORDER_BOOK')}
                    className={`h-10 border-b-2 font-semibold transition-colors whitespace-nowrap ${
                      centerBookTab === 'ORDER_BOOK'
                        ? 'border-[#ffb732] text-[#f4f5f7]'
                        : 'border-transparent text-[#a1a5b4] hover:text-[#f4f5f7]'
                    }`}
                  >
                    Order Book
                  </button>
                  <button
                    type="button"
                    onClick={() => setCenterBookTab('RECENT_TRADES')}
                    className={`h-10 border-b-2 font-semibold transition-colors whitespace-nowrap ${
                      centerBookTab === 'RECENT_TRADES'
                        ? 'border-[#ffb732] text-[#f4f5f7]'
                        : 'border-transparent text-[#a1a5b4] hover:text-[#f4f5f7]'
                    }`}
                  >
                    Recent Trades
                  </button>
                </div>

                {centerBookTab === 'ORDER_BOOK' ? (
                  <div className="flex-1 flex flex-col justify-between">
                    {/* Controls: All/Bids/Asks & Step Precision */}
                    <div className="px-2 py-2 border-b border-[#16181f] flex items-center justify-between gap-1">
                      <div className="flex items-center gap-0.5">
                        {(['BOTH', 'BIDS', 'ASKS'] as BookFilter[]).map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setBookFilter(f)}
                            className={`px-1.5 py-0.5 text-xs font-medium rounded ${
                              bookFilter === f ? 'bg-[#ffb732] text-[#000000] font-bold' : 'text-[#a1a5b4] hover:bg-[#030304] hover:text-[#f4f5f7]'
                            }`}
                          >
                            {f === 'BOTH' ? 'All' : f === 'BIDS' ? 'Buy' : 'Sell'}
                          </button>
                        ))}
                      </div>

                      <SelectDropdown
                        value={priceStepMultiplier}
                        onChange={(val) => setPriceStepMultiplier(val)}
                        align="right"
                        options={[
                          { value: 1 as const, label: '0.1' },
                          { value: 5 as const, label: '0.5' },
                          { value: 10 as const, label: '1.0' },
                        ]}
                        buttonClassName="h-6 px-2 text-xs font-mono-tabular bg-[#030304] border border-[#16181f] rounded text-[#f4f5f7] hover:bg-[#030304]"
                        menuClassName="w-20 font-mono-tabular"
                      />
                    </div>

                    <div className="px-2.5 py-1.5 grid grid-cols-3 text-[10px] font-medium text-[#a1a5b4]">
                      <span className="truncate">Price</span>
                      <span className="text-right truncate">Qty({pair.base_asset})</span>
                      <span className="text-right truncate">Total</span>
                    </div>

                    {/* ASKS */}
                    {bookFilter !== 'BIDS' && (
                      <div className="text-xs font-mono-tabular">
                        {orderBook.asks.map((row, idx) => (
                          <button
                            key={`ask-${idx}`}
                            type="button"
                            onClick={() => handleSelectBookPrice(row.price)}
                            className="w-full relative px-2.5 py-1 grid grid-cols-3 items-center text-left hover:bg-[#030304]"
                          >
                            <span
                              className="absolute right-0 top-0 bottom-0 bg-[#ff3b3b]/15 pointer-events-none"
                              style={{ width: `${row.depthPct}%` }}
                            />
                            <span className="relative text-[#ff3b3b] font-medium truncate">
                              {formatUsd(row.price, priceDecimals)}
                            </span>
                            <span className="relative text-right text-[#f4f5f7] truncate">{row.qty.toFixed(bookQtyDecimals)}</span>
                            <span className="relative text-right text-[#a1a5b4] truncate">{row.total.toFixed(bookQtyDecimals)}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* MIDDLE LIVE PRICE LINE */}
                    <div className="px-2.5 py-1.5 my-0.5 border-y border-[#16181f] bg-[#030304] flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-bold font-mono-tabular whitespace-nowrap ${
                          pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                        }`}
                      >
                        {formatUsd(pair.current_price, priceDecimals)}
                      </span>
                      <span className="text-xs font-mono-tabular text-[#a1a5b4] whitespace-nowrap truncate">
                        ≈${formatUsd(pair.current_price, priceDecimals)}
                      </span>
                    </div>

                    {/* BIDS */}
                    {bookFilter !== 'ASKS' && (
                      <div className="text-xs font-mono-tabular">
                        {orderBook.bids.map((row, idx) => (
                          <button
                            key={`bid-${idx}`}
                            type="button"
                            onClick={() => handleSelectBookPrice(row.price)}
                            className="w-full relative px-2.5 py-1 grid grid-cols-3 items-center text-left hover:bg-[#030304]"
                          >
                            <span
                              className="absolute right-0 top-0 bottom-0 bg-[#10b981]/15 pointer-events-none"
                              style={{ width: `${row.depthPct}%` }}
                            />
                            <span className="relative text-[#10b981] font-medium truncate">
                              {formatUsd(row.price, priceDecimals)}
                            </span>
                            <span className="relative text-right text-[#f4f5f7] truncate">{row.qty.toFixed(bookQtyDecimals)}</span>
                            <span className="relative text-right text-[#a1a5b4] truncate">{row.total.toFixed(bookQtyDecimals)}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* BOTTOM B / S SENTIMENT RATIO BAR */}
                    <div className="px-2.5 py-2 border-t border-[#16181f]">
                      <div className="flex items-center justify-between text-xs font-mono-tabular mb-1">
                        <span className="text-[#10b981] font-semibold">B {orderBook.bidRatio}%</span>
                        <span className="text-[#ff3b3b] font-semibold">{orderBook.askRatio}% S</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-[#030304]">
                        <div className="bg-[#10b981] h-full" style={{ width: `${orderBook.bidRatio}%` }} />
                        <div className="bg-[#ff3b3b] h-full" style={{ width: `${orderBook.askRatio}%` }} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex flex-col">
                    <div className="px-2.5 py-2 grid grid-cols-3 text-xs font-medium text-[#a1a5b4] border-b border-[#16181f]">
                      <span className="truncate">Price(USDT)</span>
                      <span className="text-right truncate">Qty({pair.base_asset})</span>
                      <span className="text-right truncate">Time</span>
                    </div>
                    <div className="divide-y divide-transparent py-1 text-xs font-mono-tabular overflow-y-auto">
                      {recentTrades.map((tr) => (
                        <div key={tr.id} className="px-2.5 py-1.5 grid grid-cols-3 items-center">
                          <span className={tr.isBuy ? 'text-[#10b981] font-medium' : 'text-[#ff3b3b] font-medium'}>
                            {formatUsd(tr.price, priceDecimals)}
                          </span>
                          <span className="text-right text-[#f4f5f7]">{tr.qty.toFixed(bookQtyDecimals)}</span>
                          <span className="text-right text-[#a1a5b4]">{tr.timeStr}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

            {/* MOBILE ORDER BOOK BELOW THE TRADE TICKET */}
            <div className="lg:hidden min-w-0 border-t border-[#16181f] bg-[#000000] px-3 py-2 flex flex-col">
              <div>
                <div className="flex items-center justify-between text-[9.5px] text-[#a1a5b4] px-0.5 pb-1.5 pt-1 border-b border-[#16181f] mb-1">
                  <span>Price<br/>(USDT)</span>
                  <span className="text-right">Amount<br/>({pair.base_asset})</span>
                </div>

                {/* Asks (6 rows) */}
                <div className="space-y-[2px]">
                  {orderBook.asks.slice(-6).map((row, idx) => (
                    <button
                      key={`mob-ask-${idx}`}
                      type="button"
                      onClick={() => {
                        setOrderType('LIMIT');
                        setPriceInput(row.price.toFixed(priceDecimals));
                      }}
                      className="relative w-full py-[3.5px] px-0.5 flex items-center justify-between text-[10px] font-mono-tabular overflow-hidden"
                    >
                      <div
                        className="absolute right-0 top-0 bottom-0 bg-[#ff3b3b]/12 pointer-events-none"
                        style={{ width: `${row.depthPct}%` }}
                      />
                      <span className="relative z-10 text-[#ff3b3b] font-medium leading-tight">
                        {formatUsd(row.price, priceDecimals)}
                      </span>
                      <span className="relative z-10 text-[#a1a5b4] leading-tight">
                        {row.qty.toFixed(Math.min(3, qtyDecimals))}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Live Index / Mark Price */}
                <div className="py-1.5 my-0.5 border-y border-[#16181f] px-0.5">
                  <div className={`text-[12px] font-bold font-mono-tabular ${pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}`}>
                    {formatUsd(pair.current_price, priceDecimals)}
                    <span className="ml-0.5 text-[10px]">{pair.change_24h_pct >= 0 ? '↑' : '↓'}</span>
                  </div>
                  <div className="text-[9px] text-[#a1a5b4] font-mono-tabular">
                    ≈${formatUsd(pair.current_price, 2)}
                  </div>
                </div>

                {/* Bids (6 rows) */}
                <div className="space-y-[2px]">
                  {orderBook.bids.slice(0, 6).map((row, idx) => (
                    <button
                      key={`mob-bid-${idx}`}
                      type="button"
                      onClick={() => {
                        setOrderType('LIMIT');
                        setPriceInput(row.price.toFixed(priceDecimals));
                      }}
                      className="relative w-full py-[3.5px] px-0.5 flex items-center justify-between text-[10px] font-mono-tabular overflow-hidden"
                    >
                      <div
                        className="absolute right-0 top-0 bottom-0 bg-[#10b981]/12 pointer-events-none"
                        style={{ width: `${row.depthPct}%` }}
                      />
                      <span className="relative z-10 text-[#10b981] font-medium leading-tight">
                        {formatUsd(row.price, priceDecimals)}
                      </span>
                      <span className="relative z-10 text-[#a1a5b4] leading-tight">
                        {row.qty.toFixed(Math.min(3, qtyDecimals))}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Bid/Ask Sentiment Bar */}
              <div className="pt-1.5 mt-auto border-t border-[#16181f] space-y-1 px-0.5">
                <div className="flex items-center justify-between text-[9px] font-mono-tabular">
                  <span className="text-[#10b981] font-semibold">B {orderBook.bidRatio}%</span>
                  <span className="text-[#ff3b3b] font-semibold">{orderBook.askRatio}% S</span>
                </div>
                <div className="h-[3px] rounded-full overflow-hidden flex bg-[#030304]">
                  <div className="bg-[#10b981] h-full" style={{ width: `${orderBook.bidRatio}%` }} />
                  <div className="bg-[#ff3b3b] h-full" style={{ width: `${orderBook.askRatio}%` }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* BOTTOM FULL-WIDTH ORDERS & FUNDS DOCK */}
      <div className="hidden lg:block border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
        <div className="px-4 border-b border-[#16181f] bg-[#000000] flex items-center justify-between overflow-x-auto">
          <div className="flex items-center gap-6">
            {(
              [
                ['OPEN_ORDERS', `Open Orders (${openOrders.length})`],
                ['HOLDINGS', `Holdings (${activeHoldings.length})`],
              ] as [BottomDockTab, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBottomTab(key)}
                className={`py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  bottomTab === key
                    ? 'border-[#ffb732] text-[#ffb732]'
                    : 'border-transparent text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {(bottomTab === 'OPEN_ORDERS' || bottomTab === 'HOLDINGS') && headerPnl.hasPnl && (
            <div className="flex items-baseline gap-2 whitespace-nowrap py-2">
              <span className="text-xs font-medium text-[#a1a5b4]">Total PnL</span>
              <span
                className={`text-sm font-bold font-mono-tabular ${
                  headerPnl.totalPnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                }`}
              >
                {headerPnl.totalPnl >= 0
                  ? `+$${formatUsd(headerPnl.totalPnl)}`
                  : `-$${formatUsd(Math.abs(headerPnl.totalPnl))}`}
              </span>
              <span
                className={`text-xs font-mono-tabular ${
                  headerPnl.totalPnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                }`}
              >
                ({headerPnl.totalPnl >= 0 ? '+' : ''}
                {headerPnl.totalPct.toFixed(2)}%)
              </span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          {bottomTab === 'OPEN_ORDERS' && (
            <>
              <div className="md:hidden divide-y divide-[#030304]">
                {openOrders.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-[#a1a5b4]">
                    No active positions or open limit orders.
                  </div>
                ) : (
                  <>
                    {openOrders.map((t) => {
                      const isPos = t.order_mode === 'POSITION';
                      const m = markets.find((x) => x.symbol === t.symbol);
                      const entryP = Number(t.limit_price || t.entry_price || 0);
                      const liveP = m ? m.current_price : entryP;
                      const pDec = getPriceDecimals(entryP || liveP);
                      const qDec = getQtyDecimals(entryP || liveP);
                      const baseAsset = t.symbol.split('/')[0] || '';
                      const pnl = isPos ? computeLivePnl(t) : 0;
                      const pnlPct = t.amount_usd > 0 ? (pnl / t.amount_usd) * 100 : 0;
                      const currentValue = isPos ? Math.max(0, t.amount_usd + pnl) : t.amount_usd;
                      const isFavorable =
                        t.side === 'LONG' || t.side === 'BUY' ? liveP >= entryP : liveP <= entryP;
                      const isBusyRow = closingId === t.id;

                      return (
                        <div key={`m-ord-${t.id}`} className="p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedSymbol(t.symbol);
                                focusChart();
                              }}
                              className="flex items-center gap-2 text-left"
                            >
                              <CryptoIcon symbol={baseAsset} size="sm" />
                              <div>
                                <div className="flex items-center gap-1.5 text-xs font-bold text-[#f4f5f7]">
                                  <span>{t.symbol}</span>
                                  <span className={t.side === 'BUY' || t.side === 'LONG' ? 'text-[#10b981]' : 'text-[#ff3b3b]'}>
                                    {t.side === 'BUY' || t.side === 'LONG' ? 'BUY' : 'SELL'}
                                  </span>
                                </div>
                                <div className="text-xs font-mono-tabular text-[#a1a5b4]">
                                  {formatDateTime(t.created_at)}
                                </div>
                              </div>
                            </button>
                            <div className="text-right font-mono-tabular">
                              <div className="text-xs font-bold text-[#f4f5f7]">${formatUsd(currentValue)}</div>
                              {isPos ? (
                                <div className={`text-xs font-semibold ${pnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}`}>
                                  {pnl >= 0 ? `+$${formatUsd(pnl)}` : `-$${formatUsd(Math.abs(pnl))}`} ({pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%)
                                </div>
                              ) : (
                                <div className="text-xs text-[#ffb732] font-medium">Pending Limit</div>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-xs bg-[#030304] rounded-xl p-2 font-mono-tabular border border-[#16181f]">
                            <div>
                              <div className="text-[#a1a5b4] text-xs">Entry</div>
                              <div className="font-semibold text-[#f4f5f7]">${formatUsd(entryP, pDec)}</div>
                            </div>
                            <div>
                              <div className="text-[#a1a5b4] text-xs">Live</div>
                              <div
                                className={`font-semibold ${
                                  isFavorable ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                                }`}
                              >
                                ${formatUsd(liveP, pDec)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-[#a1a5b4] text-xs">Qty</div>
                              <div className="font-semibold text-[#f4f5f7]">{t.quantity.toFixed(qDec)}</div>
                            </div>
                          </div>

                          {isPos ? (
                            <button
                              type="button"
                              disabled={isBusyRow}
                              onClick={() => handleClosePosition(t.id)}
                              className={`w-full min-h-[38px] text-white text-xs font-semibold rounded-xl disabled:opacity-60 ${
                                pnl >= 0 ? 'bg-[#10b981] hover:bg-[#10b981]' : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                              }`}
                            >
                              {isBusyRow ? 'Closing...' : `Close (${pnl >= 0 ? '+' : '-'}$${formatUsd(Math.abs(pnl))})`}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusyRow}
                              onClick={() => handleCancelLimit(t.id)}
                              className="w-full min-h-[38px] border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] text-xs font-semibold rounded-xl disabled:opacity-60"
                            >
                              {isBusyRow ? 'Cancelling...' : 'Cancel Limit Order'}
                            </button>
                          )}
                        </div>
                      );
                    })}

                  </>
                )}
              </div>

              <table className="hidden md:table w-full min-w-[1102px] table-fixed text-left border-collapse [&_td]:overflow-hidden">
              <colgroup>
                <col className="w-[140px]" />
                <col className="w-[112px]" />
                <col className="w-[58px]" />
                <col className="w-[132px]" />
                <col className="w-[124px]" />
                <col className="w-[164px]" />
                <col className="w-[112px]" />
                <col className="w-[112px]" />
                <col className="w-[148px]" />
              </colgroup>
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-2.5 px-3.5">Date</th>
                  <th className="py-2.5 px-3.5">Pair</th>
                  <th className="py-2.5 px-3.5">Side</th>
                  <th className="py-2.5 px-3.5 text-right">Entry Price</th>
                  <th className="py-2.5 px-3.5 text-right">Live Price</th>
                  <th className="py-2.5 px-3.5 text-right">Amount</th>
                  <th className="py-2.5 px-3.5 text-right">Current Value</th>
                  <th className="py-2.5 px-3.5 text-right">Live P&amp;L</th>
                  <th className="py-2.5 px-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {openOrders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 px-4 text-center text-[#a1a5b4]">
                      No active positions or open limit orders.
                    </td>
                  </tr>
                ) : (
                  <>
                    {/* 1. Open Positions & Pending Limit Orders */}
                    {openOrders.map((t) => {
                      const isPos = t.order_mode === 'POSITION';
                      const m = markets.find((x) => x.symbol === t.symbol);
                      const entryP = Number(t.limit_price || t.entry_price || 0);
                      const liveP = m ? m.current_price : entryP;
                      const pDec = getPriceDecimals(entryP || liveP);
                      const qDec = getQtyDecimals(entryP || liveP);
                      const baseAsset = t.symbol.split('/')[0] || '';
                      const pnl = isPos ? computeLivePnl(t) : 0;
                      const pnlPct = t.amount_usd > 0 ? (pnl / t.amount_usd) * 100 : 0;
                      const currentValue = isPos ? Math.max(0, t.amount_usd + pnl) : t.amount_usd;
                      const isFavorable =
                        t.side === 'LONG' || t.side === 'BUY' ? liveP >= entryP : liveP <= entryP;
                      const limitDiffPct = entryP > 0 ? ((liveP - entryP) / entryP) * 100 : 0;
                      const isBusyRow = closingId === t.id;

                      return (
                        <tr key={t.id} className="hover:bg-[#030304]/70 transition-colors">
                          <td className="py-2.5 px-3.5 font-mono-tabular text-[#a1a5b4] whitespace-nowrap">
                            {formatDateTime(t.created_at)}
                          </td>
                          <td className="py-2.5 px-3.5 font-semibold text-[#f4f5f7] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedSymbol(t.symbol)}
                              className="hover:text-[#ffb732] transition-colors"
                            >
                              {t.symbol}
                            </button>
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            <span
                              className={`font-bold ${
                                t.side === 'BUY' || t.side === 'LONG' ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                              }`}
                            >
                              {t.side === 'BUY' || t.side === 'LONG' ? 'BUY' : 'SELL'}
                            </span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                            <div>${formatUsd(entryP, pDec)}</div>
                            {isPos && t.admin_override === 'NONE' && (
                              <div className="text-xs text-[#ffb732]">
                                Liq ${formatUsd(positionLiquidationPrice(entryP, t.side), pDec)}
                              </div>
                            )}
                            {isPos && (t.tp_price || t.sl_price) && (
                              <div className="text-xs text-[#a1a5b4]">
                                {t.tp_price ? <span className="text-[#10b981]">TP ${formatUsd(t.tp_price, getPriceDecimals(t.tp_price))}</span> : null}
                                {t.tp_price && t.sl_price ? ' · ' : null}
                                {t.sl_price ? <span className="text-[#ff3b3b]">SL ${formatUsd(t.sl_price, getPriceDecimals(t.sl_price))}</span> : null}
                              </div>
                            )}
                          </td>
                          <td
                            className={`py-2.5 px-3.5 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                              isFavorable ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                            }`}
                          >
                            ${formatUsd(liveP, pDec)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                            <div>
                              {t.quantity.toFixed(qDec)} {baseAsset}
                            </div>
                            <div className="text-xs text-[#a1a5b4]">
                              {isPos ? `Margin $${formatUsd(t.amount_usd)}` : 'Order Amt'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular font-semibold text-[#f4f5f7] whitespace-nowrap">
                            ${formatUsd(currentValue)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular whitespace-nowrap">
                            {isPos ? (
                              <div className={pnl >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                                <div>
                                  {pnl >= 0 ? `+$${formatUsd(pnl)}` : `-$${formatUsd(Math.abs(pnl))}`}
                                </div>
                                <div className="text-xs">
                                  ({pnlPct >= 0 ? '+' : ''}
                                  {pnlPct.toFixed(2)}%)
                                </div>
                              </div>
                            ) : (
                              <div className="text-[#a1a5b4]">
                                <div>Pending Fill</div>
                                <div className="text-xs">
                                  ({limitDiffPct >= 0 ? '+' : ''}
                                  {limitDiffPct.toFixed(2)}%)
                                </div>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                            {isPos ? (
                              <button
                                type="button"
                                disabled={isBusyRow}
                                onClick={() => handleClosePosition(t.id)}
                                className={`w-[118px] truncate text-center px-3 py-1.5 text-white text-xs font-semibold font-mono-tabular rounded-lg transition-colors disabled:opacity-60 ${
                                  pnl >= 0
                                    ? 'bg-[#10b981] hover:bg-[#10b981]'
                                    : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                                }`}
                                title="Close immediately at live price & realize live P&L"
                              >
                                {isBusyRow
                                  ? 'Closing...'
                                  : `Close (${pnl >= 0 ? '+' : '-'}$${formatUsd(Math.abs(pnl))})`}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusyRow}
                                onClick={() => handleCancelLimit(t.id)}
                                className="px-3 py-1.5 border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] text-xs font-medium rounded-lg disabled:opacity-60"
                              >
                                {isBusyRow ? 'Cancelling...' : 'Cancel'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}

                  </>
                )}
              </tbody>
            </table>
            </>
          )}

          {bottomTab === 'HOLDINGS' && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1102px] table-fixed text-left border-collapse [&_td]:overflow-hidden">
                <colgroup>
                  <col className="w-[140px]" />
                  <col className="w-[112px]" />
                  <col className="w-[58px]" />
                  <col className="w-[132px]" />
                  <col className="w-[124px]" />
                  <col className="w-[164px]" />
                  <col className="w-[112px]" />
                  <col className="w-[112px]" />
                  <col className="w-[148px]" />
                </colgroup>
                <thead>
                  <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                    <th className="py-2.5 px-3.5">Date</th>
                    <th className="py-2.5 px-3.5">Pair</th>
                    <th className="py-2.5 px-3.5">Side</th>
                    <th className="py-2.5 px-3.5 text-right">Entry Price</th>
                    <th className="py-2.5 px-3.5 text-right">Live Price</th>
                    <th className="py-2.5 px-3.5 text-right">Amount</th>
                    <th className="py-2.5 px-3.5 text-right">Current Value</th>
                    <th className="py-2.5 px-3.5 text-right">Live P&amp;L</th>
                    <th className="py-2.5 px-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#030304] text-xs">
                  {activeHoldings.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 px-4 text-center text-[#a1a5b4]">
                        No spot holdings yet.
                      </td>
                    </tr>
                  ) : (
                    <>
                    {/* 2. Active Spot Coin Holdings (track Entry Price, Live Price, Current Value, Live PnL, Close @ Live PnL) */}
                    {activeHoldings.map((h) => {
                      const m = markets.find((x) => x.base_asset === h.asset);
                      const sym = m ? m.symbol : `${h.asset}/USDT`;
                      const entryP = Number(h.avg_entry_price || 0);
                      const livePrice = m ? m.current_price : entryP;
                      const pDec = getPriceDecimals(livePrice || entryP);
                      const qDec = getQtyDecimals(livePrice || entryP);
                      const costBasis = Number((Number(h.quantity) * entryP).toFixed(2));
                      const currentValue = Number((Number(h.quantity) * livePrice).toFixed(2));
                      const livePnl = Number((currentValue - costBasis).toFixed(2));
                      const pnlPct = costBasis > 0 ? (livePnl / costBasis) * 100 : 0;
                      const isBusyRow = closingId === `HOLDING:${h.asset}`;

                      return (
                        <tr key={`holding-${h.asset}`} className="hover:bg-[#030304]/70 transition-colors">
                          <td className="py-2.5 px-3.5 font-mono-tabular text-[#a1a5b4] whitespace-nowrap">
                            Active Spot
                          </td>
                          <td className="py-2.5 px-3.5 font-semibold text-[#f4f5f7] whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSelectedSymbol(sym)}
                              className="hover:text-[#ffb732] transition-colors"
                            >
                              {sym}
                            </button>
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            <span className="font-bold text-[#10b981]">BUY</span>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                            ${formatUsd(entryP, pDec)}
                          </td>
                          <td
                            className={`py-2.5 px-3.5 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                              livePrice >= entryP ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                            }`}
                          >
                            ${formatUsd(livePrice, pDec)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                            <div>
                              {Number(h.quantity).toFixed(qDec)} {h.asset}
                            </div>
                            <div className="text-xs text-[#a1a5b4]">Cost ${formatUsd(costBasis)}</div>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular font-semibold text-[#f4f5f7] whitespace-nowrap">
                            ${formatUsd(currentValue)}
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono-tabular whitespace-nowrap">
                            <div className={livePnl >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                              <div>
                                {livePnl >= 0 ? `+$${formatUsd(livePnl)}` : `-$${formatUsd(Math.abs(livePnl))}`}
                              </div>
                              <div className="text-xs">
                                ({pnlPct >= 0 ? '+' : ''}
                                {pnlPct.toFixed(2)}%)
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              disabled={isBusyRow}
                              onClick={() => handleCloseSpotHolding(h.asset)}
                              className={`w-[118px] truncate text-center px-3 py-1.5 text-white text-xs font-semibold font-mono-tabular rounded-lg transition-colors disabled:opacity-60 ${
                                livePnl >= 0
                                  ? 'bg-[#10b981] hover:bg-[#10b981]'
                                  : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                              }`}
                              title="Sell Spot holding at live price & realize live P&L"
                            >
                              {isBusyRow
                                ? 'Closing...'
                                : `Close (${livePnl >= 0 ? '+' : '-'}$${formatUsd(Math.abs(livePnl))})`}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    </>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {bottomTab === 'ORDER_HISTORY' && (
            <>
              <div className="md:hidden divide-y divide-[#030304]">
                {historyOrders.length === 0 ? (
                  <div className="py-10 px-4 text-center text-xs text-[#a1a5b4]">
                    No settled or cancelled orders yet.
                  </div>
                ) : (
                  historyOrders.map((t) => {
                    const entryP = Number(t.entry_price || t.limit_price || 0);
                    const closeP = Number(t.exit_price || entryP);
                    const pDec = getPriceDecimals(closeP || entryP);
                    const qDec = getQtyDecimals(closeP || entryP);
                    const baseAsset = t.symbol.split('/')[0] || '';
                    const isPos = t.order_mode === 'POSITION';
                    const hasPnl = t.status === 'SETTLED' && (isPos || t.side === 'SELL');
                    const realizedPnlDisplay = Number(t.pnl_usd || 0);
                    const closeValue = isPos
                      ? Math.max(0, t.amount_usd + realizedPnlDisplay)
                      : t.status === 'SETTLED' && t.side === 'SELL'
                      ? Math.max(0, t.amount_usd - Number(t.fee_usd || 0))
                      : t.amount_usd;

                    return (
                      <div key={`m-hist-${t.id}`} className="p-3.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-xs font-bold text-[#f4f5f7]">{t.symbol}</span>
                            <span
                              className={`text-xs font-bold ${
                                t.side === 'BUY' || t.side === 'LONG' ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                              }`}
                            >
                              {t.side === 'BUY' || t.side === 'LONG' ? 'BUY' : 'SELL'}
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                t.is_liquidated === 1
                                  ? 'text-[#ff3b3b]'
                                  : t.status === 'SETTLED'
                                  ? 'text-[#10b981]'
                                  : 'text-[#a1a5b4]'
                              }`}
                            >
                              {t.is_liquidated === 1 ? 'LIQUIDATED' : t.status}
                            </span>
                          </div>
                          <div className="text-xs font-mono-tabular font-bold text-[#f4f5f7]">
                            ${formatUsd(closeValue)}
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 text-xs font-mono-tabular text-[#a1a5b4]">
                          <span>
                            {t.quantity.toFixed(qDec)} {baseAsset} · {t.status === 'CANCELLED' ? `$${formatUsd(entryP, pDec)}` : `$${formatUsd(closeP, pDec)}`}
                          </span>
                          {hasPnl ? (
                            <span className={realizedPnlDisplay >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                              {realizedPnlDisplay >= 0 ? `+$${formatUsd(realizedPnlDisplay)}` : `-$${formatUsd(Math.abs(realizedPnlDisplay))}`}
                            </span>
                          ) : (
                            <span>{formatDateTime(t.settled_at || t.created_at)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <table className="hidden md:table w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-2.5 px-3.5">Time</th>
                  <th className="py-2.5 px-3.5">Pair</th>
                  <th className="py-2.5 px-3.5">Side</th>
                  <th className="py-2.5 px-3.5 text-right">Entry Price</th>
                  <th className="py-2.5 px-3.5 text-right">Close Price</th>
                  <th className="py-2.5 px-3.5 text-right">Amount</th>
                  <th className="py-2.5 px-3.5 text-right">Total / Close Value</th>
                  <th className="py-2.5 px-3.5 text-right">Realized P&amp;L</th>
                  <th className="py-2.5 px-3.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {historyOrders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 px-4 text-center text-[#a1a5b4]">
                      No settled or cancelled orders yet.
                    </td>
                  </tr>
                ) : (
                  historyOrders.map((t) => {
                    const entryP = Number(t.entry_price || t.limit_price || 0);
                    const closeP = Number(t.exit_price || entryP);
                    const pDec = getPriceDecimals(closeP || entryP);
                    const qDec = getQtyDecimals(closeP || entryP);
                    const baseAsset = t.symbol.split('/')[0] || '';
                    const isPos = t.order_mode === 'POSITION';
                    const hasPnl = t.status === 'SETTLED' && (isPos || t.side === 'SELL');
                    const realizedPnlDisplay = Number(t.pnl_usd || 0);
                    const closeValue = isPos
                      ? Math.max(0, t.amount_usd + realizedPnlDisplay)
                      : t.status === 'SETTLED' && t.side === 'SELL'
                      ? Math.max(0, t.amount_usd - Number(t.fee_usd || 0))
                      : t.amount_usd;
                    const costRef = isPos
                      ? t.amount_usd
                      : t.side === 'SELL' && t.quantity > 0 && entryP > 0
                      ? t.quantity * entryP
                      : t.amount_usd;
                    const pnlPct = costRef > 0 ? (realizedPnlDisplay / costRef) * 100 : 0;

                    return (
                      <tr key={t.id} className="hover:bg-[#030304]/70 transition-colors">
                        <td className="py-2.5 px-3.5 font-mono-tabular text-[#a1a5b4] whitespace-nowrap">
                          {formatDateTime(t.settled_at || t.created_at)}
                        </td>
                        <td className="py-2.5 px-3.5 font-semibold text-[#f4f5f7] whitespace-nowrap">{t.symbol}</td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              t.side === 'BUY' || t.side === 'LONG' ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                            }`}
                          >
                            {t.side === 'BUY' || t.side === 'LONG' ? 'BUY' : 'SELL'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                          ${formatUsd(entryP, pDec)}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono-tabular font-medium text-[#f4f5f7] whitespace-nowrap">
                          {t.status === 'CANCELLED' ? '—' : `$${formatUsd(closeP, pDec)}`}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                          {t.quantity.toFixed(qDec)} {baseAsset}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                          <div>${formatUsd(closeValue)}</div>
                          {isPos ? (
                            <div className="text-xs text-[#a1a5b4]">Margin ${formatUsd(t.amount_usd)}</div>
                          ) : Number(t.fee_usd || 0) > 0 ? (
                            <div className="text-xs text-[#a1a5b4]">Fee ${formatUsd(Number(t.fee_usd || 0))}</div>
                          ) : null}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono-tabular whitespace-nowrap">
                          {hasPnl ? (
                            <div
                              className={
                                realizedPnlDisplay >= 0
                                  ? 'text-[#10b981] font-semibold'
                                  : 'text-[#ff3b3b] font-semibold'
                              }
                            >
                              <div>
                                {realizedPnlDisplay >= 0
                                  ? `+$${formatUsd(realizedPnlDisplay)}`
                                  : `-$${formatUsd(Math.abs(realizedPnlDisplay))}`}
                              </div>
                              <div className="text-xs">
                                ({pnlPct >= 0 ? '+' : ''}
                                {pnlPct.toFixed(2)}%)
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#a1a5b4]">—</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-medium whitespace-nowrap">
                          {t.is_liquidated === 1 ? (
                            <span className="text-[#ff3b3b] font-semibold">LIQUIDATED</span>
                          ) : (
                            <span className={t.status === 'SETTLED' ? 'text-[#10b981]' : 'text-[#a1a5b4]'}>
                              {t.status}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            </>
          )}

          {bottomTab === 'FUNDS' && (
            <>
              <div className="md:hidden divide-y divide-[#030304]">
                <div className="p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CryptoIcon symbol="USDT" size="md" />
                    <div>
                      <div className="text-xs font-bold text-[#f4f5f7]">USDT (Main Balance)</div>
                      <div className="text-xs font-mono-tabular text-[#a1a5b4]">$1.00</div>
                    </div>
                  </div>
                  <div className="text-right font-mono-tabular">
                    <div className="text-xs font-bold text-[#10b981]">{formatUsd(effectiveMainBalance)}</div>
                    <div className="text-xs text-[#a1a5b4]">${formatUsd(effectiveMainBalance)}</div>
                  </div>
                </div>
                {holdings.map((h) => {
                  const m = markets.find((x) => x.base_asset === h.asset);
                  const liveP = m ? m.current_price : h.avg_entry_price;
                  const qDec = getQtyDecimals(liveP || h.avg_entry_price);
                  const costBasis = Number((Number(h.quantity) * Number(h.avg_entry_price)).toFixed(2));
                  const currentVal = Number((Number(h.quantity) * liveP).toFixed(2));
                  const livePnl = Number((currentVal - costBasis).toFixed(2));
                  const isBusyRow = closingId === `HOLDING:${h.asset}`;
                  return (
                    <div key={`m-fund-${h.asset}`} className="p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <CryptoIcon symbol={h.asset} size="md" />
                          <div>
                            <div className="text-xs font-bold text-[#f4f5f7]">{h.asset}</div>
                            <div className="text-xs font-mono-tabular text-[#a1a5b4]">
                              {h.quantity.toFixed(qDec)} {h.asset}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono-tabular">
                          <div className="text-xs font-bold text-[#f4f5f7]">${formatUsd(currentVal)}</div>
                          <div className={`text-xs font-semibold ${livePnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}`}>
                            {livePnl >= 0 ? `+$${formatUsd(livePnl)}` : `-$${formatUsd(Math.abs(livePnl))}`}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isBusyRow}
                        onClick={() => handleCloseSpotHolding(h.asset)}
                        className={`w-full min-h-[38px] text-white text-xs font-semibold rounded-xl disabled:opacity-60 ${
                          livePnl >= 0 ? 'bg-[#10b981] hover:bg-[#10b981]' : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                        }`}
                      >
                        {isBusyRow ? 'Closing...' : `Close ($${formatUsd(currentVal)})`}
                      </button>
                    </div>
                  );
                })}
              </div>

              <table className="hidden md:table w-full min-w-[920px] table-fixed text-left border-collapse [&_td]:overflow-hidden">
              <colgroup>
                <col className="w-[168px]" />
                <col className="w-[128px]" />
                <col className="w-[108px]" />
                <col className="w-[108px]" />
                <col className="w-[124px]" />
                <col className="w-[136px]" />
                <col className="w-[148px]" />
              </colgroup>
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-2.5 px-3.5">Asset</th>
                  <th className="py-2.5 px-3.5 text-right">Available Balance</th>
                  <th className="py-2.5 px-3.5 text-right">Entry Price</th>
                  <th className="py-2.5 px-3.5 text-right">Live Price</th>
                  <th className="py-2.5 px-3.5 text-right">Current Value</th>
                  <th className="py-2.5 px-3.5 text-right">Live P&amp;L</th>
                  <th className="py-2.5 px-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                <tr className="hover:bg-[#030304]/70 transition-colors">
                  <td className="py-2.5 px-3.5 font-semibold text-[#f4f5f7]">
                    <div className="flex items-center gap-2">
                      <CryptoIcon symbol="USDT" size="sm" />
                      <span>USDT (Main Balance)</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3.5 text-right font-mono-tabular font-semibold text-[#10b981]">
                    {formatUsd(effectiveMainBalance)}
                  </td>
                  <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#a1a5b4]">$1.00</td>
                  <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#a1a5b4]">$1.00</td>
                  <td className="py-2.5 px-3.5 text-right font-mono-tabular font-semibold text-[#f4f5f7]">
                    ${formatUsd(effectiveMainBalance)}
                  </td>
                  <td className="py-2.5 px-3.5 text-right text-[#a1a5b4]">—</td>
                  <td className="py-2.5 px-3.5 text-right text-[#a1a5b4]">—</td>
                </tr>
                {holdings.map((h) => {
                  const m = markets.find((x) => x.base_asset === h.asset);
                  const liveP = m ? m.current_price : h.avg_entry_price;
                  const pDec = getPriceDecimals(liveP || h.avg_entry_price);
                  const qDec = getQtyDecimals(liveP || h.avg_entry_price);
                  const costBasis = Number((Number(h.quantity) * Number(h.avg_entry_price)).toFixed(2));
                  const currentVal = Number((Number(h.quantity) * liveP).toFixed(2));
                  const livePnl = Number((currentVal - costBasis).toFixed(2));
                  const pnlPct = costBasis > 0 ? (livePnl / costBasis) * 100 : 0;
                  const isBusyRow = closingId === `HOLDING:${h.asset}`;

                  return (
                    <tr key={h.asset} className="hover:bg-[#030304]/70 transition-colors">
                      <td className="py-2.5 px-3.5 font-semibold text-[#f4f5f7]">
                        <div className="flex items-center gap-2">
                          <CryptoIcon symbol={h.asset} size="sm" />
                          <span>{h.asset}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#f4f5f7]">
                        {h.quantity.toFixed(qDec)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono-tabular text-[#a1a5b4]">
                        ${formatUsd(h.avg_entry_price, pDec)}
                      </td>
                      <td
                        className={`py-2.5 px-3.5 text-right font-mono-tabular font-semibold ${
                          liveP >= h.avg_entry_price ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                        }`}
                      >
                        ${formatUsd(liveP, pDec)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono-tabular font-semibold text-[#f4f5f7]">
                        ${formatUsd(currentVal)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono-tabular">
                        <span className={livePnl >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                          {livePnl >= 0 ? `+$${formatUsd(livePnl)}` : `-$${formatUsd(Math.abs(livePnl))}`} (
                          {pnlPct >= 0 ? '+' : ''}
                          {pnlPct.toFixed(2)}%)
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-right">
                        <button
                          type="button"
                          disabled={isBusyRow}
                          onClick={() => handleCloseSpotHolding(h.asset)}
                          className={`w-[118px] truncate text-center px-3 py-1 text-white text-xs font-semibold font-mono-tabular rounded-lg transition-colors disabled:opacity-60 ${
                            livePnl >= 0
                              ? 'bg-[#10b981] hover:bg-[#10b981]'
                              : 'bg-[#ff3b3b] hover:bg-[#ff6b6b]'
                          }`}
                        >
                          {isBusyRow ? 'Closing...' : `Close ($${formatUsd(currentVal)})`}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </>
          )}
        </div>
      </div>

      {/* MOBILE FULL-SCREEN CANDLESTICK CHART OVERLAY (< 1024px) */}
      {mobileFullChartOpen && pair && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${pair.symbol} Candlestick Chart`}
          className="lg:hidden fixed inset-0 z-50 bg-[#000000] text-[#f4f5f7] flex flex-col overflow-hidden"
        >
          {/* Top AppBar (Binance Style) */}
          <header className="shrink-0 min-h-13 px-3 flex items-center justify-between bg-[#000000] border-b border-[#000000] pt-[env(safe-area-inset-top)]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Go back"
                onClick={() => setMobileFullChartOpen(false)}
                className="w-9 h-9 -ml-1 flex items-center justify-center text-[#f4f5f7] hover:text-[#ffb732] rounded-full"
              >
                <span className="material-symbols-outlined text-[22px]">arrow_back</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileFullChartOpen(false);
                  setMobilePairSheetOpen(true);
                }}
                className="flex items-center gap-1.5 text-[17px] leading-[22px] font-bold text-[#f4f5f7]"
              >
                <CryptoIcon symbol={pair.base_asset} size="sm" />
                <span>{pair.symbol}</span>
                <span className="material-symbols-outlined text-[18px] text-[#a1a5b4]">arrow_drop_down</span>
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Favorite"
                onClick={() => toggleFavorite(pair.symbol)}
                className="w-9 h-9 flex items-center justify-center text-[#a1a5b4] hover:text-[#ffb732] rounded-full transition-colors"
              >
                <span
                  className={`material-symbols-outlined text-[20px] ${isFavorite ? 'text-[#ffb732]' : ''}`}
                  style={isFavorite ? { fontVariationSettings: "'FILL' 1" } : undefined}
                >
                  star
                </span>
              </button>
              <button
                type="button"
                aria-label="Share Chart"
                onClick={() => sharePair(pair.symbol)}
                className="w-9 h-9 flex items-center justify-center text-[#a1a5b4] hover:text-[#f4f5f7] rounded-full transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">share</span>
              </button>
            </div>
          </header>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-3 pt-2.5 pb-24 space-y-2 select-none">
            {/* 1. Top Price Summary & 24h Stats Header (Binance Exact Layout) */}
            <section className="flex items-start justify-between gap-2 py-1.5 px-1">
              <div className="flex flex-col min-w-0">
                <span
                  className={`text-[28px] leading-[32px] font-bold tracking-[-0.02em] font-mono-tabular ${
                    pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {formatUsd(pair.current_price, priceDecimals)}
                </span>
                <div className="flex items-center gap-1.5 mt-1 text-[12px] leading-[16px] font-mono-tabular">
                  <span className="text-[#f4f5f7]">≈ ${formatUsd(pair.current_price, priceDecimals)}</span>
                  <span
                    className={`font-semibold ${
                      pair.change_24h_pct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {pair.change_24h_pct >= 0 ? '+' : ''}
                    {pair.change_24h_pct.toFixed(2)}%
                  </span>
                </div>
              </div>

              {/* 24h Compact Key Stats Grid */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-right shrink-0">
                <div className="flex flex-col">
                  <span className="text-[10px] text-[#a1a5b4]">24h High</span>
                  <span className="text-[11px] text-[#f4f5f7] font-medium font-mono-tabular">
                    {formatUsd(high24h, priceDecimals)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-[#a1a5b4]">24h Vol({pair.base_asset})</span>
                  <span className="text-[11px] text-[#f4f5f7] font-medium font-mono-tabular">
                    {formatCompactNumber(pair.current_price > 0 ? turnover24h / pair.current_price : 0)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-[#a1a5b4]">24h Low</span>
                  <span className="text-[11px] text-[#f4f5f7] font-medium font-mono-tabular">
                    {formatUsd(low24h, priceDecimals)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-[#a1a5b4]">24h Vol(USDT)</span>
                  <span className="text-[11px] text-[#f4f5f7] font-medium font-mono-tabular">
                    {formatCompactNumber(turnover24h)}
                  </span>
                </div>
              </div>
            </section>

            {/* 2. Binance Timeframe Interval Selection Bar */}
            <section className="flex items-center justify-between border-y border-[#000000] px-1 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setChartStyle(chartStyle === 'GRAPH' ? 'CANDLES' : 'GRAPH')}
                  className={`py-2 text-[12px] leading-[16px] relative transition-colors ${
                    chartStyle === 'GRAPH'
                      ? 'text-[#f4f5f7] font-bold'
                      : 'text-[#a1a5b4] hover:text-[#f4f5f7] font-medium'
                  }`}
                >
                  Line
                  {chartStyle === 'GRAPH' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#ffb732] rounded-full" />
                  )}
                </button>
                {(['15m', '30m', '1h', '2h', '1d', '7d'] as const).map((tf) => {
                  const active = timeframe === tf && chartStyle !== 'GRAPH';
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => {
                        setTimeframe(tf);
                        if (chartStyle === 'GRAPH') setChartStyle('CANDLES');
                      }}
                      className={`py-2 px-1 shrink-0 whitespace-nowrap text-[12px] leading-[16px] relative transition-colors ${
                        active
                          ? 'text-[#f4f5f7] font-bold'
                          : 'text-[#a1a5b4] hover:text-[#f4f5f7] font-medium'
                      }`}
                    >
                      {timeframeLabel(tf)}
                      {active && (
                        <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#ffb732] rounded-full" />
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 3. Dynamic Binance Candlestick Chart Stage & Indicators */}
            <section className="flex flex-col bg-[#000000] pt-1 relative overflow-hidden">
              <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] leading-[14px] mb-1 px-1 z-10 font-mono-tabular">
                {showMa && (
                  <>
                    <span className="text-[#ffb732]">
                      MA(7): <span className="tabular-nums">{activeMa7 ? formatUsd(activeMa7, priceDecimals) : '—'}</span>
                    </span>
                    <span className="text-[#E879F9]">
                      MA(25):{' '}
                      <span className="tabular-nums">{activeMa25 ? formatUsd(activeMa25, priceDecimals) : '—'}</span>
                    </span>
                  </>
                )}
                {showEma && (
                  <span className="text-[#ffb732]">
                    EMA(12):{' '}
                    <span className="tabular-nums">{activeEma12 ? formatUsd(activeEma12, priceDecimals) : '—'}</span>
                  </span>
                )}
                {showBoll && (
                  <span className="text-[#ffb732]">
                    BOLL(20,2)
                  </span>
                )}
              </div>

              {(() => {
                const sliceCount = 30;
                const startIdx = Math.max(0, candles.length - sliceCount);
                const slice = candles.slice(startIdx);
                const ma7Slice = indicators.ma7.slice(startIdx);
                const ma25Slice = indicators.ma25.slice(startIdx);
                const ema12Slice = indicators.ema12.slice(startIdx);
                const bollUpSlice = indicators.bollUpper.slice(startIdx);
                const bollMidSlice = indicators.bollMid.slice(startIdx);
                const bollLowSlice = indicators.bollLower.slice(startIdx);
                const rsiSlice = indicators.rsi.slice(startIdx);

                if (slice.length === 0) {
                  return (
                    <div className="w-full h-64 flex items-center justify-center text-xs text-[#a1a5b4]">
                      Loading market candles...
                    </div>
                  );
                }

                const highs = slice.map((c) => c.high);
                const lows = slice.map((c) => c.low);
                const maxP = Math.max(...highs);
                const minP = Math.min(...lows);
                const span = Math.max(maxP - minP, maxP * 0.002 || 1);
                const maxVol = Math.max(...slice.map((c) => c.vol || 1), 1);
                const maxIdx = highs.indexOf(maxP);
                const minIdx = lows.indexOf(minP);

                const W = 300;
                const H = 240;
                const padTop = 18;
                const padBottom = 18;
                const yFor = (val: number) => padTop + ((maxP - val) / span) * (H - padTop - padBottom);
                const stepX = W / Math.max(1, slice.length);
                const barW = Math.max(3, Math.min(8, stepX * 0.62));

                const buildPath = (arr: (number | null)[], yMapper = yFor) =>
                  arr
                    .map((v, idx) => {
                      if (v === null || !Number.isFinite(v)) return null;
                      const x = idx * stepX + stepX / 2;
                      const y = yMapper(v);
                      return `${idx === 0 || arr[idx - 1] === null ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                    })
                    .filter(Boolean)
                    .join(' ');

                const axisTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => maxP - r * span);
                const liveY = yFor(pair.current_price);
                const liveTopPx = Math.max(4, Math.min(234, (liveY / H) * 256 - 9));
                const latestRsi = rsiSlice[rsiSlice.length - 1];

                return (
                  <>
                    <div className="relative w-full h-64 flex">
                      <svg className="w-[82%] h-full overflow-visible" preserveAspectRatio="none" viewBox={`0 0 ${W} ${H}`}>
                        <line stroke="#0f0f0f" strokeDasharray="2,3" strokeWidth="0.8" x1="0" x2={W} y1="24" y2="24" />
                        <line stroke="#0f0f0f" strokeDasharray="2,3" strokeWidth="0.8" x1="0" x2={W} y1="80" y2="80" />
                        <line stroke="#0f0f0f" strokeDasharray="2,3" strokeWidth="0.8" x1="0" x2={W} y1="136" y2="136" />
                        <line stroke="#0f0f0f" strokeDasharray="2,3" strokeWidth="0.8" x1="0" x2={W} y1="192" y2="192" />

                        {showBoll && (
                          <>
                            <path d={buildPath(bollUpSlice)} fill="none" opacity="0.75" stroke="#F0B90B" strokeWidth="1" strokeDasharray="2 2" />
                            <path d={buildPath(bollMidSlice)} fill="none" opacity="0.75" stroke="#E879F9" strokeWidth="1" />
                            <path d={buildPath(bollLowSlice)} fill="none" opacity="0.75" stroke="#38BDF8" strokeWidth="1" strokeDasharray="2 2" />
                          </>
                        )}
                        {showMa && (
                          <>
                            <path d={buildPath(ma25Slice)} fill="none" opacity="0.9" stroke="#E879F9" strokeWidth="1.2" />
                            <path d={buildPath(ma7Slice)} fill="none" stroke="#F0B90B" strokeWidth="1.3" />
                          </>
                        )}
                        {showEma && (
                          <path d={buildPath(ema12Slice)} fill="none" opacity="0.85" stroke="#38BDF8" strokeWidth="1.2" />
                        )}

                        {chartStyle === 'GRAPH' ? (
                          <path
                            d={buildPath(slice.map((c) => c.close))}
                            fill="none"
                            stroke="#F0B90B"
                            strokeWidth="1.8"
                          />
                        ) : (
                          slice.map((c, idx) => {
                            const xCenter = idx * stepX + stepX / 2;
                            const isBull = c.close >= c.open;
                            const color = isBull ? '#0ECB81' : '#ff3b3b';
                            const yHigh = yFor(c.high);
                            const yLow = yFor(c.low);
                            const yOpen = yFor(c.open);
                            const yClose = yFor(c.close);
                            const bodyTop = Math.min(yOpen, yClose);
                            const bodyH = Math.max(1.8, Math.abs(yClose - yOpen));
                            return (
                              <g key={c.time || idx}>
                                <line stroke={color} strokeWidth="1.1" x1={xCenter} x2={xCenter} y1={yHigh} y2={yLow} />
                                <rect
                                  fill={chartStyle === 'HOLLOW' && isBull ? 'transparent' : color}
                                  stroke={color}
                                  strokeWidth={chartStyle === 'HOLLOW' && isBull ? '1.1' : '0'}
                                  height={bodyH}
                                  width={barW}
                                  x={xCenter - barW / 2}
                                  y={bodyTop}
                                />
                              </g>
                            );
                          })
                        )}

                        {/* High & Low Wick Callouts (Binance Style) */}
                        {maxIdx >= 0 && (
                          <text
                            x={Math.min(W - 42, Math.max(4, maxIdx * stepX + stepX / 2))}
                            y={Math.max(10, yFor(maxP) - 4)}
                            fill="#848E9C"
                            fontSize="8.5"
                            fontFamily="monospace"
                          >
                            {formatUsd(maxP, priceDecimals)}
                          </text>
                        )}
                        {minIdx >= 0 && (
                          <text
                            x={Math.min(W - 42, Math.max(4, minIdx * stepX + stepX / 2))}
                            y={Math.min(H - 4, yFor(minP) + 10)}
                            fill="#848E9C"
                            fontSize="8.5"
                            fontFamily="monospace"
                          >
                            {formatUsd(minP, priceDecimals)}
                          </text>
                        )}

                        <line
                          stroke={pair.change_24h_pct >= 0 ? '#0ECB81' : '#ff3b3b'}
                          strokeDasharray="2,2"
                          strokeWidth="1"
                          x1="0"
                          x2={W}
                          y1={liveY}
                          y2={liveY}
                        />
                      </svg>

                      {/* Right-side Price Axis & Current Price Tag */}
                      <div className="w-[18%] h-full flex flex-col justify-between pl-1.5 text-[10px] text-[#a1a5b4] relative select-none font-mono-tabular">
                        {axisTicks.map((tick, idx) => (
                          <span key={idx} className="tabular-nums truncate">
                            {formatUsd(tick, priceDecimals)}
                          </span>
                        ))}
                        <div
                          className={`absolute right-0 text-[10px] font-bold px-1 py-0.5 rounded-l shadow-sm tabular-nums text-[#000000] ${
                            pair.change_24h_pct >= 0 ? 'bg-[#10b981]' : 'bg-[#ff3b3b]'
                          }`}
                          style={{ top: `${liveTopPx}px` }}
                        >
                          {formatUsd(pair.current_price, priceDecimals)}
                        </div>
                      </div>
                    </div>

                    {/* Volume Indicator Sub-Chart */}
                    <div className="mt-2 pt-1.5 border-t border-[#000000]">
                      <div className="flex items-center gap-3 text-[10px] mb-1 text-[#a1a5b4] font-mono-tabular px-1">
                        <span>
                          Vol({pair.base_asset}):{' '}
                          <span className="text-[#f4f5f7]">
                            {formatCompactNumber(slice[slice.length - 1]?.vol || 0)}
                          </span>
                        </span>
                      </div>
                      <div className="w-[82%] h-12 flex items-end justify-between gap-0.5">
                        {slice.map((c, idx) => {
                          const isBull = c.close >= c.open;
                          const hPct = Math.max(10, Math.round(((c.vol || 1) / maxVol) * 100));
                          return (
                            <div
                              key={idx}
                              className={`flex-1 ${isBull ? 'bg-[#10b981]/80' : 'bg-[#ff3b3b]/80'}`}
                              style={{ height: `${hPct}%` }}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* RSI(14) Sub-Chart when toggled */}
                    {showRsi && (
                      <div className="mt-2 pt-1.5 border-t border-[#000000]">
                        <div className="flex items-center justify-between text-[10px] mb-1 px-1 font-mono-tabular">
                          <span className="text-[#E879F9]">
                            RSI(14): {latestRsi !== null && latestRsi !== undefined ? latestRsi.toFixed(2) : '—'}
                          </span>
                          <span className="text-[#a1a5b4]">70 / 30</span>
                        </div>
                        <svg className="w-[82%] h-12" viewBox={`0 0 ${W} 48`} preserveAspectRatio="none">
                          <line x1="0" x2={W} y1="14" y2="14" stroke="#0f0f0f" strokeDasharray="2 2" strokeWidth="0.8" />
                          <line x1="0" x2={W} y1="34" y2="34" stroke="#0f0f0f" strokeDasharray="2 2" strokeWidth="0.8" />
                          <path
                            d={buildPath(rsiSlice, (val) => 44 - (Math.max(0, Math.min(100, val)) / 100) * 40)}
                            fill="none"
                            stroke="#E879F9"
                            strokeWidth="1.4"
                          />
                        </svg>
                      </div>
                    )}

                    {/* Time Axis Row */}
                    <div className="flex items-center justify-between w-[82%] mt-2 pt-1.5 border-t border-[#000000] text-[#a1a5b4] text-[10px] tabular-nums font-mono-tabular">
                      {[0, 0.25, 0.5, 0.75, 1].map((r, idx) => {
                        const c = slice[Math.min(slice.length - 1, Math.floor(r * (slice.length - 1)))];
                        const lbl = c?.time
                          ? TIMEFRAME_MS[timeframe] >= TIMEFRAME_MS['1d']
                            ? new Date(c.time).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' })
                            : new Date(c.time).toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                                hour12: false,
                              })
                          : '';
                        return <span key={idx}>{lbl}</span>;
                      })}
                    </div>

                  </>
                );
              })()}
            </section>

            {/* 4. Binance Technical Indicators Selector Strip */}
            <section className="flex items-center gap-2 px-2 py-1.5 overflow-x-auto no-scrollbar border-y border-[#000000] bg-[#000000]">
              <button
                type="button"
                onClick={() => setShowMa((v) => !v)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  showMa ? 'text-[#ffb732] bg-[#000000]' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                MA
              </button>
              <button
                type="button"
                onClick={() => setShowEma((v) => !v)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  showEma ? 'text-[#ffb732] bg-[#000000]' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                EMA
              </button>
              <button
                type="button"
                onClick={() => setShowBoll((v) => !v)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  showBoll ? 'text-[#ffb732] bg-[#000000]' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                BOLL
              </button>
              <button
                type="button"
                onClick={() => setShowRsi((v) => !v)}
                className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                  showRsi ? 'text-[#ffb732] bg-[#000000]' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                RSI
              </button>
            </section>

            {/* 5. Order Book & Sentiment Peek Module */}
            <section className="flex flex-col bg-[#000000] rounded-xl p-3.5 shadow-sm">
              <div className="flex items-center justify-between pb-2">
                <div className="flex items-center gap-4">
                  {(
                    [
                      { key: 'BOOK', label: 'Order Book' },
                      { key: 'TRADES', label: 'Trades' },
                      { key: 'INFO', label: 'Coin Info' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setMobChartPeekTab(t.key)}
                      className={`text-[16px] leading-[22px] font-semibold pb-0.5 transition-colors ${
                        mobChartPeekTab === t.key
                          ? 'text-on-surface border-b-2 border-primary'
                          : 'text-on-surface-variant hover:text-on-surface'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] text-on-surface-variant font-mono-tabular">
                  {(Math.pow(10, -priceDecimals) * priceStepMultiplier).toFixed(priceDecimals)}
                </span>
              </div>

              {mobChartPeekTab === 'BOOK' && (
                <>
                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="flex flex-col gap-1.5 text-[11px] font-mono-tabular">
                      <div className="flex justify-between text-on-surface-variant font-medium">
                        <span>Bid (USDT)</span>
                        <span>Qty</span>
                      </div>
                      {orderBook.bids.slice(0, 4).map((b, idx) => (
                        <div key={idx} className="relative flex justify-between py-0.5 overflow-hidden rounded px-1">
                          <div
                            className="absolute inset-y-0 left-0 bg-secondary/15 rounded-r"
                            style={{ width: `${b.depthPct}%` }}
                          />
                          <span className="relative text-secondary font-semibold tabular-nums">
                            {formatUsd(b.price, priceDecimals)}
                          </span>
                          <span className="relative text-on-surface tabular-nums">
                            {b.qty.toFixed(Math.min(3, qtyDecimals))}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-col gap-1.5 text-[11px] font-mono-tabular">
                      <div className="flex justify-between text-on-surface-variant font-medium">
                        <span>Ask (USDT)</span>
                        <span>Qty</span>
                      </div>
                      {orderBook.asks.slice(-4).reverse().map((a, idx) => (
                        <div key={idx} className="relative flex justify-between py-0.5 overflow-hidden rounded px-1">
                          <div
                            className="absolute inset-y-0 right-0 bg-error/15 rounded-l"
                            style={{ width: `${a.depthPct}%` }}
                          />
                          <span className="relative text-error font-semibold tabular-nums">
                            {formatUsd(a.price, priceDecimals)}
                          </span>
                          <span className="relative text-on-surface tabular-nums">
                            {a.qty.toFixed(Math.min(3, qtyDecimals))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 mt-3 pt-2">
                    <div className="flex justify-between text-[11px] font-mono-tabular">
                      <span className="text-secondary font-semibold">Buy {orderBook.bidRatio}%</span>
                      <span className="text-error font-semibold">{orderBook.askRatio}% Sell</span>
                    </div>
                    <div className="w-full h-1.5 bg-surface-variant rounded-full overflow-hidden flex">
                      <div className="h-full bg-secondary transition-all duration-300" style={{ width: `${orderBook.bidRatio}%` }} />
                      <div className="h-full bg-error transition-all duration-300" style={{ width: `${orderBook.askRatio}%` }} />
                    </div>
                  </div>
                </>
              )}

              {mobChartPeekTab === 'TRADES' && (
                <div className="pt-2 space-y-1.5 text-xs font-mono-tabular">
                  {recentTrades.slice(0, 6).map((tr) => (
                    <div key={tr.id} className="flex items-center justify-between py-1">
                      <span className={tr.isBuy ? 'text-secondary font-semibold' : 'text-error font-semibold'}>
                        {formatUsd(tr.price, priceDecimals)}
                      </span>
                      <span className="text-on-surface">{tr.qty.toFixed(Math.min(4, qtyDecimals))}</span>
                      <span className="text-on-surface-variant">{tr.timeStr}</span>
                    </div>
                  ))}
                </div>
              )}

              {mobChartPeekTab === 'INFO' && (
                <div className="pt-2 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Asset Name</span>
                    <span className="text-on-surface font-semibold">{pair.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Spread</span>
                    <span className="text-primary font-mono-tabular">
                      {(pair.spread_bps / 100).toFixed(2)}% ({pair.spread_bps} bps)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">24h Turnover</span>
                    <span className="text-on-surface font-mono-tabular">${formatUsd(turnover24h, 0)}</span>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* 6. Fixed Floating Bottom Quick-Action Execution Bar (Binance Style) */}
          <aside className="fixed bottom-0 left-0 right-0 z-50 bg-[#000000]/95 backdrop-blur-lg border-t border-[#000000] px-3 py-2.5 pb-safe">
            <div className="flex items-center gap-2.5 max-w-lg mx-auto">
              <div className="flex-1 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSide('BUY');
                    setMobileFullChartOpen(false);
                  }}
                  className="h-10 flex items-center justify-center gap-1 rounded-md bg-[#10b981] text-[#000000] text-[14px] font-bold active:scale-[0.98] transition-transform"
                >
                  <span>Buy</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSide('SELL');
                    setMobileFullChartOpen(false);
                  }}
                  className="h-10 flex items-center justify-center gap-1 rounded-md bg-[#ff3b3b] text-white text-[14px] font-bold active:scale-[0.98] transition-transform"
                >
                  <span>Sell</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* MOBILE MARKETS FULLSCREEN OVERLAY (< 1024px) */}
      {mobilePairSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Markets"
          className="lg:hidden fixed inset-0 z-50 bg-surface text-on-surface flex flex-col overflow-hidden"
        >
          {/* TopAppBar + Filters */}
          <header className="shrink-0 bg-surface pt-[env(safe-area-inset-top)]">
            <div className="flex justify-between items-center w-full px-4 h-14">
              <button
                type="button"
                aria-label="Back"
                onClick={() => setMobilePairSheetOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-high hover:text-on-surface active:scale-95 transition-all duration-150"
              >
                <span className="material-symbols-outlined text-[22px]">arrow_back</span>
              </button>
              <h2 className="text-[18px] leading-[24px] font-bold text-on-surface tracking-tight">Markets</h2>
              <button
                type="button"
                aria-label="Close Markets"
                onClick={() => setMobilePairSheetOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-high hover:text-on-surface active:scale-95 transition-all duration-150"
              >
                <span className="material-symbols-outlined text-[22px]">close</span>
              </button>
            </div>

            {/* 1. Top Search Bar */}
            <div className="px-4 pb-3 flex items-center gap-3">
              <div className="relative flex-1">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant text-[18px] pointer-events-none">
                  search
                </span>
                <input
                  type="text"
                  value={pairSearch}
                  onChange={(e) => setPairSearch(e.target.value)}
                  placeholder="Search Coin Pairs"
                  className="w-full h-10 pl-9 pr-4 rounded-full bg-surface-high border border-[#262d3f]-variant/40 text-on-surface placeholder:text-on-surface-variant text-[14px] leading-[20px] focus:outline-none focus:border-primary-container transition-colors"
                />
              </div>
              <button
                type="button"
                aria-label="Favorites Filter"
                onClick={() => setMobileFavoritesOnly((prev) => !prev)}
                className={`w-10 h-10 shrink-0 rounded-full bg-surface-high border border-[#262d3f]-variant/40 flex items-center justify-center active:scale-95 transition-all ${
                  mobileFavoritesOnly
                    ? 'text-primary-container border-primary-container/60'
                    : 'text-on-surface-variant hover:text-primary-container'
                }`}
              >
                <span
                  className="material-symbols-outlined text-[20px]"
                  style={mobileFavoritesOnly ? { fontVariationSettings: "'FILL' 1" } : undefined}
                >
                  star
                </span>
              </button>
            </div>

            {/* 2. Sub-filter Pills */}
            <div className="px-4 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar bg-surface">
              {(['All', 'USDT', 'BTC', 'BNB', 'Meme', 'AI', 'Layer 1'] as const).map((pill) => {
                const active = mobileMarketPill === pill;
                return (
                  <button
                    key={pill}
                    type="button"
                    onClick={() => setMobileMarketPill(pill)}
                    className={`h-7 px-3 rounded-full text-[12px] leading-[16px] font-medium whitespace-nowrap border transition-all ${
                      active
                        ? 'bg-surface-high text-primary-container border-primary-container'
                        : 'bg-surface-low text-on-surface-variant border-[#262d3f]-variant/30 hover:text-on-surface'
                    }`}
                  >
                    {pill}
                  </button>
                );
              })}
            </div>

            {/* 3. Market List Header */}
            <div className="px-4 py-2 grid grid-cols-12 items-center bg-surface-lowest/60 border-y border-[#262d3f]-variant/20">
              {(
                [
                  { key: 'vol', label: 'Name / Vol', col: 'col-span-5 justify-start text-left' },
                  { key: 'price', label: 'Last Price', col: 'col-span-4 justify-end text-right' },
                  { key: 'chg', label: '24h chg%', col: 'col-span-3 justify-end text-right' },
                ] as const
              ).map((col) => (
                <button
                  key={col.key}
                  type="button"
                  onClick={() => {
                    if (mobileMarketSortKey === col.key) {
                      setMobileMarketSortAsc((prev) => !prev);
                    } else {
                      setMobileMarketSortKey(col.key);
                      setMobileMarketSortAsc(false);
                    }
                  }}
                  className={`${col.col} flex items-center gap-1 text-[11px] leading-[14px] font-medium transition-colors ${
                    mobileMarketSortKey === col.key ? 'text-primary-container' : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span>{col.label}</span>
                  <span className="material-symbols-outlined text-[14px] leading-none">unfold_more</span>
                </button>
              ))}
            </div>
          </header>

          {/* 4. Crypto Pair Rows */}
          <div className="flex-1 overflow-y-auto divide-y divide-outline-variant/15 pb-6">
            {(() => {
              const q = pairSearch.trim().toLowerCase();
              const memeSet = new Set(['DOGE', 'SHIB', 'PEPE', 'FLOKI', 'BONK', 'WIF']);
              const aiSet = new Set(['FET', 'RNDR', 'RENDER', 'TAO', 'AGIX', 'WLD', 'NEAR']);

              let list = markets.filter((m) => {
                if (mobileFavoritesOnly && !favoriteSymbols.includes(m.symbol)) return false;
                if (q) {
                  const hay = `${m.symbol} ${m.base_asset} ${m.name}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                if (mobileMarketPill !== 'All') {
                  if (mobileMarketPill === 'USDT' && !m.symbol.endsWith('/USDT')) return false;
                  if (mobileMarketPill === 'BTC' && m.base_asset !== 'BTC' && !m.symbol.endsWith('/BTC')) return false;
                  if (mobileMarketPill === 'BNB' && m.base_asset !== 'BNB' && !m.symbol.endsWith('/BNB')) return false;
                  if (mobileMarketPill === 'Meme' && !memeSet.has(m.base_asset)) return false;
                  if (mobileMarketPill === 'AI' && !aiSet.has(m.base_asset)) return false;
                  if (mobileMarketPill === 'Layer 1' && (memeSet.has(m.base_asset) || aiSet.has(m.base_asset))) {
                    return false;
                  }
                }
                return true;
              });

              if (mobileMarketSortKey) {
                list = [...list].sort((a, b) => {
                  const valA =
                    mobileMarketSortKey === 'vol'
                      ? Number(a.turnover_24h || 0)
                      : mobileMarketSortKey === 'price'
                        ? Number(a.current_price || 0)
                        : Number(a.change_24h_pct || 0);
                  const valB =
                    mobileMarketSortKey === 'vol'
                      ? Number(b.turnover_24h || 0)
                      : mobileMarketSortKey === 'price'
                        ? Number(b.current_price || 0)
                        : Number(b.change_24h_pct || 0);
                  return mobileMarketSortAsc ? valA - valB : valB - valA;
                });
              }

              if (list.length === 0) {
                return (
                  <div className="py-12 text-center text-[14px] text-on-surface-variant">
                    No matching coin pairs found.
                  </div>
                );
              }

              return list.map((m) => {
                const mDec = getPriceDecimals(m.current_price);
                const isPos = m.change_24h_pct >= 0;
                const [baseSym, quoteSym = 'USDT'] = m.symbol.split('/');
                const isSelected = m.symbol === pair?.symbol;

                return (
                  <button
                    key={`m-pair-${m.symbol}`}
                    type="button"
                    onClick={() => {
                      setSelectedSymbol(m.symbol);
                      setMobilePairSheetOpen(false);
                    }}
                    className={`w-full px-4 min-h-[64px] py-2.5 grid grid-cols-12 items-center text-left hover:bg-surface-low active:bg-surface-container transition-colors ${
                      isSelected ? 'bg-surface-container/60' : ''
                    }`}
                  >
                    <div className="col-span-5 flex items-center gap-2.5 min-w-0">
                      <CryptoIcon symbol={m.base_asset} size="md" />
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-baseline gap-1">
                          <span className="text-[16px] leading-[22px] font-semibold text-on-surface">{baseSym}</span>
                          <span className="text-[12px] leading-[16px] text-on-surface-variant">/ {quoteSym}</span>
                        </div>
                        <span className="text-[12px] leading-[16px] text-on-surface-variant tabular-nums font-mono-tabular truncate">
                          {m.name ? `${m.name} · ` : ''}Vol {formatCompactNumber(Number(m.turnover_24h || 0))}
                        </span>
                      </div>
                    </div>

                    <div className="col-span-4 flex flex-col items-end text-right">
                      <span
                        className={`text-[16px] leading-[22px] font-semibold tabular-nums font-mono-tabular ${
                          isPos ? 'text-secondary' : 'text-tertiary'
                        }`}
                      >
                        {formatUsd(m.current_price, mDec)}
                      </span>
                      <span className="text-[12px] leading-[16px] text-on-surface-variant tabular-nums font-mono-tabular">
                        ${formatUsd(m.current_price, mDec)}
                      </span>
                    </div>

                    <div className="col-span-3 flex justify-end">
                      <span
                        className={`inline-flex items-center justify-center min-w-[72px] h-8 px-2.5 rounded-lg text-[12px] leading-[16px] font-medium tabular-nums font-mono-tabular ${
                          isPos ? 'bg-secondary-container/20 text-secondary' : 'bg-tertiary-container/20 text-tertiary'
                        }`}
                      >
                        {isPos ? '+' : ''}
                        {m.change_24h_pct.toFixed(2)}%
                      </span>
                    </div>
                  </button>
                );
              });
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
