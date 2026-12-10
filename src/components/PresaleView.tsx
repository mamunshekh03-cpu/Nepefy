import React, { useEffect, useMemo, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type { PresaleRound, PresaleTicket, UserProfile } from '../types';
import { CryptoIcon } from './CryptoIcon';

interface PresaleViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
}

type TabKey = 'DASHBOARD' | 'ACTIVE' | 'ENDED' | 'UPCOMING' | 'LOTS';

const ENDED_STATUSES = ['SETTLED', 'COMPLETED', 'ENDED', 'CLOSED'];

function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function lotSizeOf(r: PresaleRound): number {
  return Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
}

function perLotPriceOf(r: PresaleRound): number {
  return lotSizeOf(r) * Number(r.lot_price || 0);
}

const EndedCountdown: React.FC<{ date: string; upcoming?: boolean }> = ({ date, upcoming }) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const target = Date.parse(date);
  if (!Number.isFinite(target)) return null;

  const diffSec = Math.max(0, Math.floor((target - nowMs) / 1000));
  const units = [
    { val: Math.floor(diffSec / 86400), label: 'Days' },
    { val: Math.floor((diffSec % 86400) / 3600), label: 'Hours' },
    { val: Math.floor((diffSec % 3600) / 60), label: 'Mins' },
    { val: diffSec % 60, label: 'Secs' },
  ];

  return (
    <div className="bg-[#111111] border border-white/[0.05] rounded-xl p-3">
      <div className="flex items-center justify-between text-on-surface-variant text-[11px]">
        <span className="flex items-center gap-1.5 font-semibold text-on-surface">
          <span className="material-symbols-outlined text-[16px] text-[#F0B90B]">timer</span>
          {upcoming ? 'Draw In' : 'Ends In'}
          <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B] animate-pulse" />
        </span>
        <span className="font-mono-tabular text-primary font-medium">{formatShortDate(date)}</span>
      </div>
      <div className="grid grid-cols-4 gap-1.5 pt-2.5">
        {units.map((u, i) => (
          <div
            key={u.label}
            className={`rounded-xl py-2 flex flex-col items-center border ${
              i === units.length - 1
                ? 'bg-[#F0B90B]/[0.08] border-[#F0B90B]/25'
                : 'bg-[#1a1a1a] border-white/[0.06]'
            }`}
          >
            <span
              className={`text-[19px] leading-[23px] font-extrabold font-mono-tabular ${
                i === units.length - 1 ? 'text-[#F0B90B]' : 'text-on-surface'
              }`}
            >
              {String(u.val).padStart(2, '0')}
            </span>
            <span className="text-[10px] leading-[13px] uppercase tracking-wider text-on-surface-variant">{u.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const SpecItem: React.FC<{ label: string; value: string; accent?: boolean; icon?: string }> = ({
  label,
  value,
  accent,
  icon,
}) => (
  <div className="min-w-0">
    <div className="flex items-center gap-1 text-[10px] leading-[14px] uppercase tracking-wide text-on-surface-variant">
      {icon && (
        <span className={`material-symbols-outlined text-[13px] shrink-0 ${accent ? 'text-[#3FE397]' : 'text-[#F0B90B]/70'}`}>
          {icon}
        </span>
      )}
      <span className="truncate">{label}</span>
    </div>
    <div
      className={`mt-0.5 text-[13px] leading-[18px] font-semibold font-mono-tabular truncate ${accent ? 'text-[#3FE397]' : 'text-on-surface'}`}
      title={value}
    >
      {value}
    </div>
  </div>
);

interface IpoCardProps {
  round: PresaleRound;
  featured?: boolean;
  onApply: (round: PresaleRound) => void;
  mySummary?: { lots: number; committed: number; winPayout: number; refunded: number } | null;
}

const IpoCard: React.FC<IpoCardProps> = ({ round: r, featured, onApply, mySummary }) => {
  const ended = ENDED_STATUSES.includes(r.status.toUpperCase());
  const upcoming = r.status.toUpperCase() === 'UPCOMING';
  const perLot = perLotPriceOf(r);
  const hardCap = Number(r.total_issue_size || 0) > 0 ? Number(r.total_issue_size) : r.total_lots * perLot;

  return (
    <article
      className={`rounded-3xl p-4 space-y-3.5 ${
        featured
          ? 'border border-[#F0B90B]/60 bg-gradient-to-b from-[#171307] via-[#0d0d0d] to-[#0d0d0d] shadow-[0_0_24px_-6px_rgba(240,185,11,0.35),0_18px_36px_-24px_rgba(0,0,0,0.9)]'
          : 'border border-white/[0.07] bg-[#0d0d0d]'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <CryptoIcon symbol={r.token_symbol} size="lg" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h3 className="text-[16px] leading-[21px] font-bold text-on-surface truncate">{r.token_name}</h3>
              <span className="px-1.5 py-0.5 rounded bg-surface-highest text-primary text-[11px] font-bold shrink-0">
                {r.token_symbol}
              </span>
            </div>
            <p className="text-[12px] leading-[16px] text-on-surface-variant truncate">
              {lotSizeOf(r)} {r.token_symbol} per lot
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
            ended
              ? 'bg-[#262626] text-on-surface-variant'
              : upcoming
                ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                : 'bg-[#3FE397]/15 text-[#3FE397]'
          }`}
        >
          {!ended && !upcoming && <span className="w-1.5 h-1.5 rounded-full bg-[#3FE397] animate-pulse" />}
          {featured && !ended && !upcoming ? 'Live' : ended ? 'Ended' : upcoming ? 'Upcoming' : 'Live'}
        </span>
      </div>

      {/* Ended-date countdown (live / upcoming rounds) */}
      {!ended && <EndedCountdown date={r.draw_date} upcoming={upcoming} />}

      {/* Winning draw (ended rounds) */}
      {r.winning_number && (
        <div className="inline-flex items-center gap-2 rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/10 px-2.5 py-1 text-[11px] font-mono-tabular text-[#F0B90B]">
          Winning Draw · #{r.winning_number}
        </div>
      )}

      {/* 6-field spec grid */}
      <div className="grid grid-cols-3 gap-x-2 gap-y-3 bg-[#111111] border border-white/[0.05] rounded-xl p-3">
        <SpecItem label="Unit Price" value={`$${formatUsd(r.lot_price)}`} icon="payments" />
        <SpecItem label="Lot Size" value={`${lotSizeOf(r)} ${r.token_symbol}`} icon="layers" />
        <SpecItem label="Lot Value" value={`$${formatUsd(perLot)}`} icon="attach_money" />
        <SpecItem label="Open Date" value={formatShortDate(r.created_at)} icon="event" />
        <SpecItem label="Ended Date" value={formatShortDate(r.draw_date)} icon="event_busy" />
        <SpecItem label="Win Lot Price" value={`$${formatUsd(r.projected_win_payout)}`} accent icon="emoji_events" />
      </div>

      {/* Hard cap strip */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#F0B90B]/20 bg-gradient-to-r from-[#F0B90B]/[0.10] via-[#F0B90B]/[0.04] to-transparent px-3.5 py-3">
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex w-9 h-9 rounded-full bg-[#F0B90B]/15 border border-[#F0B90B]/25 items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[19px] text-[#F0B90B]">savings</span>
          </span>
          <span className="min-w-0">
            <span className="block text-[9px] leading-[12px] font-bold uppercase tracking-[0.14em] text-[#F0B90B]/80">
              Hard Cap
            </span>
            <span className="block text-[11px] leading-[14px] text-on-surface-variant truncate">Total Issue Size</span>
          </span>
        </span>
        <span className="text-[17px] leading-[21px] font-extrabold font-mono-tabular text-[#F0B90B] shrink-0">
          ${formatUsd(hardCap, 0)}
        </span>
      </div>

      {/* My position (ended rounds) */}
      {ended && mySummary && mySummary.lots > 0 && (
        <div className="flex items-center justify-between gap-2 text-[12px] bg-[#111111] border border-white/[0.05] rounded-xl px-3 py-2.5">
          <span className="text-on-surface-variant">
            Your lots <strong className="text-on-surface font-mono-tabular">{mySummary.lots}</strong>
          </span>
          {mySummary.winPayout > 0 ? (
            <span className="font-semibold text-[#3FE397] font-mono-tabular">Won ${formatUsd(mySummary.winPayout)}</span>
          ) : mySummary.refunded > 0 ? (
            <span className="font-semibold text-[#F0B90B] font-mono-tabular">Refunded ${formatUsd(mySummary.refunded)}</span>
          ) : (
            <span className="text-on-surface-variant font-mono-tabular">Invested ${formatUsd(mySummary.committed)}</span>
          )}
        </div>
      )}

      {/* Action */}
      {!ended && !upcoming && (
        <button
          type="button"
          onClick={() => onApply(r)}
          className="w-full h-12 rounded-2xl bg-gradient-to-b from-[#FFD87F] to-[#F0B90B] hover:brightness-105 active:scale-[0.99] transition-all text-[#1a1200] text-[14px] font-bold flex items-center justify-center gap-1.5 shadow-[0_10px_22px_-10px_rgba(240,185,11,0.55)]"
        >
          <span className="material-symbols-outlined text-[19px]">rocket_launch</span>
          Apply Lot (${formatUsd(perLot)} / Lot)
        </button>
      )}
      {upcoming && (
        <button
          type="button"
          disabled
          className="w-full h-11 rounded-xl bg-[#171717] border border-white/[0.06] text-on-surface-variant text-[14px] font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed"
        >
          <span className="material-symbols-outlined text-[19px]">schedule</span>
          Opens Soon · Draw {formatShortDate(r.draw_date)}
        </button>
      )}
      {ended && (
        <div className="flex items-center justify-center gap-1.5 text-[12px] text-on-surface-variant py-0.5">
          <span className="material-symbols-outlined text-[16px]">flag</span>
          Subscription ended · {formatShortDate(r.draw_date)}
        </div>
      )}
    </article>
  );
};

interface LotModalProps {
  round: PresaleRound;
  balance: number;
  busy: boolean;
  onClose: () => void;
  onConfirm: (round: PresaleRound, lots: number) => Promise<boolean>;
}

const LotApplyModal: React.FC<LotModalProps> = ({ round: r, balance, busy, onClose, onConfirm }) => {
  const remaining = Math.max(0, r.total_lots - r.sold_lots);
  const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);
  const schemaMax = r.max_lots && Number(r.max_lots) >= minLots ? Math.floor(Number(r.max_lots)) : remaining;
  const maxAllowed = Math.max(0, Math.min(remaining, schemaMax));
  const [lotsText, setLotsText] = useState(String(Math.min(minLots, Math.max(1, maxAllowed))));

  const lots = Math.max(0, Math.floor(Number(lotsText) || 0));
  const perLot = perLotPriceOf(r);
  const feePerLot = Number(r.network_fee || 0);
  const lotValueTotal = lots * perLot;
  const feeTotal = lots * feePerLot;
  const totalCost = lotValueTotal + feeTotal;

  const invalidReason =
    maxAllowed <= 0
      ? 'This IPO is sold out.'
      : lots < minLots
        ? `Minimum ${minLots} lot${minLots === 1 ? '' : 's'} per application.`
        : lots > maxAllowed
          ? `Maximum ${maxAllowed} lot${maxAllowed === 1 ? '' : 's'} available for you.`
          : totalCost > balance
            ? 'Insufficient Main Balance.'
            : null;

  const clampLots = (n: number) => {
    const upper = Math.max(minLots, maxAllowed);
    return String(Math.min(upper, Math.max(minLots, Math.floor(n) || minLots)));
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" />
      <div className="relative w-full sm:max-w-md max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-white/[0.08] bg-[#0d0d0d] p-5 pb-7 shadow-2xl">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15 sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <CryptoIcon symbol={r.token_symbol} size="lg" />
            <div className="min-w-0">
              <h3 className="text-[17px] leading-[22px] font-bold text-on-surface truncate">Apply for Lots</h3>
              <p className="text-[12px] text-on-surface-variant truncate">
                {r.token_name} · {r.token_symbol}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close application"
            className="w-9 h-9 shrink-0 rounded-lg bg-[#171717] border border-white/[0.06] flex items-center justify-center text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 bg-[#111111] border border-white/[0.05] rounded-xl p-3">
          <SpecItem label="Unit Price" value={`$${formatUsd(r.lot_price)}`} />
          <SpecItem label="Lot Value" value={`$${formatUsd(perLot)}`} />
          <SpecItem label="Lot Size" value={`${lotSizeOf(r)} ${r.token_symbol}`} />
          <SpecItem label="Win Lot Price" value={`$${formatUsd(r.projected_win_payout)}`} accent />
          <SpecItem label="Draw Date" value={formatShortDate(r.draw_date)} />
        </div>

        <div className="mt-4">
          <label htmlFor="ipo-lots-count" className="text-[12px] font-medium text-on-surface-variant">
            Number of Lots
          </label>
          <div className="mt-1.5 flex items-center gap-2">
            <button
              type="button"
              aria-label="Decrease lots"
              onClick={() => setLotsText(clampLots(lots - 1))}
              className="w-11 h-12 shrink-0 rounded-xl bg-[#171717] border border-white/[0.06] text-on-surface text-lg font-bold flex items-center justify-center hover:border-[#F0B90B]/40"
            >
              −
            </button>
            <input
              id="ipo-lots-count"
              type="number"
              inputMode="numeric"
              min={minLots}
              max={Math.max(1, maxAllowed)}
              value={lotsText}
              onChange={(e) => setLotsText(e.target.value)}
              className="h-12 flex-1 min-w-0 rounded-xl bg-[#111111] border border-white/[0.08] focus:border-[#F0B90B] focus:outline-none text-center text-on-surface font-bold text-[17px] font-mono-tabular [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-inner-spin-button]:m-0"
            />
            <button
              type="button"
              aria-label="Increase lots"
              onClick={() => setLotsText(clampLots(lots + 1))}
              className="w-11 h-12 shrink-0 rounded-xl bg-[#171717] border border-white/[0.06] text-on-surface text-lg font-bold flex items-center justify-center hover:border-[#F0B90B]/40"
            >
              +
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {[1, 2, 5, 10].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setLotsText(clampLots(n))}
                className={`px-3.5 h-8 rounded-full border text-[12px] font-semibold font-mono-tabular transition-colors ${
                  lots === n
                    ? 'border-[#F0B90B] bg-[#F0B90B]/15 text-[#F0B90B]'
                    : 'border-white/[0.08] bg-[#171717] text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {n} Lot{n === 1 ? '' : 's'}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setLotsText(clampLots(maxAllowed))}
              className={`px-3.5 h-8 rounded-full border text-[12px] font-semibold transition-colors ${
                lots === maxAllowed && maxAllowed > 0
                  ? 'border-[#F0B90B] bg-[#F0B90B]/15 text-[#F0B90B]'
                  : 'border-white/[0.08] bg-[#171717] text-on-surface-variant hover:text-on-surface'
              }`}
            >
              Max
            </button>
          </div>
          {(minLots > 1 || (r.max_lots && Number(r.max_lots) > 0)) && (
            <p className="mt-2 text-[11px] text-on-surface-variant font-mono-tabular">
              Min {minLots} · Max {r.max_lots && Number(r.max_lots) > 0 ? r.max_lots : remaining} lots per application
            </p>
          )}
        </div>

        <div className="mt-4 space-y-1.5 text-[13px] font-mono-tabular bg-[#111111] border border-white/[0.05] rounded-xl p-3">
          <div className="flex justify-between text-on-surface-variant">
            <span>
              Lot Value ({lots} × ${formatUsd(perLot)})
            </span>
            <span className="text-on-surface">${formatUsd(lotValueTotal)}</span>
          </div>
          <div className="flex justify-between text-on-surface-variant">
            <span>
              Network Fee ({lots} × ${formatUsd(feePerLot)}, non-refundable)
            </span>
            <span className="text-on-surface">${formatUsd(feeTotal)}</span>
          </div>
          <div className="flex justify-between border-t border-white/[0.06] pt-2 font-semibold">
            <span className="text-on-surface">Total Deduction</span>
            <span className="text-[#F0B90B]">${formatUsd(totalCost)}</span>
          </div>
          <div className="flex justify-between text-on-surface-variant">
            <span>Available Balance</span>
            <span className="text-on-surface">${formatUsd(balance)}</span>
          </div>
        </div>

        {invalidReason && <p className="mt-3 text-[12px] font-medium text-[#F0B90B]">{invalidReason}</p>}

        <button
          type="button"
          disabled={busy || !!invalidReason}
          onClick={async () => {
            const ok = await onConfirm(r, lots);
            if (ok) onClose();
          }}
          className="mt-4 w-full h-12 rounded-xl bg-[#F0B90B] hover:bg-[#FFD87F] active:scale-[0.99] transition-all disabled:opacity-40 disabled:pointer-events-none text-[#1a1200] text-[14px] font-bold flex items-center justify-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[20px]">how_to_vote</span>
          {busy ? 'Submitting…' : 'Confirm Application'}
        </button>
        <p className="mt-2.5 flex items-start justify-center gap-1.5 text-center text-[11px] text-on-surface-variant">
          <span className="material-symbols-outlined text-[14px] text-primary shrink-0 mt-px">info</span>
          Winning lots are credited after the draw. Non-winning principal refunds to Claimable automatically.
        </p>
      </div>
    </div>
  );
};

export const PresaleView: React.FC<PresaleViewProps> = ({ user, onRefresh }) => {
  const [rounds, setRounds] = useState<PresaleRound[]>([]);
  const [tickets, setTickets] = useState<PresaleTicket[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [tab, setTab] = useState<TabKey>('DASHBOARD');
  const [applyRound, setApplyRound] = useState<PresaleRound | null>(null);

  const loadPresale = async () => {
    const res = await apiFetch<{ rounds: PresaleRound[]; tickets: PresaleTicket[] }>('/api/presale/rounds');
    setRounds(res.rounds);
    setTickets(res.tickets);
  };

  useEffect(() => {
    loadPresale().catch(() => {});
  }, []);

  const handleBuyLots = async (round: PresaleRound, lotsCount: number): Promise<boolean> => {
    setNotice(null);
    setBusyId(round.id);
    const lots = Math.max(1, Math.floor(lotsCount));
    const lotSize = lotSizeOf(round);
    const feePerLot = Number(round.network_fee || 0);
    try {
      await apiFetch('/api/presale/buy', {
        method: 'POST',
        body: JSON.stringify({ round_id: round.id, lots_count: lots }),
      });
      setNotice({
        type: 'ok',
        text: `Applied for ${lots} lot${lots === 1 ? '' : 's'} of ${round.token_symbol} ($${formatUsd(lots * lotSize * round.lot_price)} lot value + $${formatUsd(lots * feePerLot)} network fee).`,
      });
      await Promise.all([loadPresale(), onRefresh()]);
      return true;
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const isEndedRound = (status: string) => ENDED_STATUSES.includes(status.toUpperCase());
  const isUpcomingRound = (status: string) => status.toUpperCase() === 'UPCOMING';
  const isOpenRound = (status: string) => status.toUpperCase() === 'OPEN';

  const activeRounds = useMemo(() => rounds.filter((r) => isOpenRound(r.status)), [rounds]);
  const upcomingRounds = useMemo(
    () => rounds.filter((r) => isUpcomingRound(r.status) || (!isOpenRound(r.status) && !isEndedRound(r.status))),
    [rounds]
  );
  const endedRounds = useMemo(() => rounds.filter((r) => isEndedRound(r.status)), [rounds]);

  const featuredRound = useMemo(() => {
    if (activeRounds.length === 0) return null;
    return [...activeRounds].sort((a, b) => {
      const pa = a.total_lots > 0 ? a.sold_lots / a.total_lots : 0;
      const pb = b.total_lots > 0 ? b.sold_lots / b.total_lots : 0;
      return pb - pa;
    })[0];
  }, [activeRounds]);

  const mySummaryByRound = useMemo(() => {
    const map = new Map<string, { lots: number; committed: number; winPayout: number; refunded: number }>();
    for (const t of tickets) {
      const cur = map.get(t.round_id) || { lots: 0, committed: 0, winPayout: 0, refunded: 0 };
      cur.lots += Number(t.lots_count || 0);
      cur.committed += Number(t.principal_paid || 0);
      if (t.result === 'WIN') cur.winPayout += Number(t.payout_amount || 0);
      if (t.result === 'LOSS') cur.refunded += Number(t.payout_amount || 0);
      map.set(t.round_id, cur);
    }
    return map;
  }, [tickets]);

  const totalLotsHeld = useMemo(() => tickets.reduce((s, t) => s + Number(t.lots_count || 0), 0), [tickets]);
  const totalCommitted = useMemo(() => tickets.reduce((s, t) => s + Number(t.principal_paid || 0), 0), [tickets]);
  const totalWinValue = useMemo(
    () => tickets.filter((t) => t.result === 'WIN').reduce((s, t) => s + Number(t.payout_amount || 0), 0),
    [tickets]
  );
  const winLots = useMemo(
    () => tickets.filter((t) => t.result === 'WIN').reduce((s, t) => s + Number(t.lots_count || 0), 0),
    [tickets]
  );
  const recentWinTickets = useMemo(
    () => [...tickets.filter((t) => t.result === 'WIN')].slice(0, 4),
    [tickets]
  );
  const roiPct = useMemo(() => {
    const settled = tickets.filter((t) => t.result === 'WIN' || t.result === 'LOSS');
    const principal = settled.reduce((s, t) => s + Number(t.principal_paid || 0), 0);
    const returned = settled.reduce((s, t) => s + Number(t.payout_amount || 0), 0);
    if (principal <= 0) return null;
    return ((returned - principal) / principal) * 100;
  }, [tickets]);

  const kycVerified = (user.kyc_status || '').toUpperCase() === 'VERIFIED';

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'DASHBOARD', label: 'Dashboard' },
    { key: 'ACTIVE', label: 'Active', count: activeRounds.length },
    { key: 'ENDED', label: 'Ended' },
    { key: 'UPCOMING', label: 'Upcoming' },
  ];

  const emptyFor = (key: TabKey): string =>
    key === 'ACTIVE'
      ? 'No live IPO offerings right now. New lot offerings will appear here once launched.'
      : key === 'UPCOMING'
        ? 'No upcoming IPOs scheduled right now.'
        : 'No ended IPOs yet.';

  const renderRoundList = (list: PresaleRound[], emptyKey: TabKey) =>
    list.length === 0 ? (
      <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-8 text-center text-sm text-on-surface-variant">
        {emptyFor(emptyKey)}
      </div>
    ) : (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {list.map((r) => (
          <IpoCard key={r.id} round={r} onApply={setApplyRound} mySummary={mySummaryByRound.get(r.id) || null} />
        ))}
      </div>
    );

  return (
    <div className="w-full pb-10 space-y-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FFD87F] to-[#F0B90B] text-[#1a1200] shrink-0">
            <span className="material-symbols-outlined text-[24px]">rocket_launch</span>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[21px] leading-[26px] font-bold tracking-tight text-on-surface">IPO Launchpad</h1>
              <span className="hidden min-[430px]:inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#171717] px-2 py-0.5 text-[10px] font-semibold text-on-surface-variant">
                <span className="material-symbols-outlined text-[12px]">language</span>
                Global
              </span>
            </div>
            <p className="text-[12px] leading-[16px] text-on-surface-variant">Lot-Based Token &amp; Equity Offerings</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setTab(tab === 'LOTS' ? 'DASHBOARD' : 'LOTS')}
          className={`inline-flex shrink-0 items-center gap-1.5 h-10 px-3.5 rounded-xl border text-[13px] font-semibold transition-colors ${
            tab === 'LOTS'
              ? 'border-[#F0B90B]/50 bg-[#F0B90B]/15 text-[#F0B90B]'
              : 'border-white/[0.07] bg-[#171717] text-on-surface hover:border-[#F0B90B]/40'
          }`}
        >
          <span className="material-symbols-outlined text-[19px]">confirmation_number</span>
          My Lots
          <span className="inline-flex min-w-[20px] h-5 items-center justify-center rounded-full bg-[#F0B90B] px-1 text-[11px] font-bold text-[#1a1200] font-mono-tabular">
            {totalLotsHeld}
          </span>
        </button>
      </div>

      {/* Error popup (project-wide) */}
      <ErrorPopupModal open={notice?.type === 'err'} message={notice?.text || ''} onClose={() => setNotice(null)} />
      {notice && notice.type === 'ok' && (
        <div className="border border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397] text-xs px-4 py-3 rounded-xl flex items-center justify-between gap-2">
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-white/[0.07] overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`relative shrink-0 px-3 sm:px-3.5 py-2.5 text-[13px] flex items-center gap-1.5 transition-colors ${
                active ? 'text-[#F0B90B] font-bold' : 'text-on-surface-variant hover:text-on-surface font-medium'
              }`}
            >
              {t.label}
              {typeof t.count === 'number' && (
                <span
                  className={`inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold font-mono-tabular ${
                    active ? 'bg-[#F0B90B] text-[#1a1200]' : 'bg-[#262626] text-on-surface-variant'
                  }`}
                >
                  {t.count}
                </span>
              )}
              {active && <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-[#F0B90B]" />}
            </button>
          );
        })}
      </div>

      {/* ================= DASHBOARD ================= */}
      {tab === 'DASHBOARD' && (
        <div className="space-y-5">
          {/* Portfolio summary card */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4 sm:p-5 shadow-[0_10px_26px_-22px_rgba(0,0,0,0.95)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-[0.12em] text-on-surface-variant">
                  Total Win Lot Value
                </div>
                <div className="mt-1 text-[28px] leading-[32px] font-extrabold font-mono-tabular tracking-tight text-on-surface">
                  ${formatUsd(totalWinValue)}
                </div>
                <div className="mt-1 text-[12px] font-medium text-on-surface-variant font-mono-tabular">
                  Invested ${formatUsd(totalCommitted)} · {totalLotsHeld} lot{totalLotsHeld === 1 ? '' : 's'} · {winLots} win lot
                  {winLots === 1 ? '' : 's'}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                {roiPct !== null && (
                  <span
                    className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold font-mono-tabular ${
                      roiPct >= 0 ? 'bg-[#3FE397]/15 text-[#3FE397]' : 'bg-[#ff3b3b]/15 text-[#ff8a8a]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[13px]">{roiPct >= 0 ? 'trending_up' : 'trending_down'}</span>
                    {roiPct >= 0 ? '+' : ''}
                    {roiPct.toFixed(1)}% ROI
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    kycVerified ? 'bg-[#F0B90B]/15 text-[#F0B90B]' : 'bg-[#262626] text-on-surface-variant'
                  }`}
                >
                  <span className="material-symbols-outlined text-[13px]">{kycVerified ? 'verified' : 'pending'}</span>
                  {kycVerified ? 'KYC Verified' : 'KYC Pending'}
                </span>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[
                { label: 'Active', value: activeRounds.length, target: 'ACTIVE' as TabKey },
                { label: 'Ended', value: endedRounds.length, target: 'ENDED' as TabKey },
                { label: 'Upcoming', value: upcomingRounds.length, target: 'UPCOMING' as TabKey },
              ].map((tile) => (
                <button
                  key={tile.label}
                  type="button"
                  onClick={() => setTab(tile.target)}
                  className="rounded-xl bg-[#171717] border border-white/[0.05] hover:border-[#F0B90B]/30 transition-colors px-3 py-2.5 text-left"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wide text-on-surface-variant">{tile.label}</div>
                  <div className="text-[17px] leading-[22px] font-extrabold font-mono-tabular text-on-surface">{tile.value}</div>
                </button>
              ))}
            </div>
            <div className="mt-3.5 rounded-xl border border-[#F0B90B]/25 bg-[#F0B90B]/[0.07] px-3.5 py-3">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[#F0B90B] text-[17px]">lightbulb</span>
                <span className="text-[12px] font-bold uppercase tracking-wide text-[#F0B90B]">
                  How Lot Allocation Works
                </span>
              </div>
              <ul className="mt-2 space-y-1.5">
                {[
                  'Apply for lots before the draw ends.',
                  'If you win, your tokens are credited after the draw.',
                  "If you don't win, your money is refunded to Claimable automatically.",
                ].map((point) => (
                  <li key={point} className="flex items-start gap-2 text-[12.5px] leading-[17px] text-on-surface">
                    <span className="material-symbols-outlined text-[#3FE397] text-[16px] shrink-0 mt-px">
                      check_circle
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Featured live IPO */}
          {featuredRound && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[#F0B90B] text-[19px]">local_fire_department</span>
                <h2 className="text-[15px] font-bold text-on-surface">Featured Live IPO</h2>
              </div>
              <IpoCard
                round={featuredRound}
                featured
                onApply={setApplyRound}
                mySummary={mySummaryByRound.get(featuredRound.id) || null}
              />
            </section>
          )}

          {/* Recent win lots */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[#F0B90B] text-[19px]">emoji_events</span>
                <h2 className="text-[15px] font-bold text-on-surface">Recent Win Lots</h2>
              </div>
              {tickets.length > 0 && (
                <button type="button" onClick={() => setTab('LOTS')} className="text-[12px] font-semibold text-[#F0B90B] hover:underline">
                  View all
                </button>
              )}
            </div>
            {recentWinTickets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-5 text-center text-[13px] text-on-surface-variant">
                No winning lots yet. Win lots from upcoming draws will appear here.
              </div>
            ) : (
              <div className="rounded-2xl border border-white/[0.07] bg-[#0d0d0d] divide-y divide-white/[0.05] overflow-hidden">
                {recentWinTickets.map((t) => (
                  <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                    <span className="inline-flex w-9 h-9 rounded-full bg-[#F0B90B]/15 text-[#F0B90B] items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[19px]">emoji_events</span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-semibold text-on-surface truncate">
                        {t.token_symbol}{' '}
                        <span className="text-on-surface-variant font-normal">
                          · {t.lots_count} lot{t.lots_count === 1 ? '' : 's'} won
                        </span>
                      </div>
                      <div className="text-[11px] text-on-surface-variant font-mono-tabular">
                        {formatDateTime(t.settled_at || t.created_at)}
                        {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                          <span className="text-[#F0B90B]"> · #{t.ticket_numbers.join(' · #')}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[14px] font-bold text-[#3FE397] font-mono-tabular">+${formatUsd(t.payout_amount)}</div>
                      <div className="text-[10px] text-on-surface-variant uppercase tracking-wide">Won</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>


        </div>
      )}

      {/* ================= ACTIVE ================= */}
      {tab === 'ACTIVE' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#3FE397] animate-pulse" />
            <h2 className="text-[15px] font-bold text-on-surface">Active IPOs</h2>
            <span className="text-[12px] text-on-surface-variant font-mono-tabular">({activeRounds.length})</span>
          </div>
          {renderRoundList(activeRounds, 'ACTIVE')}
        </div>
      )}

      {/* ================= ENDED ================= */}
      {tab === 'ENDED' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-on-surface-variant text-[19px]">flag</span>
            <h2 className="text-[15px] font-bold text-on-surface">Ended IPOs</h2>
            <span className="text-[12px] text-on-surface-variant font-mono-tabular">({endedRounds.length})</span>
          </div>
          {renderRoundList(endedRounds, 'ENDED')}
        </div>
      )}

      {/* ================= UPCOMING ================= */}
      {tab === 'UPCOMING' && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-[#F0B90B] text-[19px]">schedule</span>
            <h2 className="text-[15px] font-bold text-on-surface">Upcoming IPOs</h2>
            <span className="text-[12px] text-on-surface-variant font-mono-tabular">({upcomingRounds.length})</span>
          </div>
          {renderRoundList(upcomingRounds, 'UPCOMING')}
        </div>
      )}

      {/* ================= MY LOTS ================= */}
      {tab === 'LOTS' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[#F0B90B] text-[20px]">confirmation_number</span>
              <h2 className="text-[15px] font-bold text-on-surface">My Lots</h2>
              <span className="text-[12px] text-on-surface-variant font-mono-tabular">({totalLotsHeld} lots)</span>
            </div>
            <button type="button" onClick={() => setTab('DASHBOARD')} className="text-[12px] font-semibold text-[#F0B90B] hover:underline">
              Back to Dashboard
            </button>
          </div>
          {tickets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-8 text-center text-sm text-on-surface-variant">
              No lots applied yet. Browse the{' '}
              <button type="button" onClick={() => setTab('ACTIVE')} className="text-[#F0B90B] font-semibold hover:underline">
                Active IPOs
              </button>{' '}
              and apply for your first lot.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              {tickets.map((t) => (
                <div key={t.id} className="bg-[#0d0d0d] border border-white/[0.07] rounded-2xl p-3.5 flex items-center gap-3">
                  <CryptoIcon symbol={t.token_symbol} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[14px] font-bold text-on-surface truncate">
                      {t.token_symbol}{' '}
                      <span className="text-on-surface-variant font-normal text-[12px] font-mono-tabular">
                        · {t.lots_count} lot{t.lots_count === 1 ? '' : 's'}
                      </span>
                    </div>
                    {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                      <div className="truncate font-mono-tabular text-[11px] text-[#F0B90B]">
                        #{t.ticket_numbers.join(' · #')}
                      </div>
                    )}
                    <div className="text-[11px] text-on-surface-variant font-mono-tabular">{formatDateTime(t.created_at)}</div>
                    <div className="text-[11px] text-on-surface-variant font-mono-tabular">
                      Paid ${formatUsd(t.principal_paid)} · Fee ${formatUsd(t.fee_paid)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                        t.result === 'WIN'
                          ? 'bg-[#3FE397]/15 text-[#3FE397]'
                          : t.result === 'LOSS'
                            ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                            : 'bg-[#262626] text-on-surface-variant'
                      }`}
                    >
                      {t.result === 'WIN' ? 'Won' : t.result === 'LOSS' ? 'Refunded' : 'Pending'}
                    </span>
                    <div className="mt-1 font-bold text-on-surface font-mono-tabular text-[13px]">
                      {t.result === 'PENDING' ? `$${formatUsd(t.principal_paid)}` : `$${formatUsd(t.payout_amount)}`}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lot application modal */}
      {applyRound && (
        <LotApplyModal
          round={applyRound}
          balance={Number(user.main_balance || 0)}
          busy={busyId === applyRound.id}
          onClose={() => setApplyRound(null)}
          onConfirm={handleBuyLots}
        />
      )}
    </div>
  );
};
