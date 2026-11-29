import React, { useEffect, useId, useMemo, useRef } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { formatUsd, getPriceDecimals } from '../lib/api';
import type { MarketPair } from '../types';
import { CryptoIcon } from './CryptoIcon';

interface HeroMarketBoardProps {
  markets: MarketPair[];
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  onTradeClick: () => void;
}

const FEATURED_SYMBOLS = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT'] as const;

const FALLBACK_PAIRS: MarketPair[] = [
  {
    symbol: 'BTC/USDT',
    base_asset: 'BTC',
    name: 'Bitcoin',
    current_price: 60441.72,
    bid: 60411.5,
    ask: 60471.94,
    spread_bps: 10,
    target_price: null,
    volatility_pct: 0.6,
    auto_drift: 1,
    change_24h_pct: 1.85,
    high_24h: 61000,
    low_24h: 58237,
    turnover_24h: 887_410_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
  {
    symbol: 'ETH/USDT',
    base_asset: 'ETH',
    name: 'Ethereum',
    current_price: 1669.89,
    bid: 1669.05,
    ask: 1670.72,
    spread_bps: 10,
    target_price: null,
    volatility_pct: 0.65,
    auto_drift: 1,
    change_24h_pct: 1.5,
    high_24h: 1702,
    low_24h: 1618,
    turnover_24h: 412_800_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
  {
    symbol: 'SOL/USDT',
    base_asset: 'SOL',
    name: 'Solana',
    current_price: 72.28,
    bid: 72.23,
    ask: 72.32,
    spread_bps: 12,
    target_price: null,
    volatility_pct: 0.85,
    auto_drift: 1,
    change_24h_pct: 2.6,
    high_24h: 74.1,
    low_24h: 69.8,
    turnover_24h: 198_500_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
  {
    symbol: 'BNB/USDT',
    base_asset: 'BNB',
    name: 'BNB Chain',
    current_price: 558.65,
    bid: 558.37,
    ask: 558.93,
    spread_bps: 10,
    target_price: null,
    volatility_pct: 0.55,
    auto_drift: 1,
    change_24h_pct: 1.39,
    high_24h: 566.4,
    low_24h: 547.2,
    turnover_24h: 146_300_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
];

const formatCompactTurnover = (value: number | undefined): string => {
  const num = Number(value || 0);
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  return `$${formatUsd(num)}`;
};

function seedSeries(pair: MarketPair): number[] {
  if (Array.isArray(pair.history) && pair.history.length >= 6) {
    return pair.history.slice(-28).map((pt) => Number(pt.price || pair.current_price));
  }
  const price = Number(pair.current_price || 1);
  const low = Number(pair.low_24h || price * 0.96);
  const high = Number(pair.high_24h || price * 1.03);
  const span = Math.max(high - low, price * 0.018);
  const chg = Number(pair.change_24h_pct || 0);
  const sign = chg >= 0 ? 1 : -1;
  const seedHash = pair.symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  const count = 28;
  const points: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const waveA = Math.sin(t * Math.PI * 5.2 + seedHash * 0.13) * 0.22;
    const waveB = Math.cos(t * Math.PI * 11.4 + seedHash * 0.29) * 0.12;
    const waveC = Math.sin(t * Math.PI * 19.0 + seedHash * 0.07) * 0.07;
    const trend = (t - 0.5) * 0.42 * sign;
    const offset = (waveA + waveB + waveC + trend) * span * 0.65;
    points.push(Math.max(price * 0.85, price + offset));
  }
  points[points.length - 1] = price;
  return points;
}

export const HeroMarketBoard: React.FC<HeroMarketBoardProps> = ({
  markets,
  selectedSymbol,
  onSelectSymbol,
  onTradeClick,
}) => {
  const uid = useId().replace(/:/g, '');
  const historyRef = useRef<Record<string, number[]>>({});

  const boardPairs = useMemo(() => {
    return FEATURED_SYMBOLS.map((sym, idx) => {
      return markets.find((m) => m.symbol === sym) || FALLBACK_PAIRS[idx];
    });
  }, [markets]);

  const activePair = useMemo(() => {
    return (
      markets.find((m) => m.symbol === selectedSymbol) ||
      boardPairs.find((m) => m.symbol === selectedSymbol) ||
      boardPairs[0]
    );
  }, [markets, boardPairs, selectedSymbol]);

  useEffect(() => {
    for (const pair of boardPairs) {
      if (Array.isArray(pair.history) && pair.history.length >= 6) {
        historyRef.current[pair.symbol] = pair.history.slice(-28).map((pt) => Number(pt.price || pair.current_price));
        continue;
      }
      const prev = historyRef.current[pair.symbol];
      if (!prev || prev.length === 0) {
        historyRef.current[pair.symbol] = seedSeries(pair);
      } else {
        const last = prev[prev.length - 1];
        if (Math.abs(last - pair.current_price) > 0) {
          historyRef.current[pair.symbol] = [...prev.slice(-29), pair.current_price];
        }
      }
    }
  }, [boardPairs]);

  const series = useMemo(() => {
    if (Array.isArray(activePair.history) && activePair.history.length >= 6) {
      return [...activePair.history.slice(-28).map((pt) => Number(pt.price || activePair.current_price)), activePair.current_price];
    }
    const existing = historyRef.current[activePair.symbol];
    if (existing && existing.length >= 2) {
      return [...existing.slice(0, -1), activePair.current_price];
    }
    return seedSeries(activePair);
  }, [activePair]);

  const chartGeometry = useMemo(() => {
    const width = 460;
    const height = 104;
    const padTop = 10;
    const padBottom = 8;
    const min = Math.min(...series);
    const max = Math.max(...series);
    const range = Math.max(max - min, activePair.current_price * 0.0025);

    const coords = series.map((val, idx) => {
      const x = (idx / Math.max(series.length - 1, 1)) * width;
      const y = height - padBottom - ((val - min) / range) * (height - padTop - padBottom);
      return { x, y };
    });

    const linePath = coords
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

    return { width, height, linePath, areaPath };
  }, [series, activePair.current_price]);

  const dec = getPriceDecimals(activePair.current_price);
  const changePct = Number(activePair.change_24h_pct || 0);
  const isUp = changePct >= 0;
  const strokeColor = isUp ? '#10B981' : '#F43F5E';
  const fillGradId = `market-board-fill-${uid}`;

  const watchlistPairs = useMemo(() => {
    const others = boardPairs.filter((p) => p.symbol !== activePair.symbol);
    return others.slice(0, 3);
  }, [boardPairs, activePair.symbol]);

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0D131F]/95 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)] space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-100">
          <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
          <span>Market board</span>
        </div>
        <a
          href="#markets"
          className="text-xs font-medium text-slate-400 hover:text-white transition-colors"
        >
          All markets
        </a>
      </div>

      {/* Coin Switcher Tabs */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {boardPairs.map((pair) => {
          const isSelected = pair.symbol === activePair.symbol;
          return (
            <button
              key={pair.symbol}
              type="button"
              onClick={() => onSelectSymbol(pair.symbol)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                isSelected
                  ? 'bg-[#172136] border border-white/15 text-white'
                  : 'bg-transparent border border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
              }`}
            >
              <CryptoIcon symbol={pair.symbol} size="xs" />
              <span>{pair.base_asset}</span>
            </button>
          );
        })}
      </div>

      {/* Active Coin Price Header */}
      <div className="flex items-center justify-between gap-4 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <CryptoIcon symbol={activePair.symbol} size="lg" />
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-bold text-white whitespace-nowrap">
              {activePair.base_asset}
              <span className="font-medium text-slate-400">/USDT</span>
            </div>
            <div className="text-xs text-slate-400 truncate">{activePair.name}</div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="text-2xl sm:text-[28px] font-bold font-mono-tabular text-white leading-tight tracking-tight">
            ${formatUsd(activePair.current_price, dec)}
          </div>
          <div
            className={`inline-flex items-center justify-end gap-1 text-xs font-semibold font-mono-tabular mt-0.5 ${
              isUp ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {isUp ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
            <span>
              {isUp ? '+' : ''}
              {changePct.toFixed(2)}% 24h
            </span>
          </div>
        </div>
      </div>

      {/* Live Smooth Sparkline */}
      <div className="relative pt-1">
        <svg
          viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
          className="w-full h-28 block overflow-visible"
          aria-label={`${activePair.symbol} live price trajectory`}
        >
          <defs>
            <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
              <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={chartGeometry.areaPath} fill={`url(#${fillGradId})`} />
          <path
            d={chartGeometry.linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1="0"
            y1={chartGeometry.height}
            x2={chartGeometry.width}
            y2={chartGeometry.height}
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />
        </svg>
      </div>

      {/* 3-Cell Range Strip */}
      <div className="rounded-xl border border-white/10 bg-[#080C15]/90 grid grid-cols-3 divide-x divide-white/10">
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">24H HIGH</div>
          <div className="text-xs sm:text-sm font-semibold font-mono-tabular text-slate-100 mt-0.5">
            ${formatUsd(activePair.high_24h || activePair.current_price, dec)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">24H LOW</div>
          <div className="text-xs sm:text-sm font-semibold font-mono-tabular text-slate-100 mt-0.5">
            ${formatUsd(activePair.low_24h || activePair.current_price, dec)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">TURNOVER</div>
          <div className="text-xs sm:text-sm font-semibold font-mono-tabular text-slate-100 mt-0.5">
            {formatCompactTurnover(activePair.turnover_24h)}
          </div>
        </div>
      </div>

      {/* Mini Watchlist Rows */}
      <div className="divide-y divide-white/[0.06]">
        {watchlistPairs.map((pair) => {
          const pDec = getPriceDecimals(pair.current_price);
          const chg = Number(pair.change_24h_pct || 0);
          const up = chg >= 0;
          return (
            <button
              key={pair.symbol}
              type="button"
              onClick={() => onSelectSymbol(pair.symbol)}
              className="w-full py-2.5 px-2 -mx-2 flex items-center justify-between gap-3 rounded-lg hover:bg-white/[0.03] transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CryptoIcon symbol={pair.symbol} size="sm" />
                <span className="text-xs sm:text-sm font-medium text-slate-200 whitespace-nowrap">
                  {pair.symbol}
                </span>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <span className="text-xs sm:text-sm font-semibold font-mono-tabular text-slate-100">
                  ${formatUsd(pair.current_price, pDec)}
                </span>
                <span
                  className={`text-xs font-semibold font-mono-tabular min-w-[54px] text-right ${
                    up ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {up ? '+' : ''}
                  {chg.toFixed(2)}%
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Footer Note */}
      <div className="pt-1 flex items-center justify-between gap-3 text-[11px] text-slate-400 border-t border-white/[0.06]">
        <span className="truncate">Indicative prices streamed over WebSocket · refreshed continuously</span>
        <button
          type="button"
          onClick={onTradeClick}
          className="text-xs font-semibold text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Trade →
        </button>
      </div>
    </div>
  );
};
