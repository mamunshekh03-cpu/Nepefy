import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { apiFetch, formatUsd } from '../lib/api';
import type { PresaleRound } from '../types';

interface MarketIpoSectionProps {
  onOpenIpo: () => void;
}

const ENDED_STATUSES = ['SETTLED', 'COMPLETED', 'ENDED', 'CLOSED'];

function isEnded(status: string): boolean {
  return ENDED_STATUSES.includes(String(status || '').toUpperCase());
}

function lotSizeOf(r: PresaleRound): number {
  return Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
}

function demandOf(r: PresaleRound): number {
  const total = Number(r.total_lots || 0);
  return total > 0 ? Number(r.sold_lots || 0) / total : 0;
}

export const MarketIpoSection: React.FC<MarketIpoSectionProps> = ({ onOpenIpo }) => {
  const [rounds, setRounds] = useState<PresaleRound[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    apiFetch<{ rounds: PresaleRound[] }>('/api/presale/rounds')
      .then((res) => {
        if (alive) setRounds(Array.isArray(res.rounds) ? res.rounds : []);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const list = rounds.filter((r) => !isEnded(r.status)).slice(0, 3);

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#9B8F79]">
            IPO Shares
          </h2>
          <span className="rounded-full border border-[#F0B90B]/25 bg-[#F0B90B]/10 px-2 py-0.5 text-[8.5px] font-bold text-[#F0B90B]">
            {list.length} Offerings
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenIpo}
          className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#F0B90B] transition hover:text-[#FFD87F]"
        >
          View all
          <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {!loaded ? (
        <div className="space-y-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-[62px] animate-pulse rounded-xl border border-[#262626] bg-[#0d0d0d]"
            />
          ))}
        </div>
      ) : list.length === 0 ? (
        <p className="rounded-xl border border-[#262626] bg-[#0d0d0d] px-4 py-5 text-center text-xs text-[#9B8F79]">
          No live IPOs right now. New offerings will appear here.
        </p>
      ) : (
        <div className="space-y-2">
          {list.map((r) => {
            const open = String(r.status || '').toUpperCase() === 'OPEN';
            const lotSize = lotSizeOf(r);
            const demand = demandOf(r);
            const code = (r.token_symbol || 'IPO').slice(0, 2).toUpperCase();
            return (
              <button
                key={r.id}
                type="button"
                onClick={onOpenIpo}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5 text-left transition hover:border-[#F0B90B]/40"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#F0B90B]/25 bg-[#0a0a0a] font-display text-[11px] font-extrabold text-[#F0B90B]">
                    {r.logo_url ? (
                      <img
                        src={r.logo_url}
                        alt={r.token_name || r.token_symbol}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      code
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-[#E2E2EA]">
                        {r.token_name || r.token_symbol}
                      </span>
                      <span className="shrink-0 text-[9px] font-bold text-[#9B8F79]">
                        {r.token_symbol}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[10px] text-[#9B8F79]">
                      ${formatUsd(Number(r.lot_price || 0))} / Share • {lotSize} Shares / Lot
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div
                    className={`text-[9px] font-bold ${
                      open ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                    }`}
                  >
                    {open ? 'LIVE' : 'UPCOMING'}
                  </div>
                  <div className="mt-0.5 text-[10px] font-semibold text-[#D3C5AC]">
                    {open ? `${demand.toFixed(2)}x` : 'Opens soon'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
