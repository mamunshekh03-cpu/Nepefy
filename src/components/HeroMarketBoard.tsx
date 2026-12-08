import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, TrendingDown, TrendingUp } from 'lucide-react';
import { formatUsd, getPriceDecimals } from '../lib/api';
import type { MarketPair } from '../types';
import { CryptoIcon } from './CryptoIcon';
import { LiveCoinTicker } from './LiveCoinTicker';

interface HeroMarketBoardProps {
  markets: MarketPair[];
  marketFeedLive: boolean;
  selectedSymbol: string;
  onSelectSymbol: (symbol: string) => void;
  onTradeClick: () => void;
  /** Market page: show every coin pair with search + sort instead of only the featured 4. */
  showAllCoins?: boolean;
}

type MarketSort = 'DEFAULT' | 'GAINERS' | 'LOSERS' | 'VOLUME';

const MARKET_SORTS: { key: MarketSort; label: string }[] = [
  { key: 'DEFAULT', label: 'All' },
  { key: 'GAINERS', label: 'Gainers' },
  { key: 'LOSERS', label: 'Losers' },
  { key: 'VOLUME', label: 'Volume' },
];

const FEATURED_SYMBOLS = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT'] as const;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const formatCompactTurnover = (value: number | undefined): string => {
  const num = Number(value || 0);
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  return `$${formatUsd(num)}`;
};

