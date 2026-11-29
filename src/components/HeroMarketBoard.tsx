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

const formatCompactTurnover = (value: number | undefined): string => {
  const num = Number(value || 0);
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  return `$${formatUsd(num)}`;
};

export const HeroMarketBoard: React.FC<HeroMarketBoardProps> = ({
  markets,
  selectedSymbol,
  onSelectSymbol,
  onTradeClick,
}) => {
  const uid = useId().replace(/:/g, '');
  const historyRef = useRef<Record<string, number[]>>({});

  const boardPairs = useMemo(() => {
    const featured = FEATURED_SYMBOLS.map((sym) => markets.find((m) => m.symbol === sym)).filter(
      (m): m is MarketPair => Boolean(m)
    );
    return featured.length > 0 ? featured : markets.slice(0, 4);
  }, [markets]);

  const activePair = useMemo(() => {
    return (
      markets.find((m) => m.symbol === selectedSymbol) ||
      boardPairs.find((m) => m.symbol === selectedSymbol) ||
      boardPairs[0]
    );
  }, [markets, boardPairs, selectedSymbol]);

  // Accumulate only real ticks delivered by the live feed — nothing is synthesized.
  useEffect(() => {
    for (const pair of boardPairs) {
      const price = Number(pair.current_price);
      if (!Number.isFinite(price) || price <= 0) continue;
      if (Array.isArray(pair.history) && pair.history.length >= 2) {
        historyRef.current[pair.symbol] = pair.history
          .slice(-28)
          .map((pt) => Number(pt.price))
          .filter((val) => Number.isFinite(val) && val > 0);
        continue;
      }
      const prev = historyRef.current[pair.symbol] || [];
      if (prev.length === 0 || prev[prev.length - 1] !== price) {
        historyRef.current[pair.symbol] = [...prev.slice(-27), price];
      }
    }
  }, [boardPairs]);

  const series = useMemo(() => {
    if (!activePair) return [];
    if (Array.isArray(activePair.history) && activePair.history.length >= 2) {
      return [...activePair.history.slice(-28).map((pt) => Number(pt.price)), Number(activePair.current_price)].filter(
        (val) => Number.isFinite(val) && val > 0
      );
    }
    const ticks = historyRef.current[activePair.symbol] || [];
    const price = Number(activePair.current_price);
    if (ticks.length >= 2) {
      return [...ticks.slice(0, -1), price];
    }
    return Number.isFinite(price) && price > 0 ? [price, price] : [];
  }, [activePair]);

  const chartGeometry = useMemo(() => {
    const width = 460;
    const height = 104;
    const padTop = 10;
    const padBottom = 8;
    if (series.length < 2) return { width, height, linePath: '', areaPath: '' };
    const min = Math.min(...series);
    const max = Math.max(...series);
    const reference = Number(activePair?.current_price) || max;
    const range = Math.max(max - min, reference * 0.0025);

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
  }, [series, activePair?.current_price]);

  const watchlistPairs = useMemo(() => {
    if (!activePair) return [];
    return boardPairs.filter((p) => p.symbol !== activePair.symbol).slice(0, 3);
  }, [boardPairs, activePair?.symbol]);

  if (!activePair) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#0D131F]/95 p-5 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)] space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-100">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
            <span>Market board</span>
          </div>
          <span className="text-xs font-medium text-slate-500">Connecting</span>
        </div>
        <div className="space-y-3" aria-hidden="true">
          <div className="h-5 w-32 rounded bg-white/[0.06]" />
          <div className="h-28 rounded-xl bg-white/[0.04]" />
          <div className="h-12 rounded-xl bg-white/[0.04]" />
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          Waiting for the live exchange feed. Live prices appear here the moment the market stream connects.
        </p>
      </div>
    );
  }

  const dec = getPriceDecimals(activePair.current_price);
  const changePct = Number(activePair.change_24h_pct || 0);
  const isUp = changePct >= 0;
  const strokeColor = isUp ? '#10B981' : '#F43F5E';
  const fillGradId = `market-board-fill-${uid}`;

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
        <span className="truncate">Live prices streamed over WebSocket · refreshed continuously</span>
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
