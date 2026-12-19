import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Info,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { NepefyMark } from './NepefyLogo';
import type { PresaleRound, PresaleTicket, UserProfile } from '../types';

interface PresaleViewProps {
  user: UserProfile;
  markets?: unknown[];
  onRefresh: () => Promise<void>;
  onNavigate?: (tab: string) => void;
}

type IpoTab = 'open' | 'upcoming' | 'mybid' | 'draw' | 'ended' | 'guide';
type MarketFilter = 'ALL' | 'OPEN' | 'UPCOMING';
type BidFilter = 'ALL' | 'PENDING' | 'ALLOCATED' | 'REFUNDED';
type BidResult = 'PENDING' | 'WIN' | 'LOSS' | 'MIXED';

const ENDED_STATUSES = ['SETTLED', 'COMPLETED', 'ENDED', 'CLOSED'];

function isEndedStatus(status: string): boolean {
  return ENDED_STATUSES.includes(String(status || '').toUpperCase());
}

function isOpenRound(status: string): boolean {
  return String(status || '').toUpperCase() === 'OPEN';
}

function isUpcomingRound(status: string): boolean {
  return String(status || '').toUpperCase() === 'UPCOMING';
}

function lotSizeOf(r: PresaleRound): number {
  return Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
}

function perLotPriceOf(r: PresaleRound): number {
  return Number((lotSizeOf(r) * Number(r.lot_price || 0)).toFixed(2));
}

function minLotsOf(r: PresaleRound): number {
  return Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);
}

function maxLotsFor(r: PresaleRound): number {
  const remaining = Math.max(0, Number(r.total_lots || 0) - Number(r.sold_lots || 0));
  const minLots = minLotsOf(r);
  const schemaMax =
    r.max_lots && Number(r.max_lots) >= minLots ? Math.floor(Number(r.max_lots)) : remaining;
  return Math.max(0, Math.min(remaining, schemaMax));
}

function feePerLotOf(r: PresaleRound): number {
  return Math.max(0, Number(r.network_fee || 0));
}

function demandOf(r: PresaleRound): number {
  const total = Number(r.total_lots || 0);
  return total > 0 ? Number(r.sold_lots || 0) / total : 0;
}

function issueSizeOf(r: PresaleRound): number {
  const explicit = Number(r.total_issue_size || 0);
  if (explicit > 0) return explicit;
  return Number(r.total_lots || 0) * perLotPriceOf(r);
}

function gainPctOf(r: PresaleRound): number {
  const perLot = perLotPriceOf(r);
  const payout = Number(r.projected_win_payout || 0);
  return perLot > 0 ? ((payout - perLot) / perLot) * 100 : 0;
}