export const HeroMarketBoard: React.FC<HeroMarketBoardProps> = ({
  markets,
  marketFeedLive,
  selectedSymbol,
  onSelectSymbol,
  onTradeClick,
  showAllCoins = false,
}) => {
  const uid = useId().replace(/:/g, '');
  const historyRef = useRef<Record<string, number[]>>({});
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [marketQuery, setMarketQuery] = useState('');
  const [marketSort, setMarketSort] = useState<MarketSort>('DEFAULT');

  const boardPairs = useMemo(() => {
    if (showAllCoins) return markets;
    const featured = FEATURED_SYMBOLS.map((sym) => markets.find((m) => m.symbol === sym)).filter(
      (m): m is MarketPair => Boolean(m)
    );
    return featured.length > 0 ? featured : markets.slice(0, 4);
  }, [markets, showAllCoins]);

  const filteredAllCoins = useMemo(() => {
    const q = marketQuery.trim().toLowerCase();
    let list = markets.filter((pair) => {
      if (!q) return true;
      return (
        pair.symbol.toLowerCase().includes(q) ||
        pair.base_asset.toLowerCase().includes(q) ||
        pair.name.toLowerCase().includes(q)
      );
    });
    if (marketSort === 'GAINERS') {
      list = [...list].sort((a, b) => Number(b.change_24h_pct || 0) - Number(a.change_24h_pct || 0));
    } else if (marketSort === 'LOSERS') {
      list = [...list].sort((a, b) => Number(a.change_24h_pct || 0) - Number(b.change_24h_pct || 0));
    } else if (marketSort === 'VOLUME') {
      list = [...list].sort((a, b) => Number(b.turnover_24h || 0) - Number(a.turnover_24h || 0));
    }
    return list;
  }, [markets, marketQuery, marketSort]);

  const activePair = useMemo(() => {
    return (
      markets.find((m) => m.symbol === selectedSymbol) ||
      boardPairs.find((m) => m.symbol === selectedSymbol) ||
      boardPairs[0]
    );
  }, [markets, boardPairs, selectedSymbol]);

  useEffect(() => {
    setHoverIndex(null);
  }, [activePair?.symbol]);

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
    const height = showAllCoins ? 144 : 80;
    const padTop = 10;
    const padBottom = 8;
    const plotHeight = height - padTop - padBottom;
    if (series.length < 2) {
      return {
        width,
        height,
        padTop,
        padBottom,
        linePath: '',
        areaPath: '',
        coords: [],
        gridRows: [],
        verticalGrid: [],
      };
    }

    const rawMin = Math.min(...series);
    const rawMax = Math.max(...series);
    const reference = Number(activePair?.current_price) || rawMax;
    const range = Math.max(rawMax - rawMin, reference * 0.0025);
    const center = (rawMin + rawMax) / 2;
    const min = center - range / 2;
    const max = center + range / 2;

    const coords = series.map((val, idx) => {
      const x = (idx / Math.max(series.length - 1, 1)) * width;
      const y = height - padBottom - ((val - min) / range) * plotHeight;
      return { x, y };
    });

    const linePath = coords
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L ${width} ${height - padBottom} L 0 ${height - padBottom} Z`;
    const gridLineCount = showAllCoins ? 5 : 4;
    const gridRows = Array.from({ length: gridLineCount }, (_, index) => ({
      y: padTop + (plotHeight / (gridLineCount - 1)) * index,
      value: max - (range / (gridLineCount - 1)) * index,
    }));
    const verticalGrid = Array.from({ length: 7 }, (_, index) => (index / 6) * width);

    return { width, height, padTop, padBottom, linePath, areaPath, coords, gridRows, verticalGrid };
  }, [series, activePair?.current_price, showAllCoins]);

  const handleChartPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (series.length < 2) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * chartGeometry.width;
    const index = Math.round((x / chartGeometry.width) * (series.length - 1));
    setHoverIndex(clamp(index, 0, series.length - 1));
  };

  const watchlistPairs = useMemo(() => {
    if (!activePair) return [];
    return boardPairs.filter((p) => p.symbol !== activePair.symbol).slice(0, 3);
  }, [boardPairs, activePair?.symbol]);

  if (!activePair) {
    return (
      <div className="rounded-3xl bg-gradient-to-b from-[#0a0a0a] to-[#000000] p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#E2E2EA]">
            <span className="w-2 h-2 rounded-full bg-[#F0B90B] animate-pulse" aria-hidden="true" />
            <span>Market board</span>
          </div>
          <span className="text-xs font-medium text-[#9B8F79]">Connecting</span>
        </div>
        <div className="space-y-3" aria-hidden="true">
          <div className="h-5 w-32 rounded bg-white/[0.06]" />
          <div className="h-20 rounded-xl bg-white/[0.04]" />
          <div className="h-10 rounded-xl bg-white/[0.04]" />
        </div>
        <p className="text-xs text-[#9B8F79] leading-relaxed">
          Waiting for the live exchange feed. Live prices appear here the moment the market stream connects.
        </p>
      </div>
    );
  }

  const dec = getPriceDecimals(activePair.current_price);
  const changePct = Number(activePair.change_24h_pct || 0);
  const isUp = changePct >= 0;
  const strokeColor = isUp ? '#3FE397' : '#ff3b3b';
  const fillGradId = `market-board-fill-${uid}`;
  const safeHoverIndex = hoverIndex !== null && hoverIndex < series.length ? hoverIndex : null;
  const latestPoint = chartGeometry.coords[chartGeometry.coords.length - 1];
  const hoverPoint = safeHoverIndex !== null ? chartGeometry.coords[safeHoverIndex] : undefined;
  const activePoint = hoverPoint || latestPoint;
  const activePrice = safeHoverIndex !== null ? series[safeHoverIndex] : Number(activePair.current_price);
  const latestMovement = series.length > 1 ? series[series.length - 1] - series[series.length - 2] : 0;
  const hoverMovement =
    safeHoverIndex !== null && safeHoverIndex > 0 ? series[safeHoverIndex] - series[safeHoverIndex - 1] : 0;
  const latestPointerColor =
    latestMovement > 0 ? '#3FE397' : latestMovement < 0 ? '#ff3b3b' : strokeColor;
  const pointerColor =
    safeHoverIndex === null
      ? latestPointerColor
      : hoverMovement > 0
      ? '#3FE397'
      : hoverMovement < 0
      ? '#ff3b3b'
      : strokeColor;
  const tooltipLeft = hoverPoint ? clamp((hoverPoint.x / chartGeometry.width) * 100, 18, 82) : 0;
  const tooltipTop = hoverPoint ? clamp((hoverPoint.y / chartGeometry.height) * 100, 8, 92) : 0;
  const tooltipBelow = Boolean(hoverPoint && hoverPoint.y < 28);
  const valueTagTop = activePoint ? clamp((activePoint.y / chartGeometry.height) * 100, 6, 94) : 0;

  return (
    <div
      className={
        showAllCoins
          ? '-mx-[10px] rounded-2xl bg-gradient-to-b from-[#0a0a0a] to-[#000000] px-2 py-4 space-y-3 sm:mx-0 sm:rounded-3xl sm:p-5'
          : 'rounded-3xl bg-gradient-to-b from-[#0a0a0a] to-[#000000] p-5 space-y-3'
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#E2E2EA]">
          <span
            className={`w-2 h-2 rounded-full ${
              marketFeedLive ? 'bg-[#3FE397]' : 'bg-[#F0B90B] animate-pulse'
            }`}
            aria-hidden="true"
          />
          <span>Market board</span>
          <span
            className={`text-xs font-semibold tracking-wider ${
              marketFeedLive ? 'text-[#3FE397]' : 'text-[#F0B90B]'
            }`}
            aria-live="polite"
          >
            {marketFeedLive ? 'LIVE' : 'SYNCING'}
          </span>
          {showAllCoins ? (
            <span className="rounded-full border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-2 py-0.5 text-xs font-semibold text-[#F0B90B]">
              {markets.length} coins
            </span>
          ) : null}
        </div>
        {!showAllCoins ? (
          <a
            href="#markets"
            className="text-xs font-medium text-[#9B8F79] hover:text-white transition-colors"
          >
            All markets
          </a>
        ) : null}
      </div>

      {/* Live coin ticker (Market page: moves right → left) / Coin Switcher Tabs (homepage hero) */}
      {showAllCoins ? (
        <div data-testid="market-live-ticker" className="min-w-0">
          <LiveCoinTicker markets={markets} onSelectCoin={onSelectSymbol} selectedSymbol={activePair.symbol} large />
        </div>
      ) : (
        <div className="flex items-center gap-1.5 flex-wrap">
          {boardPairs.map((pair) => {
            const isSelected = pair.symbol === activePair.symbol;
            return (
              <button
                key={pair.symbol}
                type="button"
                onClick={() => onSelectSymbol(pair.symbol)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#F0B90B]/10 text-[#F0B90B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-white/[0.04]'
                }`}
              >
                <CryptoIcon symbol={pair.symbol} size="xs" />
                <span>{pair.base_asset}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Active Coin Price Header */}
      <div className="flex items-center justify-between gap-4 pt-1">
        <div className="flex items-center gap-3 min-w-0">
          <CryptoIcon symbol={activePair.symbol} size="lg" />
          <div className="min-w-0">
            <div className={`${showAllCoins ? 'text-base sm:text-lg' : 'text-sm sm:text-base'} font-bold text-white whitespace-nowrap`}>
              {activePair.base_asset}
              <span className="font-medium text-[#9B8F79]">/USDT</span>
            </div>
            <div className={`${showAllCoins ? 'text-sm' : 'text-xs'} text-[#9B8F79] truncate`}>{activePair.name}</div>
          </div>
        </div>

        <div className="text-right shrink-0">
          <div className="text-xl sm:text-2xl font-bold font-mono-tabular text-white leading-tight tracking-tight">
            ${formatUsd(activePair.current_price, dec)}
          </div>
          <div
            className={`inline-flex items-center justify-end gap-1 ${showAllCoins ? 'text-sm' : 'text-xs'} font-semibold font-mono-tabular mt-0.5 ${
              isUp ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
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

      {/* Grid graph with live value pointer and hover crosshair */}
      <div className={`relative ${showAllCoins ? 'h-36' : 'h-20'} pr-[72px] select-none`}>
        <div className="relative h-full">
          <svg
            viewBox={`0 0 ${chartGeometry.width} ${chartGeometry.height}`}
            preserveAspectRatio="none"
            className="w-full h-full block overflow-visible cursor-crosshair touch-pan-y focus:outline-none"
            role="img"
            tabIndex={0}
            aria-label={`${activePair.symbol} live price graph. Hover or use arrow keys to inspect values.`}
            data-testid="market-board-chart"
            onPointerMove={handleChartPointerMove}
            onPointerDown={handleChartPointerMove}
            onPointerLeave={() => setHoverIndex(null)}
            onFocus={() => setHoverIndex(series.length - 1)}
            onBlur={() => setHoverIndex(null)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                const direction = event.key === 'ArrowRight' ? 1 : -1;
                setHoverIndex((current) =>
                  clamp((current ?? series.length - 1) + direction, 0, series.length - 1)
                );
              } else if (event.key === 'Escape') {
                setHoverIndex(null);
              }
            }}
          >
            <defs>
              <linearGradient id={fillGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
              </linearGradient>
            </defs>

            <g data-testid="market-board-grid" stroke="#262626" strokeWidth="1" opacity="0.72">
              {chartGeometry.gridRows.map((row, index) => (
                <line key={`horizontal-${index}`} x1="0" y1={row.y} x2={chartGeometry.width} y2={row.y} />
              ))}
              {chartGeometry.verticalGrid.map((x, index) => (
                <line
                  key={`vertical-${index}`}
                  x1={x}
                  y1={chartGeometry.padTop}
                  x2={x}
                  y2={chartGeometry.height - chartGeometry.padBottom}
                  strokeDasharray="2 4"
                />
              ))}
            </g>

            {latestPoint && (
              <line
                x1="0"
                y1={latestPoint.y}
                x2={chartGeometry.width}
                y2={latestPoint.y}
                stroke={latestPointerColor}
                strokeWidth="1"
                strokeDasharray="3 4"
                opacity="0.32"
              />
            )}
            <path d={chartGeometry.areaPath} fill={`url(#${fillGradId})`} />
            <path
              d={chartGeometry.linePath}
              fill="none"
              stroke={strokeColor}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {hoverPoint && (
              <g data-testid="market-board-crosshair" stroke="#9B8F79" strokeWidth="1" strokeDasharray="3 3">
                <line x1={hoverPoint.x} y1={chartGeometry.padTop} x2={hoverPoint.x} y2={chartGeometry.height - chartGeometry.padBottom} />
                <line x1="0" y1={hoverPoint.y} x2={chartGeometry.width} y2={hoverPoint.y} />
              </g>
            )}

            {latestPoint && (
              <g data-testid="market-board-live-pointer">
                <circle cx={latestPoint.x} cy={latestPoint.y} r="7" fill={latestPointerColor} opacity="0.18" />
                <circle
                  cx={latestPoint.x}
                  cy={latestPoint.y}
                  r="3.25"
                  fill={latestPointerColor}
                  stroke="#000000"
                  strokeWidth="1.5"
                />
              </g>
            )}

            {hoverPoint && (
              <circle
                cx={hoverPoint.x}
                cy={hoverPoint.y}
                r="3.5"
                fill={pointerColor}
                stroke="#E2E2EA"
                strokeWidth="1.25"
              />
            )}
          </svg>

          {hoverPoint && (
            <div
              className="pointer-events-none absolute z-20 rounded-lg border border-[#4A4D55] bg-[#0d0d0d] px-2.5 py-1.5 shadow-xl shadow-black/40 whitespace-nowrap"
              style={{
                left: `${tooltipLeft}%`,
                top: `${tooltipTop}%`,
                transform: `translate(-50%, ${tooltipBelow ? '12%' : '-112%'})`,
              }}
            >
              <div className="text-xs font-semibold uppercase tracking-wider text-[#9B8F79]">
                {safeHoverIndex === series.length - 1 ? 'Live value' : 'Selected value'}
              </div>
              <div className="text-xs font-bold font-mono-tabular" style={{ color: pointerColor }}>
                ${formatUsd(activePrice, dec)}
              </div>
            </div>
          )}
        </div>

        <div className="pointer-events-none absolute inset-y-0 right-0 w-[72px] border-l border-[#262626] bg-[#000000]/35">
          {chartGeometry.gridRows.map((row, index) => (
            <span
              key={`axis-${index}`}
              className="absolute right-1.5 -translate-y-1/2 text-xs font-mono-tabular text-[#9B8F79] whitespace-nowrap"
              style={{ top: `${(row.y / chartGeometry.height) * 100}%` }}
            >
              ${formatUsd(row.value, dec)}
            </span>
          ))}
          {activePoint && (
            <div
              data-testid="market-board-value-tag"
              className="absolute right-1 -translate-y-1/2 rounded px-1.5 py-1 text-xs font-bold font-mono-tabular whitespace-nowrap shadow-lg shadow-black/30"
              style={{
                top: `${valueTagTop}%`,
                color: '#000000',
                backgroundColor: pointerColor,
              }}
            >
              ${formatUsd(activePrice, dec)}
            </div>
          )}
        </div>
      </div>

      {/* 3-Cell Range Strip */}
      <div className="rounded-xl bg-white/[0.04] grid grid-cols-3 divide-x divide-white/[0.06]">
        <div className="px-3.5 py-2">
          <div className="text-xs font-semibold tracking-wider text-[#9B8F79] uppercase">24H HIGH</div>
          <div className="text-xs sm:text-sm font-semibold font-mono-tabular text-[#E2E2EA] mt-0.5">
            ${formatUsd(activePair.high_24h || activePair.current_price, dec)}
          </div>
        </div>
        <div className="px-3.5 py-2">
          <div className="text-xs font-semibold tracking-wider text-[#9B8F79] uppercase">24H LOW</div>
          <div className="text-xs sm:text-sm font-semibold font-mono-tabular text-[#E2E2EA] mt-0.5">
            ${formatUsd(activePair.low_24h || activePair.current_price, dec)}
          </div>
        </div>
        <div className="px-3.5 py-2">
          <div className="text-xs font-semibold tracking-wider text-[#9B8F79] uppercase">TURNOVER</div>
          <div className="text-xs sm:text-sm font-semibold font-mono-tabular text-[#E2E2EA] mt-0.5">
            {formatCompactTurnover(activePair.turnover_24h)}
          </div>
        </div>
      </div>

      {/* All Coins List (Market page) / Mini Watchlist Rows (homepage hero) */}
      {showAllCoins ? (
        <div data-testid="market-all-coins-list" className="space-y-3 pt-1">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-bold text-white">
              All Coins <span className="font-mono-tabular text-sm font-semibold text-[#F0B90B]">({filteredAllCoins.length})</span>
            </h3>
            <span className="text-xs text-[#9B8F79]">Tap a coin to view its chart</span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={marketQuery}
              onChange={(e) => setMarketQuery(e.target.value)}
              placeholder="Search coin, pair or name…"
              aria-label="Search all coins"
              className="h-11 w-full rounded-lg border border-[#262626] bg-[#171717] pl-9 pr-3 text-sm text-[#E2E2EA] placeholder-[#9B8F79] focus:border-[#F0B90B] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Sort markets">
            {MARKET_SORTS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={marketSort === key}
                onClick={() => setMarketSort(key)}
                className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                  marketSort === key
                    ? 'bg-[#F0B90B]/10 text-[#F0B90B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-white/[0.04]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="hidden sm:grid grid-cols-[1fr_auto_auto_auto] items-center gap-4 px-3 text-xs font-semibold uppercase tracking-wider text-[#9B8F79]">
            <span>Coin</span>
            <span className="text-right min-w-[110px]">Price</span>
            <span className="text-right min-w-[72px]">24h %</span>
            <span className="text-right min-w-[84px]">24h Volume</span>
          </div>

          {filteredAllCoins.length === 0 ? (
            <div className="py-8 text-center text-sm text-[#9B8F79]">
              {markets.length === 0 ? 'No markets available yet.' : `No coin matches “${marketQuery.trim()}”.`}
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.06]">
              {filteredAllCoins.map((pair) => {
                const pDec = getPriceDecimals(pair.current_price);
                const chg = Number(pair.change_24h_pct || 0);
                const up = chg >= 0;
                const isSelected = pair.symbol === activePair.symbol;
                return (
                  <button
                    key={pair.symbol}
                    type="button"
                    data-testid="market-all-coin-row"
                    aria-pressed={isSelected}
                    onClick={() => onSelectSymbol(pair.symbol)}
                    className={`w-full px-3 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#F0B90B]/[0.08]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CryptoIcon symbol={pair.symbol} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1.5 min-w-0">
                          <span className="text-[15px] sm:text-base font-bold text-[#E2E2EA] whitespace-nowrap">{pair.base_asset}</span>
                          <span className="text-xs text-[#9B8F79] whitespace-nowrap">/USDT</span>
                          {isSelected ? (
                            <span className="hidden sm:inline-flex shrink-0 rounded-full bg-[#F0B90B]/15 px-1.5 py-0.5 text-xs font-bold text-[#F0B90B]">VIEWING</span>
                          ) : null}
                        </div>
                        <div className="text-xs text-[#9B8F79] truncate">{pair.name}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 sm:gap-4 shrink-0">
                      <span className="text-sm sm:text-base font-semibold font-mono-tabular text-[#E2E2EA] text-right sm:min-w-[110px]">
                        ${formatUsd(pair.current_price, pDec)}
                      </span>
                      <span
                        className={`inline-flex items-center justify-end gap-1 text-sm font-semibold font-mono-tabular sm:min-w-[72px] text-right ${
                          up ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                        }`}
                      >
                        {up ? <TrendingUp className="w-3.5 h-3.5 shrink-0" /> : <TrendingDown className="w-3.5 h-3.5 shrink-0" />}
                        {up ? '+' : ''}
                        {chg.toFixed(2)}%
                      </span>
                      <span className="hidden sm:block text-sm font-mono-tabular text-[#9B8F79] text-right min-w-[84px]">
                        {formatCompactTurnover(pair.turnover_24h)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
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
              className="w-full py-2 px-2 -mx-2 flex items-center justify-between gap-3 rounded-lg hover:bg-white/[0.03] transition-colors text-left cursor-pointer"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CryptoIcon symbol={pair.symbol} size="sm" />
                <span className="text-xs sm:text-sm font-medium text-[#E2E2EA] whitespace-nowrap">
                  {pair.symbol}
                </span>
              </div>
              <div className="flex items-center gap-4 shrink-0">
                <span className="text-xs sm:text-sm font-semibold font-mono-tabular text-[#E2E2EA]">
                  ${formatUsd(pair.current_price, pDec)}
                </span>
                <span
                  className={`text-xs font-semibold font-mono-tabular min-w-[54px] text-right ${
                    up ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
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
      )}

      {/* Footer Note */}
      <div className={`pt-2 flex items-center justify-between gap-3 ${showAllCoins ? 'text-sm' : 'text-xs'} text-[#9B8F79] border-t border-white/[0.07]`}>
        <span className="truncate">
          {marketFeedLive
            ? 'Live prices streamed over WebSocket · refreshed continuously'
            : 'Reconnecting live feed · refreshing market prices…'}
        </span>
        <button
          type="button"
          onClick={onTradeClick}
          className={`${showAllCoins ? 'text-sm' : 'text-xs'} font-semibold text-[#F0B90B] hover:text-[#FFD87F] whitespace-nowrap shrink-0 cursor-pointer`}
        >
          Trade →
        </button>
      </div>
    </div>
  );
};