function fmtNum(value: number): string {
  return Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function moneyShort(value: number): string {
  const num = Number(value || 0);
  return `$${formatUsd(num, Number.isInteger(num) ? 0 : 2)}`;
}

function shortDate(iso?: string | null): string {
  if (!iso) return 'TBA';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBA';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = Math.max(0, targetMs - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    return `${d}d ${h % 24}h ${m}m`;
  }
  return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

function makeIdemKey(roundId: string, lots: number): string {
  return `${roundId}:${lots}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
}

interface GroupedBid {
  key: string;
  roundId: string;
  round?: PresaleRound;
  tickets: PresaleTicket[];
  lots: number;
  principal: number;
  fee: number;
  shares: number;
  pricePerShare: number;
  createdAt: string;
  result: BidResult;
  bidId: string;
}

function groupTickets(
  tickets: PresaleTicket[],
  roundById: Map<string, PresaleRound>
): GroupedBid[] {  const map = new Map<string, PresaleTicket[]>();
  for (const t of tickets) {
    const key = `${t.round_id}::${t.created_at}`;
    const list = map.get(key);
    if (list) list.push(t);
    else map.set(key, [t]);
  }

  const out: GroupedBid[] = [];
  for (const [key, list] of map) {
    const first = list[0];
    const round = roundById.get(first.round_id);
    const lots = list.reduce((sum, t) => sum + Number(t.lots_count || 0), 0);
    const principal = list.reduce((sum, t) => sum + Number(t.principal_paid || 0), 0);
    const fee = list.reduce((sum, t) => sum + Number(t.fee_paid || 0), 0);
    const lotSize = round ? lotSizeOf(round) : Math.max(1, Number(first.tokens_per_lot || 1));
    const pricePerShare = round ? Number(round.lot_price || 0) : Number(first.lot_price || 0);
    const hasWin = list.some((t) => t.result === 'WIN');
    const hasLoss = list.some((t) => t.result === 'LOSS');
    const hasPending = list.some((t) => t.result === 'PENDING');
    const result: BidResult = hasPending
      ? 'PENDING'
      : hasWin && hasLoss
        ? 'MIXED'
        : hasWin
          ? 'WIN'
          : 'LOSS';
    out.push({
      key,
      roundId: first.round_id,
      round,
      tickets: list,
      lots,
      principal,
      fee,
      shares: lots * lotSize,
      pricePerShare,
      createdAt: first.created_at,
      result,
      bidId: first.id,
    });
  }
  return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

function bidStatusMeta(result: BidResult): { label: string; cls: string } {
  if (result === 'PENDING') {
    return { label: 'Pending', cls: 'border-[#F0B90B]/25 bg-[#F0B90B]/15 text-[#F0B90B]' };
  }
  if (result === 'WIN') {
    return { label: 'Allocated', cls: 'border-[#3FE397]/30 bg-[#3FE397]/15 text-[#3FE397]' };
  }
  if (result === 'MIXED') {
    return {
      label: 'Partially Allocated',
      cls: 'border-[#3FE397]/30 bg-[#3FE397]/15 text-[#3FE397]',
    };
  }
  return { label: 'Refunded', cls: 'border-[#262626] bg-[#171717] text-[#D3C5AC]' };
}

/* -------------------------------------------------------------------------- */
/*  Apply modal                                                               */
/* -------------------------------------------------------------------------- */

interface ApplyBidModalProps {
  round: PresaleRound;
  balance: number;
  accountId: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (round: PresaleRound, lots: number, idempotencyKey: string) => Promise<boolean>;
}

const ApplyBidModal: React.FC<ApplyBidModalProps> = ({
  round,
  balance,
  accountId,
  busy,
  onClose,
  onSubmit,
}) => {
  const lotSize = lotSizeOf(round);
  const perLot = perLotPriceOf(round);
  const feePerLot = feePerLotOf(round);
  const minLots = minLotsOf(round);
  const maxAllowed = maxLotsFor(round);
  const schemaMaxLots =
    round.max_lots && Number(round.max_lots) >= minLots
      ? Math.floor(Number(round.max_lots))
      : maxAllowed;

  const [lots, setLots] = useState(() => {
    if (maxAllowed <= 0) return minLots;
    return Math.min(maxAllowed, Math.max(minLots, minLots));
  });
  const [agreed, setAgreed] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const idemRef = useRef('');

  useEffect(() => {
    idemRef.current = makeIdemKey(round.id, lots);
  }, [round.id, lots]);

  const presetLots = useMemo(() => {
    if (maxAllowed <= 0) return [] as number[];
    const candidates = [minLots, minLots * 2, minLots * 5, minLots * 10]
      .map((n) => Math.min(Math.floor(n), maxAllowed))
      .filter((n) => n >= minLots && n <= maxAllowed);
    return Array.from(new Set(candidates)).slice(0, 4);
  }, [minLots, maxAllowed]);

  const setLotsClamped = (next: number) => {
    if (maxAllowed <= 0) return;
    setLots(Math.min(maxAllowed, Math.max(minLots, Math.floor(next))));
  };

  const shares = lots * lotSize;
  const subTotal = Number((lots * perLot).toFixed(2));
  const fee = Number((lots * feePerLot).toFixed(2));
  const totalPayable = Number((subTotal + fee).toFixed(2));

  const validation = !isOpenRound(round.status)
    ? 'This offering is not open for subscription.'
    : maxAllowed <= 0
      ? 'This offering is sold out.'
      : lots < minLots
        ? `Minimum ${minLots} lot${minLots === 1 ? '' : 's'} per subscription.`
        : lots > maxAllowed
          ? `Maximum ${maxAllowed} lot${maxAllowed === 1 ? '' : 's'} available.`
          : totalPayable > balance
            ? 'Insufficient Available Balance.'
            : !agreed
              ? 'Please accept the Terms & Conditions to proceed.'
              : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || submitting || validation) return;
    setSubmitting(true);
    try {
      await onSubmit(round, lots, idemRef.current);
    } finally {
      setSubmitting(false);
    }
  };

  const disabled = busy || submitting || Boolean(validation);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ipo-apply-title"
    >
      <button
        type="button"
        aria-label="Close apply modal"
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-sm"
      />
      <div className="relative max-h-[90dvh] w-full max-w-[430px] overflow-y-auto rounded-t-[24px] border border-[#262626] bg-[#0d0d0d] p-5 pb-7 shadow-[0_24px_70px_rgba(0,0,0,0.9)] sm:rounded-2xl sm:pb-5">
        <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-[#262626] sm:hidden" />

        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-block rounded-full bg-[#F0B90B]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]">
              {round.status} • {round.token_symbol}
            </span>
            <h3
              id="ipo-apply-title"
              className="mt-1 truncate font-display text-lg font-bold text-[#E2E2EA]"
            >
              {round.token_name || round.token_symbol}
            </h3>
            <p className="text-xs text-[#D3C5AC]">
              Issue Price: ${formatUsd(Number(round.lot_price || 0))} • Lot Size: {fmtNum(lotSize)}{' '}
              Shares
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#D3C5AC] transition hover:text-[#E2E2EA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1.5 block text-[11px] font-medium text-[#D3C5AC]">
              Account / BO ID
            </label>
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#0a0a0a] px-3.5 py-2.5">
              <span className="truncate font-mono text-xs text-[#E2E2EA]">{accountId}</span>
              <span className="shrink-0 rounded-full border border-[#3FE397]/30 bg-[#3FE397]/10 px-2 py-0.5 text-[9px] font-bold text-[#3FE397]">
                Primary
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-[#262626] bg-[#0a0a0a] p-3.5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#D3C5AC]">Select Shares Quantity</span>
              <span className="truncate text-xs font-semibold text-[#F0B90B]">
                {lots} Lot{lots === 1 ? '' : 's'} ({fmtNum(shares)} Shares)
              </span>
            </div>

            <div className="mb-3 flex items-center justify-between gap-3">
              <button
                type="button"
                aria-label="Decrease lots"
                disabled={lots <= minLots || maxAllowed <= 0}
                onClick={() => setLotsClamped(lots - 1)}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#E2E2EA] transition hover:border-[#F0B90B]/50 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <div className="min-w-0 text-center">
                <span className="font-display text-2xl font-extrabold text-[#E2E2EA]">
                  {fmtNum(shares)}
                </span>
                <span className="block text-[10px] text-[#9B8F79]">Shares</span>
              </div>
              <button
                type="button"
                aria-label="Increase lots"
                disabled={lots >= maxAllowed || maxAllowed <= 0}
                onClick={() => setLotsClamped(lots + 1)}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#262626] bg-[#171717] text-[#E2E2EA] transition hover:border-[#F0B90B]/50 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            {presetLots.length > 0 && (
              <div className="grid grid-cols-4 gap-1.5">
                {presetLots.map((preset) => {
                  const active = preset === lots;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLotsClamped(preset)}
                      title={`${preset} Lot${preset === 1 ? '' : 's'}`}
                      className={`rounded-lg border py-1.5 text-[10px] font-semibold transition ${
                        active
                          ? 'border-[#F0B90B] bg-[#F0B90B] font-bold text-[#1a1200]'
                          : 'border-[#262626] bg-[#171717] text-[#D3C5AC] hover:border-[#F0B90B]/40'
                      }`}
                    >
                      {fmtNum(preset * lotSize)} Sh
                    </button>
                  );
                })}
              </div>
            )}

            <p className="mt-2.5 text-[10px] text-[#9B8F79]">
              Min {minLots} lot{minLots === 1 ? '' : 's'} • Max {maxAllowed} lot
              {maxAllowed === 1 ? '' : 's'} available
              {schemaMaxLots > 0 ? ` (limit ${schemaMaxLots})` : ''}
            </p>
          </div>

          <div className="space-y-2 rounded-2xl border border-[#F0B90B]/25 bg-[#0a0a0a] p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2 text-[#D3C5AC]">
              <span>Subtotal</span>
              <span className="font-semibold text-[#E2E2EA]">${formatUsd(subTotal)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[#D3C5AC]">
              <span>Service Fee</span>
              <span className="font-semibold text-[#E2E2EA]">${formatUsd(fee)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[#D3C5AC]">
              <span>Available Balance</span>
              <span className="font-semibold text-[#3FE397]">${formatUsd(balance)}</span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#262626] pt-2">
              <span className="font-semibold text-[#E2E2EA]">Total Payable</span>
              <span className="font-display text-base font-extrabold text-[#F0B90B]">
                ${formatUsd(totalPayable)}
              </span>
            </div>
          </div>

          <label className="flex cursor-pointer select-none items-start gap-2.5">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded accent-[#F0B90B]"
            />
            <span className="text-[10px] leading-relaxed text-[#D3C5AC]">
              I confirm that I have reviewed the offering terms and authorize the platform to lock
              the total payable amount in escrow until allotment completion.
            </span>
          </label>

          {validation && (
            <p role="alert" className="text-[11px] font-medium text-[#FF4D4D]">
              {validation}
            </p>
          )}

          <button
            type="submit"
            disabled={disabled}
            className="w-full rounded-xl bg-[#F0B90B] py-3.5 font-display text-sm font-extrabold text-[#1a1200] shadow-[0_6px_24px_rgba(240,185,11,0.28)] transition hover:bg-[#FFD87F] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy || submitting ? 'Submitting...' : 'Submit Bid'}
          </button>
        </form>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Offering details modal                                                    */
/* -------------------------------------------------------------------------- */

interface IpoDetailsModalProps {
  round: PresaleRound;
  reminded: boolean;
  onClose: () => void;
  onApply: () => void;
  onNotify: () => void;
}

const IpoDetailsModal: React.FC<IpoDetailsModalProps> = ({
  round,
  reminded,
  onClose,
  onApply,
  onNotify,
}) => {
  const open = isOpenRound(round.status);
  const upcoming = isUpcomingRound(round.status);
  const lotSize = lotSizeOf(round);
  const perLot = perLotPriceOf(round);
  const minLots = minLotsOf(round);
  const maxLots = maxLotsFor(round);
  const demand = demandOf(round);
  const progressPct = Math.min(100, Math.max(0, Math.round(demand * 100)));
  const gain = gainPctOf(round);
  const code = (round.token_symbol || 'IPO').slice(0, 2).toUpperCase();

  const highlights: { label: string; value: string }[] = [
    { label: 'Issue Price', value: `$${formatUsd(Number(round.lot_price || 0))}` },
    { label: 'Lot Size', value: `${fmtNum(lotSize)} Shares` },
    { label: 'Min / Max Lots', value: `${minLots} / ${maxLots > 0 ? maxLots : '—'}` },
    { label: 'Issue Size', value: `$${formatUsd(issueSizeOf(round), 0)}` },
    {
      label: 'Projected Win Payout',
      value: `$${formatUsd(Number(round.projected_win_payout || 0))}`,
    },
    { label: 'Network Fee / Lot', value: `$${formatUsd(feePerLotOf(round))}` },
  ];

  const timeline = [
    { label: 'Subscription Open', date: round.start_at, dot: 'bg-[#F0B90B]' },
    { label: 'Subscription Close', date: round.end_at, dot: 'bg-[#3FE397]' },
    { label: 'Allotment Draw', date: round.draw_date, dot: 'bg-[#60A5FA]' },
    { label: 'Listing', date: round.listing_date, dot: 'bg-[#D3C5AC]' },
  ].filter((t) => Boolean(t.date));

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ipo-details-title"
    >
      <button
        type="button"
        aria-label="Close details"
        onClick={onClose}
        className="absolute inset-0 bg-black/75 backdrop-blur-sm"
      />
      <div className="relative max-h-[90dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-t-[24px] border border-[#262626] bg-[#0d0d0d] p-5 pb-7 shadow-[0_24px_70px_rgba(0,0,0,0.9)] sm:rounded-2xl sm:border-[#F0B90B]/25 sm:pb-5">
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[#262626] sm:hidden" />

        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#F0B90B]/30 bg-[#0a0a0a] font-display text-base font-extrabold text-[#F0B90B]">
              {round.logo_url ? (
                <img
                  src={round.logo_url}
                  alt={round.token_name || round.token_symbol}
                  className="h-full w-full object-cover"
                />
              ) : (
                code
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3
                  id="ipo-details-title"
                  className="truncate font-display text-lg font-bold text-[#E2E2EA]"
                >
                  {round.token_name || round.token_symbol}
                </h3>
                <span className="rounded bg-[#171717] px-2 py-0.5 text-[10px] font-bold text-[#D3C5AC]">
                  {round.token_symbol}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#9B8F79]">
                Token Launch •{' '}
                <span className={open ? 'text-[#F0B90B]' : 'text-[#3FE397]'}>
                  {open ? 'Live Subscription' : upcoming ? 'Upcoming' : round.status}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#D3C5AC] transition hover:text-[#E2E2EA]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl border border-[#262626] bg-[#0a0a0a]/70 p-3.5 text-xs leading-relaxed text-[#D3C5AC]">
          <span className="font-semibold text-[#E2E2EA]">{round.token_name || round.token_symbol}</span>{' '}
          is offered through Nepefy Token Launch. Bids are placed in lots, funds stay locked in
          escrow until the allotment draw, and unallocated amounts are refunded automatically.
        </div>

        <div>
          <h4 className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]">
            <Info className="h-3.5 w-3.5" /> Offering Highlights
          </h4>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {highlights.map((h) => (
              <div
                key={h.label}
                className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3 text-center"
              >
                <div className="text-[10px] text-[#9B8F79]">{h.label}</div>
                <div className="mt-0.5 font-display text-sm font-bold text-[#E2E2EA]">
                  {h.value}
                </div>
              </div>
            ))}
          </div>
        </div>

        {timeline.length > 0 && (
          <div>
            <h4 className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]">
              <CalendarDays className="h-3.5 w-3.5" /> IPO Timeline
            </h4>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {timeline.map((t) => (
                <div key={t.label} className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold text-[#D3C5AC]">
                    <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} />
                    {t.label}
                  </div>
                  <div className="mt-1 text-xs font-semibold text-[#E2E2EA]">
                    {shortDate(t.date)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <h4 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]">
            Subscription Snapshot
          </h4>
          <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="text-[#9B8F79]">Demand</span>
              <span className="font-bold text-[#F0B90B]">{demand.toFixed(2)}x Subscribed</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]">
              <div
                className="h-full rounded-full bg-[#F0B90B] transition-all duration-500"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-center text-[11px]">
              <div>
                <div className="text-[9px] uppercase text-[#9B8F79]">Total Lots</div>
                <div className="font-bold text-[#E2E2EA]">{fmtNum(Number(round.total_lots || 0))}</div>
              </div>
              <div>
                <div className="text-[9px] uppercase text-[#9B8F79]">Subscribed</div>
                <div className="font-bold text-[#E2E2EA]">{fmtNum(Number(round.sold_lots || 0))}</div>
              </div>
              <div>
                <div className="text-[9px] uppercase text-[#9B8F79]">Est. Gain / Lot</div>
                <div className={`font-bold ${gain >= 0 ? 'text-[#3FE397]' : 'text-[#FF4D4D]'}`}>
                  {gain >= 0 ? '+' : ''}
                  {gain.toFixed(1)}%
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-[#262626] pt-4">
          <p className="min-w-0 flex-1 text-[10px] leading-relaxed text-[#9B8F79]">
            <ShieldCheck className="mr-1 inline h-3 w-3 text-[#3FE397]" />
            Funds are held in escrow and released on allotment or refund.
          </p>
          {open ? (
            <button
              type="button"
              onClick={onApply}
              className="shrink-0 rounded-xl bg-[#F0B90B] px-5 py-2.5 text-xs font-extrabold text-[#1a1200] transition hover:bg-[#FFD87F]"
            >
              Apply Now
            </button>
          ) : upcoming ? (
            <button
              type="button"
              onClick={onNotify}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-extrabold transition ${
                reminded
                  ? 'border border-[#3FE397]/40 bg-[#3FE397]/15 text-[#3FE397]'
                  : 'bg-[#F0B90B] text-[#1a1200] hover:bg-[#FFD87F]'
              }`}
            >
              {reminded ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
              {reminded ? 'Reminder Set' : 'Notify Me'}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Main view                                                                 */
/* -------------------------------------------------------------------------- */

export const PresaleView: React.FC<PresaleViewProps> = ({ user, onRefresh }) => {
  const [rounds, setRounds] = useState<PresaleRound[]>([]);
  const [tickets, setTickets] = useState<PresaleTicket[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tab, setTab] = useState<IpoTab>('open');
  const [search, setSearch] = useState('');
  const [upcomingSearch, setUpcomingSearch] = useState('');
  const [filter, setFilter] = useState<MarketFilter>('ALL');
  const [bidFilter, setBidFilter] = useState<BidFilter>('ALL');
  const [hideBalance, setHideBalance] = useState(false);
  const [applyRound, setApplyRound] = useState<PresaleRound | null>(null);
  const [detailRound, setDetailRound] = useState<PresaleRound | null>(null);
  const [reminders, setReminders] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [boInput, setBoInput] = useState('');
  const [boBanner, setBoBanner] = useState<{
    allocatedLots: number;
    allocatedUsd: number;
    pendingDraws: number;
  } | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const now = useNow(1000);
  const accountId = String(user.uid || user.id || '');

  useEffect(() => {
    setBoInput(accountId);
  }, [accountId]);

  const showNotice = useCallback((type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 3400);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    []
  );

  const loadPresale = useCallback(async () => {
    try {
      const res = await apiFetch<{ rounds: PresaleRound[]; tickets: PresaleTicket[] }>(
        '/api/presale/rounds'
      );
      setRounds(Array.isArray(res.rounds) ? res.rounds : []);
      setTickets(Array.isArray(res.tickets) ? res.tickets : []);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    loadPresale().catch(() => {});
  }, [loadPresale]);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await Promise.all([loadPresale(), onRefresh().catch(() => {})]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleConfirmBuy = async (
    round: PresaleRound,
    lots: number,
    idem: string
  ): Promise<boolean> => {
    if (busyId) return false;
    setBusyId(round.id);
    try {
      await apiFetch('/api/presale/buy', {
        method: 'POST',
        body: JSON.stringify({
          round_id: round.id,
          lots_count: lots,
          idempotency_key: idem || undefined,
        }),
      });
      await Promise.all([loadPresale(), onRefresh().catch(() => {})]);
      setApplyRound(null);
      setTab('mybid');
      showNotice(
        'ok',
        `Bid placed for ${lots} lot${lots === 1 ? '' : 's'} of ${round.token_name || round.token_symbol}.`
      );
      return true;
    } catch (err: any) {
      showNotice('err', err?.message || 'Failed to submit bid.');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const roundById = useMemo(() => new Map(rounds.map((r) => [r.id, r])), [rounds]);

  const groupedBids = useMemo(() => groupTickets(tickets, roundById), [tickets, roundById]);

  const marketRounds = useMemo(() => {
    const list = rounds.filter((r) => !isEndedStatus(r.status));
    return [...list].sort((a, b) => {
      const openDelta = Number(isOpenRound(b.status)) - Number(isOpenRound(a.status));
      if (openDelta !== 0) return openDelta;
      return Date.parse(b.created_at || '') - Date.parse(a.created_at || '');
    });
  }, [rounds]);

  const endedRounds = useMemo(
    () =>
      rounds
        .filter((r) => isEndedStatus(r.status))
        .sort((a, b) => Date.parse(b.draw_date || b.created_at || '') - Date.parse(a.draw_date || a.created_at || '')),
    [rounds]
  );

  const filteredRounds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return marketRounds.filter((r) => {
      const matchFilter =
        filter === 'ALL' ||
        (filter === 'OPEN' ? isOpenRound(r.status) : !isOpenRound(r.status));
      const matchSearch =
        !q ||
        String(r.token_name || '').toLowerCase().includes(q) ||
        String(r.token_symbol || '').toLowerCase().includes(q);
      return matchFilter && matchSearch;
    });
  }, [marketRounds, filter, search]);

  const upcomingRounds = useMemo(
    () =>
      rounds
        .filter((r) => isUpcomingRound(r.status) && !isEndedStatus(r.status))
        .sort((a, b) => Date.parse(a.start_at || '') - Date.parse(b.start_at || '')),
    [rounds]
  );

  const filteredUpcoming = useMemo(() => {
    const q = upcomingSearch.trim().toLowerCase();
    if (!q) return upcomingRounds;
    return upcomingRounds.filter(
      (r) =>
        String(r.token_name || '').toLowerCase().includes(q) ||
        String(r.token_symbol || '').toLowerCase().includes(q)
    );
  }, [upcomingRounds, upcomingSearch]);

  const openRounds = useMemo(
    () => rounds.filter((r) => isOpenRound(r.status) && !isEndedStatus(r.status)),
    [rounds]
  );

  const pulse = useMemo(() => {
    const issueSize = openRounds.reduce((sum, r) => sum + issueSizeOf(r), 0);
    const avgSub =
      openRounds.length > 0
        ? openRounds.reduce((sum, r) => sum + demandOf(r), 0) / openRounds.length
        : 0;
    return {
      issueSize,
      avgSub,
      count: openRounds.length,
      sentiment: avgSub >= 1 ? 'High Demand' : avgSub > 0.4 ? 'Balanced' : 'Early Stage',
      tone: avgSub >= 1 ? 'text-[#3FE397]' : avgSub > 0.4 ? 'text-[#F0B90B]' : 'text-[#D3C5AC]',
    };
  }, [openRounds]);

  const calendarEvents = useMemo(() => {
    type CalEvent = { key: string; label: string; name: string; date: string; dot: string; ts: number };
    const list: CalEvent[] = [];
    for (const r of rounds) {
      if (isEndedStatus(r.status)) continue;
      const name = r.token_name || r.token_symbol;
      const push = (label: string, date: string | null | undefined, dot: string) => {
        if (!date) return;
        const ts = Date.parse(date);
        if (!Number.isFinite(ts)) return;
        list.push({ key: `${r.id}-${label}`, label, name, date, dot, ts });
      };
      push('Subscription Open', r.start_at, 'bg-[#F0B90B]');
      push('Subscription Close', r.end_at, 'bg-[#3FE397]');
      push('Allotment Draw', r.draw_date, 'bg-[#60A5FA]');
      push('Listing Day', r.listing_date, 'bg-[#D3C5AC]');
    }
    const upcoming = list.filter((e) => e.ts >= now).sort((a, b) => a.ts - b.ts);
    return (upcoming.length > 0 ? upcoming : list.sort((a, b) => b.ts - a.ts)).slice(0, 5);
  }, [rounds, now]);

  const filteredBids = useMemo(
    () =>
      groupedBids.filter((g) => {
        if (bidFilter === 'ALL') return true;
        if (bidFilter === 'PENDING') return g.result === 'PENDING';
        if (bidFilter === 'ALLOCATED') return g.result === 'WIN' || g.result === 'MIXED';
        return g.result === 'LOSS';
      }),
    [groupedBids, bidFilter]
  );

  const remindedCount = useMemo(
    () => Object.values(reminders).filter(Boolean).length,
    [reminders]
  );

  const utcClock = useMemo(() => new Date(now).toISOString().slice(11, 19), [now]);

  const toggleReminder = (round: PresaleRound) => {
    const on = !reminders[round.id];
    setReminders((prev) => ({ ...prev, [round.id]: on }));
    showNotice(
      'ok',
      on
        ? `Reminder set for ${round.token_name || round.token_symbol}.`
        : `Reminder removed for ${round.token_name || round.token_symbol}.`
    );
  };

  const pendingTickets = useMemo(() => tickets.filter((t) => t.result === 'PENDING'), [tickets]);
  const winTickets = useMemo(() => tickets.filter((t) => t.result === 'WIN'), [tickets]);
  const lossTickets = useMemo(() => tickets.filter((t) => t.result === 'LOSS'), [tickets]);

  const lockedBalance = useMemo(
    () =>
      pendingTickets.reduce(
        (sum, t) => sum + Number(t.principal_paid || 0) + Number(t.fee_paid || 0),
        0
      ),
    [pendingTickets]
  );

  const activeBidsCount = useMemo(
    () => groupedBids.filter((g) => g.result === 'PENDING').length,
    [groupedBids]
  );

  const totalAllocated = useMemo(
    () => winTickets.reduce((sum, t) => sum + Number(t.payout_amount || 0), 0),
    [winTickets]
  );

  const settledTicketsCount = winTickets.length + lossTickets.length;
  const winRatePct =
    settledTicketsCount > 0 ? (winTickets.length / settledTicketsCount) * 100 : null;

  const availableBalance = Number(user.main_balance || 0);
  const masked = (value: string) => (hideBalance ? '••••••' : value);

  const resultGroups = useMemo(() => {
    const map = new Map<string, PresaleTicket[]>();
    for (const t of tickets) {
      const list = map.get(t.round_id);
      if (list) list.push(t);
      else map.set(t.round_id, [t]);
    }
    return Array.from(map.entries())
      .map(([roundId, list]) => {
        const round = roundById.get(roundId);
        const win = list.filter((t) => t.result === 'WIN');
        const loss = list.filter((t) => t.result === 'LOSS');
        const pending = list.filter((t) => t.result === 'PENDING');
        const lotSize = round ? lotSizeOf(round) : Math.max(1, Number(list[0]?.tokens_per_lot || 1));
        const appliedShares = list.reduce(
          (sum, t) => sum + Number(t.lots_count || 0) * lotSize,
          0
        );
        const outcome = pending.length > 0
          ? win.length + loss.length > 0
            ? 'Partially Settled'
            : 'Draw Upcoming'
          : win.length > 0
            ? loss.length > 0
              ? 'Partially Allocated'
              : 'Allocated'
            : 'Refunded';
        const kind: 'pending' | 'win' | 'loss' =
          pending.length > 0 ? 'pending' : win.length > 0 ? 'win' : 'loss';
        return {
          roundId,
          name: round?.token_name || list[0]?.token_name || round?.token_symbol || roundId,
          symbol: round?.token_symbol || list[0]?.token_symbol || '',
          drawDate: round?.draw_date || list[0]?.draw_date || null,
          outcome,
          kind,
          appliedShares,
          allocatedAmount: win.reduce((sum, t) => sum + Number(t.payout_amount || 0), 0),
          refundAmount: loss.reduce((sum, t) => sum + Number(t.payout_amount || 0), 0),
          hasWin: win.length > 0,
          hasLoss: loss.length > 0,
          hasPending: pending.length > 0,
          latest: Math.max(...list.map((t) => Date.parse(t.created_at || '') || 0)),
        };
      })
      .sort((a, b) => b.latest - a.latest);
  }, [tickets, roundById]);

  const avgEndedReturn = useMemo(() => {
    if (endedRounds.length === 0) return null;
    return endedRounds.reduce((sum, r) => sum + gainPctOf(r), 0) / endedRounds.length;
  }, [endedRounds]);

  const bestEnded = useMemo(() => {
    if (endedRounds.length === 0) return null;
    return endedRounds.reduce(
      (best, r) => (gainPctOf(r) > gainPctOf(best) ? r : best),
      endedRounds[0]
    );
  }, [endedRounds]);

  const positiveEndedCount = useMemo(
    () => endedRounds.filter((r) => gainPctOf(r) >= 0).length,
    [endedRounds]
  );

  const handleBoCheck = () => {
    const value = boInput.trim();
    const matchesAccount =
      value.length > 0 &&
      (value === accountId ||
        value === String(user.id) ||
        value.toLowerCase() === String(user.email || '').toLowerCase());
    if (!matchesAccount) {
      setBoBanner(null);
      showNotice('err', 'No allotment found for this Account / BO ID.');
      return;
    }
    setBoBanner({
      allocatedLots: winTickets.length,
      allocatedUsd: totalAllocated,
      pendingDraws: groupedBids.filter((g) => g.result === 'PENDING').length,
    });
    showNotice('ok', 'Account lookup completed.');
  };

  const tabs: { key: IpoTab; label: string; badge?: number }[] = [
    { key: 'open', label: 'Open Market' },
    { key: 'upcoming', label: 'Upcoming', badge: upcomingRounds.length },
    { key: 'mybid', label: 'My Bids', badge: groupedBids.length },
    { key: 'draw', label: 'Draw & Results' },
    { key: 'ended', label: 'Ended IPOs' },
    { key: 'guide', label: 'IPO Guide & Rules' },
  ];

  const filterPills: { key: MarketFilter; label: string }[] = [
    { key: 'ALL', label: `All (${marketRounds.length})` },
    { key: 'OPEN', label: 'Live' },
    { key: 'UPCOMING', label: 'Upcoming' },
  ];

  if (!loaded) {
    return (
      <div
        className="mx-auto w-full max-w-[540px] space-y-4 pb-10 lg:max-w-none"
        aria-busy="true"
        aria-label="Loading IPO Share Management"
      >
        <div className="flex items-center gap-2.5 border-b border-[#262626] pb-3.5">
          <div className="h-9 w-9 animate-pulse rounded-xl bg-[#171717]" />
          <div className="space-y-1.5">
            <div className="h-4 w-40 animate-pulse rounded bg-[#171717]" />
            <div className="h-2.5 w-28 animate-pulse rounded bg-[#111111]" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[86px] animate-pulse rounded-2xl border border-[#262626] bg-[#0d0d0d]"
            />
          ))}
        </div>
        <div className="h-10 animate-pulse rounded-xl border border-[#262626] bg-[#0d0d0d]" />
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-[210px] animate-pulse rounded-2xl border border-[#262626] bg-[#0d0d0d]"
            />
          ))}
        </div>
      </div>
    );
  }

  if (loadError && rounds.length === 0) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
        <p className="text-sm font-semibold text-[#E2E2EA]">
          Could not load IPO Share Management data.
        </p>
        <p className="text-xs text-[#9B8F79]">Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => {
            setLoaded(false);
            loadPresale().catch(() => {});
          }}
          className="rounded-full bg-[#F0B90B] px-5 py-2 text-xs font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[540px] space-y-4 pb-10 lg:max-w-none">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 border-b border-[#262626] pb-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#F0B90B]/25 bg-[#0a0a0a] shadow-[0_0_16px_rgba(240,185,11,0.18)]">
            <NepefyMark size={26} />
          </div>
          <div className="min-w-0">
            <h1 className="truncate font-display text-[15px] font-extrabold leading-tight tracking-wide text-[#E2E2EA] lg:text-lg">
              NEPEFY <span className="text-[#F0B90B]">IPO</span>{' '}
              <span className="ml-0.5 text-[11px] font-semibold text-[#D3C5AC] lg:text-xs">
                Share Management
              </span>
            </h1>
            <p className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-[#9B8F79]">
              Token Launch · Primary Markets
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="hidden items-center gap-1.5 rounded-full border border-[#262626] bg-[#0a0a0a] px-3 py-1 font-mono text-[10px] font-semibold text-[#D3C5AC] md:inline-flex">
            <Clock className="h-3 w-3 text-[#F0B90B]" />
            {utcClock} UTC
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-2.5 py-1 text-[10px] font-bold text-[#F0B90B]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#F0B90B]" />
            USD
          </span>
          <button
            type="button"
            onClick={() => setHideBalance((v) => !v)}
            aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
            title={hideBalance ? 'Show Balance' : 'Hide Balance'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#D3C5AC] transition hover:text-[#F0B90B]"
          >
            {hideBalance ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            aria-label="Refresh IPO data"
            title="Refresh"
            disabled={refreshing}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#D3C5AC] transition hover:text-[#F0B90B] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Portfolio Summary */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#9B8F79]">
            Portfolio Summary
          </h2>
          <button
            type="button"
            onClick={() => setHideBalance((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#F0B90B]/20 bg-[#F0B90B]/10 px-2.5 py-1 text-[10px] font-semibold text-[#F0B90B] transition hover:border-[#F0B90B]/50"
          >
            {hideBalance ? 'Show Balance' : 'Hide Balance'}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
          <div className="relative overflow-hidden rounded-2xl border border-[#F0B90B]/30 bg-[#0d0d0d] p-3.5">
            <div className="pointer-events-none absolute -right-4 -top-4 h-16 w-16 rounded-full bg-[#F0B90B]/10 blur-xl" />
            <div className="mb-1.5 flex items-center justify-between gap-1.5">
              <span className="truncate text-[11px] font-medium text-[#D3C5AC]">
                Available Balance
              </span>
              <span className="shrink-0 rounded bg-[#F0B90B]/15 px-1.5 py-0.5 text-[9px] font-bold text-[#F0B90B]">
                USD
              </span>
            </div>
            <div className="truncate font-display text-base font-bold leading-tight text-[#3FE397] lg:text-lg">
              {masked(`$${formatUsd(availableBalance)}`)}
            </div>
            <div className="mt-1 text-[10px] font-medium text-[#9B8F79]">Ready to Bid</div>
          </div>

          <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-3.5">
            <div className="mb-1.5 flex items-center justify-between gap-1.5">
              <span className="truncate text-[11px] font-medium text-[#D3C5AC]">
                Locked in Bids
              </span>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#F0B90B]" />
            </div>
            <div className="truncate font-display text-base font-bold leading-tight text-[#E2E2EA] lg:text-lg">
              {masked(`$${formatUsd(lockedBalance)}`)}
            </div>
            <div className="mt-1 text-[10px] font-medium text-[#F0B90B]">Escrow Secured</div>
          </div>

          <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-3.5">
            <div className="mb-1.5 flex items-center justify-between gap-1.5">
              <span className="truncate text-[11px] font-medium text-[#D3C5AC]">Active Bids</span>
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#F0B90B]" />
            </div>
            <div className="truncate font-display text-base font-bold leading-tight text-[#E2E2EA] lg:text-lg">
              {activeBidsCount} Bid{activeBidsCount === 1 ? '' : 's'}
            </div>
            <div className="mt-1 text-[10px] font-medium text-[#9B8F79]">Awaiting Allotment</div>
          </div>

          <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-3.5">
            <div className="mb-1.5 flex items-center justify-between gap-1.5">
              <span className="truncate text-[11px] font-medium text-[#D3C5AC]">
                Total Allocated
              </span>
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#3FE397]" />
            </div>
            <div className="truncate font-display text-base font-bold leading-tight text-[#E2E2EA] lg:text-lg">
              {masked(`$${formatUsd(totalAllocated)}`)}
            </div>
            <div className="mt-1 text-[10px] font-medium text-[#3FE397]">
              {winRatePct !== null ? `Win Rate: ${winRatePct.toFixed(0)}%` : 'No settled draws yet'}
            </div>
          </div>
        </div>
      </section>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="IPO sections"
        className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-xl border border-[#262626] bg-[#0a0a0a] p-1 lg:gap-1.5 lg:rounded-2xl lg:p-2"
      >
        {tabs.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.key)}
              className={`flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-3 py-2 text-[10.5px] font-bold transition-all min-[380px]:px-3.5 min-[380px]:text-[11px] lg:rounded-xl lg:px-5 lg:py-2.5 lg:text-xs ${
                active
                  ? 'bg-[#F0B90B] text-[#1a1200] shadow-sm'
                  : 'text-[#D3C5AC] hover:text-[#E2E2EA]'
              }`}
            >
              {t.label}
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span
                  className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-extrabold ${
                    active ? 'bg-[#1a1200]/15 text-[#1a1200]' : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab panels */}
      <div className="pt-0.5">
        {tab === 'open' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            <div className="space-y-3 lg:col-span-8">
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8F79]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search IPOs by name or ticker..."
                  aria-label="Search IPOs"
                  className="w-full rounded-xl border border-[#262626] bg-[#0a0a0a] py-2.5 pl-10 pr-4 text-xs text-[#E2E2EA] placeholder-[#9B8F79] outline-none transition focus:border-[#F0B90B]/50"
                />
              </div>
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
                {filterPills.map((pill) => {
                  const active = filter === pill.key;
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => setFilter(pill.key)}
                      className={`shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[11px] font-semibold transition ${
                        active
                          ? 'bg-[#F0B90B] font-bold text-[#1a1200]'
                          : 'border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:border-[#F0B90B]/30'
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredRounds.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                {marketRounds.length === 0
                  ? 'No live or upcoming IPOs right now. New offerings will appear here once launched.'
                  : 'No matching IPOs found in Open Market.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {filteredRounds.map((r) => {
                  const open = isOpenRound(r.status);
                  const lotSize = lotSizeOf(r);
                  const perLot = perLotPriceOf(r);
                  const minLots = minLotsOf(r);
                  const maxLots =
                    r.max_lots && Number(r.max_lots) >= minLots
                      ? Math.floor(Number(r.max_lots))
                      : Math.max(minLots, Number(r.total_lots || 0) - Number(r.sold_lots || 0));
                  const demand = demandOf(r);
                  const progressPct = Math.min(100, Math.max(0, Math.round(demand * 100)));
                  const targetIso = open ? r.end_at || r.draw_date : r.start_at || null;
                  const targetMs = targetIso ? Date.parse(targetIso) : NaN;
                  const countdownLabel = Number.isFinite(targetMs)
                    ? targetMs <= now
                      ? open
                        ? 'Closing'
                        : 'Starting soon'
                      : formatCountdown(targetMs, now)
                    : open
                      ? 'Live'
                      : 'Upcoming';
                  const code = (r.token_symbol || 'IPO').slice(0, 2).toUpperCase();

                  return (
                    <article
                      key={r.id}
                      className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 transition hover:border-[#F0B90B]/30"
                    >
                      <div className="mb-3 flex items-start justify-between gap-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#F0B90B]/25 bg-[#0a0a0a] font-display text-sm font-extrabold text-[#F0B90B]">
                            {r.logo_url ? (
                              <img
                                src={r.logo_url}
                                alt={r.token_name || r.token_symbol}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              code
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                                {r.token_name || r.token_symbol}
                              </h3>
                              <span className="shrink-0 rounded bg-[#171717] px-1.5 py-0.5 text-[9px] font-bold text-[#D3C5AC]">
                                {r.token_symbol}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center gap-1.5">
                              <span className="text-[10px] text-[#9B8F79]">Token Launch</span>
                              <span className="h-1 w-1 rounded-full bg-[#262626]" />
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  open
                                    ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                                    : 'bg-[#3FE397]/10 text-[#3FE397]'
                                }`}
                              >
                                {open ? 'Live' : isUpcomingRound(r.status) ? 'Upcoming' : r.status}
                              </span>
                            </div>
                          </div>
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[#F0B90B]/20 bg-[#0a0a0a] px-2 py-1 font-mono text-[10px] font-semibold text-[#F0B90B]">
                          <Clock className="h-3 w-3" />
                          {countdownLabel}
                        </span>
                      </div>

                      <div className="mb-3 grid grid-cols-3 gap-2 rounded-xl border border-[#262626] bg-[#0a0a0a] p-2.5">
                        <div>
                          <div className="text-[9px] uppercase text-[#9B8F79]">Issue Price</div>
                          <div className="mt-0.5 text-[11px] font-bold text-[#F0B90B]">
                            ${formatUsd(Number(r.lot_price || 0))}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] uppercase text-[#9B8F79]">Min / Max Bid</div>
                          <div className="mt-0.5 truncate text-[10px] font-bold text-[#E2E2EA]">
                            {moneyShort(minLots * perLot)} - {moneyShort(maxLots * perLot)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-[#9B8F79]">Lot Size</div>
                          <div className="mt-0.5 text-[11px] font-bold text-[#E2E2EA]">
                            {fmtNum(lotSize)} Shares
                          </div>
                        </div>
                      </div>

                      <div className="mb-3.5">
                        <div className="mb-1 flex items-center justify-between text-[10px]">
                          <span className="text-[#9B8F79]">Subscription Progress</span>
                          <span className="font-bold text-[#F0B90B]">
                            {demand.toFixed(2)}x Subscribed
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]">
                          <div
                            className="h-full rounded-full bg-[#F0B90B] transition-all duration-500"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailRound(r)}
                          className="rounded-xl border border-[#262626] bg-[#171717] py-2.5 font-display text-xs font-bold text-[#E2E2EA] transition hover:border-[#F0B90B]/40 hover:text-[#F0B90B]"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          disabled={!open}
                          onClick={() => {
                            if (open) setApplyRound(r);
                          }}
                          className={`rounded-xl py-2.5 font-display text-xs font-bold transition ${
                            open
                              ? 'bg-[#F0B90B] text-[#1a1200] shadow-[0_4px_15px_rgba(240,185,11,0.2)] hover:bg-[#FFD87F] active:scale-[0.98]'
                              : 'cursor-not-allowed border border-[#262626] bg-[#0a0a0a] text-[#9B8F79]'
                          }`}
                        >
                          {open
                            ? 'Apply Now'
                            : r.start_at && Date.parse(r.start_at) <= now
                              ? 'Opening Soon'
                              : `Opens ${shortDate(r.start_at)}`}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            </div>

            <aside className="hidden space-y-4 lg:sticky lg:top-6 lg:col-span-4 lg:block">
              <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-bold text-[#E2E2EA]">IPO Market Pulse</h2>
                  <span className={`rounded-full border border-[#F0B90B]/25 bg-[#F0B90B]/10 px-2 py-0.5 text-[10px] font-bold ${pulse.tone}`}>
                    {pulse.sentiment}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[10px] text-[#9B8F79]">Total Open Issue Size</div>
                    <div className="mt-1 font-display text-base font-bold text-[#F0B90B]">
                      ${formatUsd(pulse.issueSize, 0)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[10px] text-[#9B8F79]">Avg Subscription</div>
                    <div className="mt-1 font-display text-base font-bold text-[#3FE397]">
                      {pulse.avgSub.toFixed(2)}x
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[10px] text-[#9B8F79]">Live Offerings</div>
                    <div className="mt-1 font-display text-base font-bold text-[#E2E2EA]">
                      {pulse.count}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[10px] text-[#9B8F79]">Upcoming Pipeline</div>
                    <div className="mt-1 font-display text-base font-bold text-[#60A5FA]">
                      {upcomingRounds.length}
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-[#9B8F79]">
                  Subscription ratio is computed from lots sold against total lots across live
                  offerings.
                </p>
              </section>

              <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-bold text-[#E2E2EA]">Market Calendar</h2>
                  <span className="text-[10px] font-semibold text-[#F0B90B]">
                    {calendarEvents.length} event{calendarEvents.length === 1 ? '' : 's'}
                  </span>
                </div>
                {calendarEvents.length === 0 ? (
                  <p className="text-xs text-[#9B8F79]">No scheduled IPO dates yet.</p>
                ) : (
                  <div className="space-y-3.5">
                    {calendarEvents.map((e, i) => (
                      <div key={e.key} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <span className={`mt-1 h-2.5 w-2.5 rounded-full ${e.dot}`} />
                          {i < calendarEvents.length - 1 && (
                            <span className="my-1 w-px flex-1 bg-[#262626]" />
                          )}
                        </div>
                        <div className="min-w-0 pb-1">
                          <div className="text-xs font-semibold text-[#E2E2EA]">{e.label}</div>
                          <div className="truncate text-[11px] text-[#9B8F79]">
                            {e.name} • {shortDate(e.date)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>
        )}

        {tab === 'upcoming' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            <div className="space-y-3 lg:col-span-8">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8F79]" />
                <input
                  type="text"
                  value={upcomingSearch}
                  onChange={(e) => setUpcomingSearch(e.target.value)}
                  placeholder="Search upcoming IPOs by name or ticker..."
                  aria-label="Search upcoming IPOs"
                  className="w-full rounded-xl border border-[#262626] bg-[#0a0a0a] py-2.5 pl-10 pr-4 text-xs text-[#E2E2EA] placeholder-[#9B8F79] outline-none transition focus:border-[#F0B90B]/50"
                />
              </div>

              {filteredUpcoming.length === 0 ? (
                <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                  {upcomingRounds.length === 0
                    ? 'No upcoming IPOs announced yet. New offerings will appear here.'
                    : 'No upcoming IPOs match your search.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {filteredUpcoming.map((r) => {
                    const code = (r.token_symbol || 'IPO').slice(0, 2).toUpperCase();
                    const reminded = Boolean(reminders[r.id]);
                    return (
                      <article
                        key={r.id}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 transition hover:border-[#60A5FA]/40"
                      >
                        <div>
                          <div className="mb-3 flex items-start justify-between gap-2.5">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#60A5FA]/25 bg-[#0a0a0a] font-display text-sm font-extrabold text-[#60A5FA]">
                                {r.logo_url ? (
                                  <img
                                    src={r.logo_url}
                                    alt={r.token_name || r.token_symbol}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  code
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <h3 className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                                    {r.token_name || r.token_symbol}
                                  </h3>
                                  <span className="shrink-0 rounded bg-[#171717] px-1.5 py-0.5 text-[9px] font-bold text-[#D3C5AC]">
                                    {r.token_symbol}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center gap-1.5 text-[10px]">
                                  <span className="text-[#9B8F79]">Token Launch</span>
                                  <span className="h-1 w-1 rounded-full bg-[#262626]" />
                                  <span className="rounded bg-[#60A5FA]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#60A5FA]">
                                    Upcoming
                                  </span>
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 whitespace-nowrap rounded-lg border border-[#60A5FA]/25 bg-[#0a0a0a] px-2 py-1 text-[10px] font-bold text-[#60A5FA]">
                              {r.start_at && Date.parse(r.start_at) <= now
                                ? 'Opening soon'
                                : `Opens ${shortDate(r.start_at)}`}
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#262626] bg-[#0a0a0a] p-2.5">
                            <div>
                              <div className="text-[9px] uppercase text-[#9B8F79]">Issue Price</div>
                              <div className="mt-0.5 text-[11px] font-bold text-[#F0B90B]">
                                ${formatUsd(Number(r.lot_price || 0))}
                              </div>
                            </div>
                            <div>
                              <div className="text-[9px] uppercase text-[#9B8F79]">Issue Size</div>
                              <div className="mt-0.5 truncate text-[11px] font-bold text-[#E2E2EA]">
                                ${formatUsd(issueSizeOf(r), 0)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[9px] uppercase text-[#9B8F79]">Lot Size</div>
                              <div className="mt-0.5 text-[11px] font-bold text-[#E2E2EA]">
                                {fmtNum(lotSizeOf(r))} Shares
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setDetailRound(r)}
                            className="rounded-xl border border-[#262626] bg-[#171717] py-2.5 font-display text-xs font-bold text-[#E2E2EA] transition hover:border-[#F0B90B]/40 hover:text-[#F0B90B]"
                          >
                            View Details
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleReminder(r)}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 font-display text-xs font-bold transition ${
                              reminded
                                ? 'border border-[#3FE397]/40 bg-[#3FE397]/15 text-[#3FE397]'
                                : 'bg-[#F0B90B] text-[#1a1200] hover:bg-[#FFD87F]'
                            }`}
                          >
                            {reminded ? (
                              <BellRing className="h-3.5 w-3.5" />
                            ) : (
                              <Bell className="h-3.5 w-3.5" />
                            )}
                            {reminded ? 'Reminder Set' : 'Notify Me'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            <aside className="hidden space-y-4 lg:sticky lg:top-6 lg:col-span-4 lg:block">
              <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-bold text-[#E2E2EA]">Upcoming Pipeline</h2>
                  <span className="rounded-full border border-[#60A5FA]/25 bg-[#60A5FA]/10 px-2 py-0.5 text-[10px] font-bold text-[#60A5FA]">
                    Announced
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[10px] text-[#9B8F79]">Total Pipeline Size</div>
                    <div className="mt-1 font-display text-base font-bold text-[#F0B90B]">
                      ${formatUsd(
                        upcomingRounds.reduce((sum, r) => sum + issueSizeOf(r), 0),
                        0
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[10px] text-[#9B8F79]">Your Reminders</div>
                    <div className="mt-1 font-display text-base font-bold text-[#60A5FA]">
                      {remindedCount} Set
                    </div>
                  </div>
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-[#9B8F79]">
                  Set a reminder on any upcoming IPO to keep track of its opening date. Reminders
                  are stored on this device.
                </p>
              </section>

              <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5">
                <h2 className="mb-3 font-display text-sm font-bold text-[#E2E2EA]">Pre-IPO Checklist</h2>
                <ul className="space-y-2.5 text-xs text-[#D3C5AC]">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                    <span>Keep enough USD balance for the lot price plus the network fee.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                    <span>Review the minimum and maximum lots allowed for each offering.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                    <span>Check Draw &amp; Results after the allotment date for the outcome.</span>
                  </li>
                </ul>
              </section>
            </aside>
          </div>
        )}

        {tab === 'mybid' && (
          <div className="space-y-3">
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 md:flex-row md:items-center md:p-5">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#E2E2EA]">
                  <Wallet className="h-4 w-4 text-[#F0B90B]" />
                  My Active &amp; Settled Bids
                </h2>
                <p className="mt-0.5 text-xs text-[#9B8F79]">
                  Track your IPO applications, locked amounts and allotment outcomes.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[10px]">
                <span className="truncate rounded-xl border border-[#F0B90B]/25 bg-[#0a0a0a] px-3 py-1.5 font-mono font-semibold text-[#F0B90B]">
                  BO ID: {accountId}
                </span>
              </div>
            </div>

            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
              {(
                [
                  { key: 'ALL', label: 'All' },
                  { key: 'PENDING', label: 'Pending' },
                  { key: 'ALLOCATED', label: 'Allocated' },
                  { key: 'REFUNDED', label: 'Refunded' },
                ] as { key: BidFilter; label: string }[]
              ).map((pill) => {
                const active = bidFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setBidFilter(pill.key)}
                    className={`shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-[11px] font-semibold transition ${
                      active
                        ? 'bg-[#F0B90B] font-bold text-[#1a1200]'
                        : 'border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:border-[#F0B90B]/30'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {groupedBids.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                <p>You have no IPO bids yet.</p>
                <button
                  type="button"
                  onClick={() => setTab('open')}
                  className="mt-3 rounded-full bg-[#F0B90B] px-4 py-2 text-[11px] font-bold text-[#1a1200] transition hover:bg-[#FFD87F]"
                >
                  Browse Open Market
                </button>
              </div>
            ) : filteredBids.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                No bids found under this filter.
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl border border-[#262626] bg-[#0d0d0d] lg:block">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[960px] text-left">
                      <thead>
                        <tr className="border-b border-[#262626] bg-[#0a0a0a]/70 text-[10px] font-semibold uppercase tracking-wide text-[#9B8F79]">
                          <th className="px-5 py-3.5">Bid ID</th>
                          <th className="px-4 py-3.5">Company &amp; Ticker</th>
                          <th className="px-4 py-3.5">BO ID</th>
                          <th className="px-4 py-3.5">Applied Date</th>
                          <th className="px-4 py-3.5">Shares &amp; Lots</th>
                          <th className="px-4 py-3.5">Price / Share</th>
                          <th className="px-4 py-3.5">Locked Amount</th>
                          <th className="px-4 py-3.5">Status</th>
                          <th className="px-5 py-3.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1c1c1c] text-xs">
                        {filteredBids.map((g) => {
                          const company =
                            g.round?.token_name ||
                            g.tickets[0]?.token_name ||
                            g.round?.token_symbol ||
                            g.tickets[0]?.token_symbol ||
                            'IPO';
                          const symbol =
                            g.round?.token_symbol || g.tickets[0]?.token_symbol || '—';
                          const meta = bidStatusMeta(g.result);
                          return (
                            <tr key={g.key} className="transition hover:bg-white/[0.02]">
                              <td className="whitespace-nowrap px-5 py-3.5 font-mono text-[#D3C5AC]">
                                {g.bidId}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5">
                                <div className="font-display font-bold text-[#E2E2EA]">
                                  {company}
                                </div>
                                <div className="text-[10px] text-[#9B8F79]">{symbol}</div>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[#D3C5AC]">
                                {accountId}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-[#9B8F79]">
                                {formatDateTime(g.createdAt)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5">
                                <span className="font-semibold text-[#E2E2EA]">
                                  {fmtNum(g.shares)} Sh
                                </span>
                                <span className="text-[10px] text-[#9B8F79]"> ({g.lots} Lots)</span>
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-[#E2E2EA]">
                                ${formatUsd(g.pricePerShare)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 font-display font-bold text-[#F0B90B]">
                                ${formatUsd(g.principal + g.fee)}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5">
                                <span
                                  className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${meta.cls}`}
                                >
                                  {meta.label}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setTab('draw')}
                                  className="rounded-lg border border-[#262626] bg-[#171717] px-3 py-1.5 text-[11px] font-semibold text-[#E2E2EA] transition hover:border-[#F0B90B]/40 hover:text-[#F0B90B]"
                                >
                                  {g.result === 'PENDING' ? 'Track Draw' : 'View Result'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:hidden">
                  {filteredBids.map((g) => {
                  const company =
                    g.round?.token_name ||
                    g.tickets[0]?.token_name ||
                    g.round?.token_symbol ||
                    g.tickets[0]?.token_symbol ||
                    'IPO';
                  const symbol = g.round?.token_symbol || g.tickets[0]?.token_symbol || '';
                  const statusMeta = bidStatusMeta(g.result);
                  const ticketNumbers = g.tickets.flatMap((t) => t.ticket_numbers || []);
                  const lockTotal = g.principal + g.fee;

                  return (
                    <article
                      key={g.key}
                      className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4"
                    >
                      <div className="mb-2.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                            {company}
                            {symbol && (
                              <span className="ml-1.5 text-[10px] font-semibold text-[#9B8F79]">
                                {symbol}
                              </span>
                            )}
                          </h3>
                          <p className="mt-0.5 truncate text-[10px] text-[#9B8F79]">
                            Bid ID: <span className="font-mono text-[#D3C5AC]">{g.bidId}</span> •{' '}
                            {formatDateTime(g.createdAt)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusMeta.cls}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>

                      <div className="mb-3 space-y-1.5 rounded-xl border border-[#262626] bg-[#0a0a0a] p-2.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#9B8F79]">BO ID</span>
                          <span className="font-mono text-[#D3C5AC]">{accountId}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#9B8F79]">Price per Share</span>
                          <span className="font-semibold text-[#D3C5AC]">
                            ${formatUsd(g.pricePerShare)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#9B8F79]">
                            Shares ({g.lots} Lot{g.lots === 1 ? '' : 's'})
                          </span>
                          <span className="font-semibold text-[#E2E2EA]">
                            {fmtNum(g.shares)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#9B8F79]">Locked Amount</span>
                          <span className="font-bold text-[#F0B90B]">
                            ${formatUsd(lockTotal)}
                          </span>
                        </div>
                        {ticketNumbers.length > 0 && (
                          <div className="flex items-center justify-between gap-2 border-t border-[#262626] pt-1.5">
                            <span className="shrink-0 text-[#9B8F79]">Ticket #</span>
                            <span className="truncate font-mono text-[10px] text-[#D3C5AC]">
                              {ticketNumbers.slice(0, 3).join(', ')}
                              {ticketNumbers.length > 3
                                ? ` +${ticketNumbers.length - 3} more`
                                : ''}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[#9B8F79]">
                          Draw: {shortDate(g.round?.draw_date)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setTab('draw')}
                          className="rounded-lg border border-[#262626] bg-[#171717] px-3 py-2 text-[11px] font-semibold text-[#E2E2EA] transition hover:border-[#F0B90B]/40 hover:text-[#F0B90B]"
                        >
                          {g.result === 'PENDING' ? 'Track Draw' : 'View Result'}
                        </button>
                      </div>
                    </article>
                  );
                })}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'draw' && (
          <div className="space-y-3.5">
            <section className="rounded-2xl border border-[#F0B90B]/30 bg-[#0d0d0d] p-3.5">
              <h3 className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#E2E2EA]">
                <Search className="h-4 w-4 text-[#F0B90B]" />
                BO ID Allotment Checker
              </h3>
              <p className="mb-2.5 text-[10px] text-[#9B8F79]">
                Enter your Account / BO ID for instant allotment lookup.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={boInput}
                  onChange={(e) => setBoInput(e.target.value)}
                  placeholder="Enter Account / BO ID"
                  aria-label="Account or BO ID"
                  className="min-w-0 flex-1 rounded-xl border border-[#F0B90B]/25 bg-[#0a0a0a] px-3 py-2 font-mono text-xs text-[#E2E2EA] outline-none transition focus:border-[#F0B90B]"
                />
                <button
                  type="button"
                  onClick={handleBoCheck}
                  className="shrink-0 rounded-xl bg-[#F0B90B] px-4 py-2 text-xs font-bold text-[#1a1200] transition hover:bg-[#FFD87F] active:scale-95"
                >
                  Check
                </button>
              </div>
              {boBanner && (
                <div className="mt-2.5 rounded-xl border border-[#F0B90B]/30 bg-[#0a0a0a]/80 p-2.5 text-[11px] leading-relaxed text-[#E2E2EA]">
                  <span className="font-bold text-[#F0B90B]">Verified:</span> Account{' '}
                  <span className="font-mono">{accountId}</span> has{' '}
                  <strong>{boBanner.allocatedLots}</strong> Allocated Lot
                  {boBanner.allocatedLots === 1 ? '' : 's'} worth{' '}
                  <span className="font-semibold text-[#F0B90B]">
                    ${formatUsd(boBanner.allocatedUsd)}
                  </span>{' '}
                  and <strong>{boBanner.pendingDraws}</strong> Upcoming Draw
                  {boBanner.pendingDraws === 1 ? '' : 's'}.
                </div>
              )}
            </section>

            {resultGroups.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                No draw results yet. Apply for an open IPO to enter the allotment draw.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {resultGroups.map((g) => {
                  const badgeCls =
                    g.kind === 'win'
                      ? 'border-[#F0B90B] bg-[#F0B90B] text-[#1a1200]'
                      : g.kind === 'pending'
                        ? 'border-[#F0B90B]/25 bg-[#F0B90B]/15 text-[#F0B90B]'
                        : 'border-[#262626] bg-[#171717] text-[#D3C5AC]';
                  return (
                    <article
                      key={g.roundId}
                      className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4"
                    >
                      <div className="mb-2.5 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                            {g.name}
                            {g.symbol && (
                              <span className="ml-1.5 text-[10px] font-semibold text-[#9B8F79]">
                                {g.symbol}
                              </span>
                            )}
                          </h3>
                          <p className="mt-0.5 text-[10px] text-[#9B8F79]">
                            Draw Date: {shortDate(g.drawDate)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-bold ${badgeCls}`}
                        >
                          {g.outcome}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#262626] bg-[#0a0a0a] p-2.5 text-center">
                        <div>
                          <div className="text-[9px] uppercase text-[#9B8F79]">Applied</div>
                          <div className="mt-0.5 text-xs font-bold text-[#E2E2EA]">
                            {fmtNum(g.appliedShares)} Sh
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-[#9B8F79]">Allocated</div>
                          <div
                            className={`mt-0.5 text-[11px] font-bold ${
                              g.hasWin ? 'text-[#F0B90B]' : 'text-[#E2E2EA]'
                            }`}
                          >
                            {g.hasPending && !g.hasWin
                              ? 'Pending'
                              : `$${formatUsd(g.allocatedAmount)}`}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] uppercase text-[#9B8F79]">Refund</div>
                          <div
                            className={`mt-0.5 text-[11px] font-bold ${
                              g.hasLoss ? 'text-[#3FE397]' : 'text-[#9B8F79]'
                            }`}
                          >
                            {g.hasPending && !g.hasLoss
                              ? 'Pending'
                              : `$${formatUsd(g.refundAmount)}`}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {resultGroups.length > 0 && (
              <div className="hidden overflow-hidden rounded-2xl border border-[#262626] bg-[#0d0d0d] lg:block">
                <div className="border-b border-[#262626] px-5 py-4">
                  <h3 className="font-display text-sm font-bold text-[#E2E2EA]">
                    Recent Allotment Draw Ledger
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left">
                    <thead>
                      <tr className="border-b border-[#262626] bg-[#0a0a0a]/70 text-[10px] font-semibold uppercase tracking-wide text-[#9B8F79]">
                        <th className="px-5 py-3">Company</th>
                        <th className="px-4 py-3">Draw Date</th>
                        <th className="px-4 py-3">Applied Shares</th>
                        <th className="px-4 py-3">Allocated</th>
                        <th className="px-4 py-3">Refund</th>
                        <th className="px-5 py-3 text-right">Outcome</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1c1c1c] text-xs">
                      {resultGroups.map((g) => {
                        const badgeCls =
                          g.kind === 'win'
                            ? 'border-[#F0B90B] bg-[#F0B90B] text-[#1a1200]'
                            : g.kind === 'pending'
                              ? 'border-[#F0B90B]/25 bg-[#F0B90B]/15 text-[#F0B90B]'
                              : 'border-[#262626] bg-[#171717] text-[#D3C5AC]';
                        return (
                          <tr key={g.roundId} className="transition hover:bg-white/[0.02]">
                            <td className="whitespace-nowrap px-5 py-3.5">
                              <div className="font-display font-bold text-[#E2E2EA]">{g.name}</div>
                              <div className="text-[10px] text-[#9B8F79]">{g.symbol || 'IPO'}</div>
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5 text-[#9B8F79]">
                              {shortDate(g.drawDate)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5 text-[#E2E2EA]">
                              {fmtNum(g.appliedShares)} Sh
                            </td>
                            <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-[#F0B90B]">
                              {g.hasPending && !g.hasWin
                                ? 'Pending'
                                : `$${formatUsd(g.allocatedAmount)}`}
                            </td>
                            <td
                              className={`whitespace-nowrap px-4 py-3.5 font-semibold ${
                                g.hasLoss ? 'text-[#3FE397]' : 'text-[#9B8F79]'
                              }`}
                            >
                              {g.hasPending && !g.hasLoss
                                ? 'Pending'
                                : `$${formatUsd(g.refundAmount)}`}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <span
                                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${badgeCls}`}
                              >
                                {g.outcome}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'ended' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 lg:p-5">
                <div className="text-xs text-[#9B8F79]">Average Est. Return</div>
                <div
                  className={`mt-1 font-display text-2xl font-extrabold ${
                    avgEndedReturn === null
                      ? 'text-[#E2E2EA]'
                      : avgEndedReturn >= 0
                        ? 'text-[#3FE397]'
                        : 'text-[#FF4D4D]'
                  }`}
                >
                  {avgEndedReturn === null
                    ? '—'
                    : `${avgEndedReturn >= 0 ? '+' : ''}${avgEndedReturn.toFixed(1)}%`}
                </div>
                <div className="mt-1 text-[11px] text-[#9B8F79]">Across completed offerings</div>
              </div>
              <div className="rounded-2xl border border-[#F0B90B]/30 bg-[#0d0d0d] p-4 lg:p-5">
                <div className="text-xs font-semibold text-[#F0B90B]">Best Performer</div>
                <div className="mt-1 font-display text-2xl font-extrabold text-[#F0B90B]">
                  {bestEnded ? `${gainPctOf(bestEnded) >= 0 ? '+' : ''}${gainPctOf(bestEnded).toFixed(1)}%` : '—'}
                </div>
                <div className="mt-1 truncate text-[11px] text-[#D3C5AC]">
                  {bestEnded ? bestEnded.token_name || bestEnded.token_symbol : 'No settled offerings yet'}
                </div>
              </div>
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 lg:p-5">
                <div className="text-xs text-[#9B8F79]">Total Ended IPOs</div>
                <div className="mt-1 font-display text-2xl font-extrabold text-[#E2E2EA]">
                  {endedRounds.length}
                </div>
                <div className="mt-1 text-[11px] text-[#3FE397]">
                  {positiveEndedCount} positive return{positiveEndedCount === 1 ? '' : 's'}
                </div>
              </div>
            </div>

            {endedRounds.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                No ended IPOs yet.
              </div>
            ) : (
              <>
                <div className="hidden overflow-hidden rounded-2xl border border-[#262626] bg-[#0d0d0d] lg:block">
                  <div className="border-b border-[#262626] px-5 py-4">
                    <h2 className="font-display text-sm font-bold text-[#E2E2EA]">
                      Completed &amp; Settled IPO Performance
                    </h2>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[900px] text-left">
                      <thead>
                        <tr className="border-b border-[#262626] bg-[#0a0a0a]/70 text-[10px] font-semibold uppercase tracking-wide text-[#9B8F79]">
                          <th className="px-5 py-3">Company</th>
                          <th className="px-4 py-3">Symbol</th>
                          <th className="px-4 py-3">Issue Price</th>
                          <th className="px-4 py-3">Win Payout</th>
                          <th className="px-4 py-3">Subscribed</th>
                          <th className="px-4 py-3">Winning #</th>
                          <th className="px-5 py-3 text-right">Est. Return</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1c1c1c] text-xs">
                        {endedRounds.map((r) => {
                          const gain = gainPctOf(r);
                          const isPos = gain >= 0;
                          return (
                            <tr key={r.id} className="transition hover:bg-white/[0.02]">
                              <td className="whitespace-nowrap px-5 py-3.5 font-display font-bold text-[#E2E2EA]">
                                {r.token_name || r.token_symbol}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-[#D3C5AC]">
                                {r.token_symbol}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-[#E2E2EA]">
                                ${formatUsd(Number(r.lot_price || 0))}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 text-[#E2E2EA]">
                                ${formatUsd(Number(r.projected_win_payout || 0))}
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-[#F0B90B]">
                                {demandOf(r).toFixed(2)}x
                              </td>
                              <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[#9B8F79]">
                                {r.winning_number || '—'}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <span
                                  className={`inline-block rounded-full border px-3 py-1 font-display text-[11px] font-extrabold ${
                                    isPos
                                      ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
                                      : 'border-[#FF4D4D]/30 bg-[#FF4D4D]/10 text-[#FF4D4D]'
                                  }`}
                                >
                                  {isPos ? '+' : ''}
                                  {gain.toFixed(1)}%
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 lg:hidden">
                  {endedRounds.map((r) => {
                    const gain = gainPctOf(r);
                    const isPos = gain >= 0;
                    return (
                      <article
                        key={r.id}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4"
                      >
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                            {r.token_name || r.token_symbol}
                          </h3>
                          <p className="mt-0.5 text-[10px] text-[#9B8F79]">
                            {r.token_symbol} • Draw: {shortDate(r.draw_date)}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                            <span className="text-[#9B8F79]">
                              Issue:{' '}
                              <strong className="text-[#E2E2EA]">
                                ${formatUsd(Number(r.lot_price || 0))}
                              </strong>
                            </span>
                            <span className="text-[#9B8F79]">
                              Win Payout:{' '}
                              <strong className="text-[#E2E2EA]">
                                ${formatUsd(Number(r.projected_win_payout || 0))}
                              </strong>
                            </span>
                          </div>
                          <p className="mt-1 text-[10px] text-[#9B8F79]">
                            Sold: {formatUsd(Number(r.sold_lots || 0), 0)} /{' '}
                            {formatUsd(Number(r.total_lots || 0), 0)} lots
                            {r.winning_number ? ` • Winning #${r.winning_number}` : ''}
                          </p>
                        </div>
                        <div
                          className={`min-w-[82px] shrink-0 rounded-xl border px-3 py-2 text-right ${
                            isPos ? 'border-[#3FE397]/30' : 'border-[#FF4D4D]/30'
                          } bg-[#0a0a0a]`}
                        >
                          <div className="text-[9px] uppercase text-[#9B8F79]">
                            {isPos ? 'Est. Return' : 'Est. Loss'}
                          </div>
                          <div
                            className={`font-display text-sm font-extrabold ${
                              isPos ? 'text-[#3FE397]' : 'text-[#FF4D4D]'
                            }`}
                          >
                            {isPos ? '+' : ''}
                            {gain.toFixed(1)}%
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {tab === 'guide' && (
          <div className="space-y-4">
            <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5 lg:p-6">
              <h2 className="font-display text-lg font-bold text-[#E2E2EA]">IPO Lifecycle on Nepefy</h2>
              <p className="mt-1 text-xs text-[#9B8F79]">
                How a Token Launch offering moves from announcement to allotment and listing.
              </p>
              <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-5">
                {[
                  {
                    step: '01',
                    title: 'Offering Opens',
                    body: 'A round is published with issue price, lot size and min/max lots.',
                  },
                  {
                    step: '02',
                    title: 'Place Your Bid',
                    body: 'Choose lots and submit. The lot value plus network fee is locked in escrow.',
                  },
                  {
                    step: '03',
                    title: 'Allotment Draw',
                    body: 'Winners are drawn by lottery or pro-rata when demand exceeds supply.',
                  },
                  {
                    step: '04',
                    title: 'Allocation / Refund',
                    body: 'Winning lots are credited; unallocated escrow returns to your balance.',
                  },
                  {
                    step: '05',
                    title: 'Listing',
                    body: 'Allocated shares become part of your portfolio on the listing date.',
                  },
                ].map((s, i) => (
                  <div
                    key={s.step}
                    className={`rounded-xl border bg-[#0a0a0a] p-4 ${
                      i === 4 ? 'border-[#3FE397]/30' : 'border-[#F0B90B]/20'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-extrabold uppercase ${
                        i === 4 ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                      }`}
                    >
                      Step {s.step}
                    </span>
                    <h3 className="mt-1 font-display text-sm font-bold text-[#E2E2EA]">
                      {s.title}
                    </h3>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#9B8F79]">{s.body}</p>
                  </div>
                ))}
              </div>
            </section>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5 lg:p-6">
                <h3 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-[#F0B90B]">
                  <Wallet className="h-4 w-4" /> Bid Pricing &amp; Escrow
                </h3>
                <ul className="space-y-2.5 text-xs leading-relaxed text-[#D3C5AC]">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                    <span>Bids are placed in <strong className="text-[#E2E2EA]">lots</strong>. One lot equals the offering&apos;s lot size in shares.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                    <span>Subtotal = lots × lot price. A network fee per lot is charged on top.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                    <span>Funds stay locked in escrow until the draw settles. They are not spent upfront.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                    <span>Retrying a failed submission with the same intent is safe; it will not double charge.</span>
                  </li>
                </ul>
              </section>

              <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5 lg:p-6">
                <h3 className="mb-3 flex items-center gap-2 font-display text-base font-bold text-[#F0B90B]">
                  <ShieldCheck className="h-4 w-4" /> Allotment &amp; Refund Rules
                </h3>
                <ul className="space-y-2.5 text-xs leading-relaxed text-[#D3C5AC]">
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3FE397]" />
                    <span>If demand exceeds supply, allotment is decided by draw or pro-rata.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3FE397]" />
                    <span>Winning tickets receive the projected win payout and shares for their lots.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3FE397]" />
                    <span>Losing tickets are refunded automatically to your available balance.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3FE397]" />
                    <span>Check your bid status any time under My Bids or Draw &amp; Results.</span>
                  </li>
                </ul>
              </section>
            </div>

            <section className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-5 lg:p-6">
              <h3 className="mb-4 font-display text-base font-bold text-[#E2E2EA]">
                Key IPO Metrics Explained
              </h3>
              <div className="grid grid-cols-1 gap-3.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
                {[
                  {
                    title: 'Issue Price',
                    body: 'The price per share set for the offering. Lot price = issue price × lot size.',
                  },
                  {
                    title: 'Lot Size',
                    body: 'Number of shares in one lot. Your bid must be a multiple of the minimum lots.',
                  },
                  {
                    title: 'Subscription Ratio',
                    body: 'Lots bid divided by lots available. Above 1.00x means the offering is oversubscribed.',
                  },
                  {
                    title: 'Projected Win Payout',
                    body: 'Estimated value credited for each winning lot after the allotment draw.',
                  },
                  {
                    title: 'Min / Max Bid',
                    body: 'The smallest and largest bid allowed, based on offering limits and remaining lots.',
                  },
                  {
                    title: 'Winning Number',
                    body: 'Published after the draw for settled rounds, so you can verify the outcome.',
                  },
                ].map((m) => (
                  <div key={m.title} className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-4">
                    <div className="mb-1 font-bold text-[#F0B90B]">{m.title}</div>
                    <p className="leading-relaxed text-[#9B8F79]">{m.body}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="flex items-start gap-3 rounded-2xl border border-[#FF4D4D]/25 bg-[#FF4D4D]/[0.04] p-4 text-[11px] leading-relaxed text-[#D3C5AC]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#FF4D4D]" />
              <p>
                <strong className="text-[#FF4D4D]">Risk note:</strong> IPO allotment is not
                guaranteed and listing performance can be below the issue price. Only bid with
                funds you can afford to keep locked during the draw period.
              </p>
            </section>
          </div>
        )}
      </div>

      {/* Apply modal */}
      {applyRound && (
        <ApplyBidModal
          round={applyRound}
          balance={availableBalance}
          accountId={accountId}
          busy={busyId === applyRound.id}
          onClose={() => setApplyRound(null)}
          onSubmit={handleConfirmBuy}
        />
      )}

      {/* Offering details modal */}
      {detailRound && (
        <IpoDetailsModal
          round={detailRound}
          reminded={Boolean(reminders[detailRound.id])}
          onClose={() => setDetailRound(null)}
          onApply={() => {
            const target = detailRound;
            setDetailRound(null);
            setApplyRound(target);
          }}
          onNotify={() => toggleReminder(detailRound)}
        />
      )}

      {/* Toast */}
      {notice && (
        <div
          role={notice.type === 'err' ? 'alert' : 'status'}
          className={`pointer-events-none fixed inset-x-3 bottom-24 z-[120] mx-auto flex max-w-[420px] items-center gap-2 rounded-xl border px-4 py-3 text-xs font-semibold shadow-[0_12px_36px_rgba(0,0,0,0.85)] lg:bottom-6 lg:left-auto lg:right-6 lg:mx-0 ${
            notice.type === 'err'
              ? 'border-[#FF4D4D]/40 bg-[#171717] text-[#FFD6D6]'
              : 'border-[#3FE397]/35 bg-[#171717] text-[#E2E2EA]'
          }`}
        >
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              notice.type === 'err' ? 'bg-[#FF4D4D]' : 'bg-[#3FE397]'
            }`}
          />
          <span className="min-w-0 flex-1">{notice.text}</span>
        </div>
      )}
    </div>
  );
};
