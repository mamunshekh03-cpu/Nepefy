import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type { MarketPair, PresaleRound, PresaleTicket, UserProfile } from '../types';
import { CryptoIcon } from './CryptoIcon';
import { ShoppingBag, Wallet, TrendingUp, TrendingDown, RefreshCcw, Calendar, Trophy, Undo2 } from 'lucide-react';

interface PresaleViewProps {
  user: UserProfile;
  markets?: MarketPair[];
  onRefresh: () => Promise<void>;
  onNavigate?: (tab: string) => void;
}

type TabKey = 'DASHBOARD' | 'CALENDAR' | 'BIDS' | 'ACTIVE' | 'ENDED' | 'UPCOMING' | 'LOTS';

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

function isEndedStatus(status: string): boolean {
  return ENDED_STATUSES.includes(String(status || '').toUpperCase());
}

function roundStepOf(r: PresaleRound): number {
  const s = String(r.status || '').toUpperCase();
  if (s === 'UPCOMING') return 1;
  if (s === 'OPEN') return 2;
  if (isEndedStatus(s)) return 4;
  return 3;
}

function maxLotsFor(r: PresaleRound): number {
  const remaining = Math.max(0, Number(r.total_lots || 0) - Number(r.sold_lots || 0));
  const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);
  const schemaMax = r.max_lots && Number(r.max_lots) >= minLots ? Math.floor(Number(r.max_lots)) : remaining;
  return Math.max(0, Math.min(remaining, schemaMax));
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
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/></svg>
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
              className={`text-[19px] leading-[23px] font-bold font-mono-tabular ${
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
  const ended = isEndedStatus(r.status);
  const upcoming = r.status.toUpperCase() === 'UPCOMING';
  const perLot = perLotPriceOf(r);
  const hardCap = Number(r.total_issue_size || 0) > 0 ? Number(r.total_issue_size) : r.total_lots * perLot;
  const demandPct = Number(r.total_lots) > 0 ? Math.min(100, (Number(r.sold_lots) / Number(r.total_lots)) * 100) : 0;

  return (
    <article
      className={`rounded-3xl p-4 space-y-3.5 ${
        featured
          ? 'border border-[#F0B90B]/60 bg-gradient-to-b from-[#171307] via-[#0d0d0d] to-[#0d0d0d] shadow-[0_0_24px_-6px_rgba(240,185,11,0.35),0_18px_36px_-24px_rgba(0,0,0,0.9)]'
          : 'border border-white/[0.07] bg-[#0d0d0d]'
      }`}
    >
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

      {!ended && <EndedCountdown date={r.draw_date} upcoming={upcoming} />}

      {r.winning_number && (
        <div className="inline-flex items-center gap-2 rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/10 px-2.5 py-1 text-[11px] font-mono-tabular text-[#F0B90B]">
          Winning Draw · #{r.winning_number}
        </div>
      )}

      <div className="grid grid-cols-3 gap-x-2 gap-y-3 bg-[#111111] border border-white/[0.05] rounded-xl p-3">
        <SpecItem label="Unit Price" value={`$${formatUsd(r.lot_price)}`} icon="payments" />
        <SpecItem label="Lot Size" value={`${lotSizeOf(r)} ${r.token_symbol}`} icon="layers" />
        <SpecItem label="Lot Value" value={`$${formatUsd(perLot)}`} icon="attach_money" />
        <SpecItem label="Open Date" value={formatShortDate(r.created_at)} icon="event" />
        <SpecItem label="Ended Date" value={formatShortDate(r.draw_date)} icon="event_busy" />
        <SpecItem label="Win Lot Price" value={`$${formatUsd(r.projected_win_payout)}`} accent icon="emoji_events" />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-on-surface-variant">
          <span>{formatUsd(Number(r.sold_lots || 0), 0)} / {formatUsd(Number(r.total_lots || 0), 0)} lots subscribed</span>
          <span className={demandPct >= 100 ? 'text-[#3FE397] font-semibold' : 'text-[#F0B90B] font-semibold'}>
            {demandPct.toFixed(1)}%
          </span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-[#171717] overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#F0B90B] to-[#3FE397] transition-all"
            style={{ width: `${demandPct}%` }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#F0B90B]/20 bg-gradient-to-r from-[#F0B90B]/[0.10] via-[#F0B90B]/[0.04] to-transparent px-3.5 py-3">
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex w-9 h-9 rounded-full bg-[#F0B90B]/15 border border-[#F0B90B]/25 items-center justify-center shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z"/><path d="M2 9v1c0 1.1.9 2 2 2h1"/><path d="M16 11h0"/></svg>
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] leading-[14px] font-bold uppercase tracking-[0.14em] text-[#F0B90B]/80">
              Hard Cap
            </span>
            <span className="block text-[11px] leading-[14px] text-on-surface-variant truncate">Total Issue Size</span>
          </span>
        </span>
        <span className="text-[17px] leading-[21px] font-bold font-mono-tabular text-[#F0B90B] shrink-0">
          ${formatUsd(hardCap, 0)}
        </span>
      </div>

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

      {!ended && !upcoming && (
        <button
          type="button"
          onClick={() => onApply(r)}
          className="w-full h-12 rounded-2xl bg-gradient-to-b from-[#FFD87F] to-[#F0B90B] hover:brightness-105 active:scale-[0.99] transition-all text-[#1a1200] text-[14px] font-bold flex items-center justify-center gap-1.5 shadow-[0_10px_22px_-10px_rgba(240,185,11,0.55)]"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z"/><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z"/><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0"/><path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5"/></svg>
          Apply Lot (${formatUsd(perLot)} / Lot)
        </button>
      )}
      {upcoming && (
        <button
          type="button"
          disabled
          className="w-full h-11 rounded-xl bg-[#171717] border border-white/[0.06] text-on-surface-variant text-[14px] font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          Opens Soon · Draw {formatShortDate(r.draw_date)}
        </button>
      )}
      {ended && (
        <div className="flex items-center justify-center gap-1.5 text-[12px] text-on-surface-variant py-0.5">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>
          Subscription ended · {formatShortDate(r.draw_date)}
        </div>
      )}
    </article>
  );
};

interface ConfirmReceipt {
  ticketId?: string;
  createdAt?: string;
}

interface LotModalProps {
  round: PresaleRound;
  balance: number;
  accountId: string;
  busy: boolean;
  initialLots?: number;
  onClose: () => void;
  onTrackAllotment: () => void;
  onBackToOverview: () => void;
  onConfirm: (round: PresaleRound, lots: number, idempotencyKey?: string) => Promise<ConfirmReceipt | null>;
}

const LotApplyModal: React.FC<LotModalProps> = ({
  round: r,
  balance,
  accountId,
  busy,
  initialLots,
  onClose,
  onTrackAllotment,
  onBackToOverview,
  onConfirm,
}) => {
  const remaining = Math.max(0, r.total_lots - r.sold_lots);
  const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);
  const schemaMax = r.max_lots && Number(r.max_lots) >= minLots ? Math.floor(Number(r.max_lots)) : remaining;
  const maxAllowed = Math.max(0, Math.min(remaining, schemaMax));
  const perLot = perLotPriceOf(r);
  const feePerLot = Number(r.network_fee || 0);
  const lotSize = lotSizeOf(r);
  const maxPrincipal = maxAllowed * perLot;

  const [amountText, setAmountText] = useState(() => {
    const requested = Math.floor(Number(initialLots) || 0);
    const seeded = requested > 0 ? requested : Math.min(minLots, Math.max(1, maxAllowed));
    return String(Number((Math.min(maxAllowed, Math.max(minLots, seeded)) * perLot).toFixed(2)));
  });
  const [receipt, setReceipt] = useState<ConfirmReceipt | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const idemRef = useRef<string>('');
  const [copiedApp, setCopiedApp] = useState(false);

  const amount = Math.max(0, Number(amountText) || 0);
  const lots = perLot > 0 ? Math.floor(amount / perLot) : 0;
  const applyLots = (next: number) =>
    setAmountText(String(Number((Math.max(0, Math.min(maxAllowed, next)) * perLot).toFixed(2))));
  const openReview = () => {
    // Stable per purchase intent: retrying the confirm reuses the key (no double charge),
    // while editing the lot count creates a new intent.
    idemRef.current = `${r.id}:${lots}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
    setReviewing(true);
  };
  const lotValueTotal = lots * perLot;
  const feeTotal = lots * feePerLot;
  const totalCost = lotValueTotal + feeTotal;
  const estTokens = lots * lotSize;
  const remainingBalance = Math.max(0, balance - totalCost);

  const invalidReason =
    maxAllowed <= 0
      ? 'This IPO is sold out.'
      : lots < minLots
        ? `Minimum ${minLots} lot${minLots === 1 ? '' : 's'} ($${formatUsd(minLots * perLot)}).`
        : lots > maxAllowed
          ? `Maximum ${maxAllowed} lot${maxAllowed === 1 ? '' : 's'} available for you.`
          : totalCost > balance
            ? 'Insufficient Main Balance.'
            : null;

  const chipValues = Array.from(
    new Set(
      [100, 500, 1000]
        .filter((v) => v >= minLots * perLot && v <= maxPrincipal + 0.005)
        .concat(maxPrincipal > 0 ? [maxPrincipal] : [])
    )
  );

  if (receipt) {
    const appNo = receipt.ticketId ? shortAppNo(receipt.ticketId) : 'CONFIRMED';
    const confirmedAt = receipt.createdAt || new Date().toISOString();
    const handleCopyApp = () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(appNo).catch(() => {});
      }
      setCopiedApp(true);
      setTimeout(() => setCopiedApp(false), 2500);
    };

    return (
      <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="payment-confirm-title">
        <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-[2px]" />
        <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-white/[0.08] bg-[#0d0d0d] shadow-2xl sm:max-w-md sm:rounded-3xl">
          {/* Focused Task-Flow Header */}
          <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#262626] bg-[#0d0d0d] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                aria-label="Back to IPO Overview"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626]"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
              </button>
              <h3 id="payment-confirm-title" className="text-[15px] leading-[20px] font-bold text-on-surface">
                Payment Confirmation
              </h3>
            </div>
            <span className="text-[12px] font-semibold text-on-surface-variant font-mono-tabular">#{appNo}</span>
          </header>

          <div className="space-y-3 p-4 pb-6">
            {/* Confirmation Status Hero */}
            <section aria-label="Payment Status" className="flex flex-col items-center gap-2 rounded-xl border border-[#262626] bg-[#111111] p-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#3FE397]/15 text-[#3FE397]">
                <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
              </div>
              <div className="space-y-0.5">
                <h4 className="text-[16px] leading-[21px] font-bold text-on-surface">IPO Bid Submitted</h4>
                <p className="text-[12px] leading-[16px] text-on-surface-variant">
                  {r.token_name || r.token_symbol} · {r.token_symbol}
                </p>
              </div>
              <p className="text-[26px] leading-[32px] font-bold text-on-surface font-mono-tabular">
                {formatUsd(totalCost)} USDT
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#3FE397]/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#3FE397]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#3FE397]" />
                USDT Payment Confirmed
              </span>
            </section>

            {/* Transaction Details */}
            <section className="space-y-2 rounded-xl border border-[#262626] bg-[#111111] p-3.5 text-[12px]">
              <h4 className="border-b border-[#262626] pb-2 text-[13px] font-bold text-on-surface">
                Transaction Details
              </h4>
              <div className="flex items-center justify-between gap-2 py-0.5">
                <span className="text-on-surface-variant">Application No.</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-on-surface font-mono-tabular">{appNo}</span>
                  <button
                    type="button"
                    onClick={handleCopyApp}
                    aria-label="Copy application number"
                    className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#262626] bg-[#171717] text-[#F0B90B] hover:bg-[#262626]"
                  >

                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Bid Price</span>
                <span className="font-semibold text-on-surface font-mono-tabular">
                  ${formatUsd(r.lot_price)} USDT / token
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Quantity</span>
                <span className="font-semibold text-on-surface font-mono-tabular">
                  {formatUsd(estTokens, 0)} {r.token_symbol} ({lots} Lot{lots === 1 ? '' : 's'})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Payment Wallet</span>
                <span className="font-semibold text-on-surface font-mono-tabular">Main USDT Balance</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Custody Account</span>
                <span className="truncate font-semibold text-on-surface font-mono-tabular">{accountId}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Timestamp</span>
                <span className="font-semibold text-on-surface font-mono-tabular">
                  {formatDateTime(confirmedAt)}
                </span>
              </div>
              {copiedApp && (
                <p className="pt-1 text-[11px] font-semibold text-[#3FE397]">Application number copied.</p>
              )}
            </section>

            {/* Settlement Timeline */}
            <section className="space-y-2.5 rounded-xl border border-[#262626] bg-[#111111] p-3.5">
              <h4 className="text-[13px] font-bold text-on-surface">Settlement Timeline</h4>
              <div className="space-y-2.5 text-[12px]">
                <div className="flex items-start gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                  <div>
                    <div className="font-semibold text-on-surface">Exchange Bid Registered</div>
                    <div className="text-[11px] text-on-surface-variant">Confirmed on exchange order book</div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                  <div>
                    <div className="font-semibold text-on-surface">USDT Escrowed for Bid</div>
                    <div className="text-[11px] text-on-surface-variant font-mono-tabular">
                      {formatUsd(totalCost)} USDT held until allotment
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                  <div>
                    <div className="font-semibold text-on-surface">Allotment Finalization</div>
                    <div className="text-[11px] text-on-surface-variant">
                      Scheduled for {formatShortDate(r.draw_date)}
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* Action Dock */}
            <div className="space-y-2 pt-1">
              <button
                type="button"
                onClick={onTrackAllotment}
                className="h-11 w-full rounded-lg bg-[#F0B90B] text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
              >
                Track Allotment Status
              </button>
              <button
                type="button"
                onClick={onBackToOverview}
                className="h-11 w-full rounded-lg border border-[#262626] bg-[#171717] text-[13px] font-semibold text-on-surface transition-colors hover:bg-[#262626]"
              >
                Back to IPO Overview
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (reviewing) {
    return (
      <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="ipo-review-title">
        <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" />
        <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-white/[0.08] bg-[#0d0d0d] p-5 pb-7 shadow-2xl sm:max-w-md sm:rounded-3xl">
          <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <h3 id="ipo-review-title" className="text-[16px] leading-[21px] font-bold text-on-surface">
              Confirm Subscription
            </h3>
            <button
              type="button"
              onClick={() => setReviewing(false)}
              aria-label="Back to edit"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-[#171717] text-on-surface-variant hover:text-on-surface"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
            </button>
          </div>

          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111111] p-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <CryptoIcon symbol={r.token_symbol} size="lg" />
              <div className="min-w-0">
                <h4 className="truncate text-[14px] leading-[19px] font-bold text-on-surface">
                  {r.token_name} ({r.token_symbol})
                </h4>
                <p className="truncate text-[11px] leading-[15px] text-on-surface-variant font-mono-tabular">
                  ${formatUsd(r.lot_price)} USDT / share · {formatUsd(lotSize, 0)} shares / lot
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-[#3FE397]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#3FE397]">
              Live
            </span>
          </div>

          <div className="mt-3 space-y-2 rounded-xl border border-white/[0.07] bg-[#111111] p-3.5 text-[12px] font-mono-tabular">
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-variant">Lots</span>
              <span className="font-semibold text-on-surface">{lots}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-variant">Total Shares</span>
              <span className="font-semibold text-on-surface">
                {formatUsd(estTokens, 0)} {r.token_symbol}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-variant">Share Price</span>
              <span className="text-on-surface">${formatUsd(r.lot_price)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-variant">Lot Value</span>
              <span className="text-on-surface">${formatUsd(lotValueTotal)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-variant">Subscription Fee</span>
              <span className="text-[#3FE397]">${formatUsd(feeTotal)}</span>
            </div>
            <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2 text-[13px]">
              <span className="font-semibold text-on-surface">Total Payable</span>
              <span className="font-bold text-[#F0B90B]">${formatUsd(totalCost)} USDT</span>
            </div>
            <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-on-surface-variant">Available Balance</span>
              <span className="text-on-surface">${formatUsd(balance)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-on-surface-variant">Remaining After</span>
              <span className="font-semibold text-on-surface">${formatUsd(remainingBalance)} USDT</span>
            </div>
          </div>

          {(totalCost > balance || !!invalidReason) && (
            <div className="mt-3 flex items-start gap-1.5 rounded-lg border border-[#ff3b3b]/40 bg-[#ff3b3b]/10 px-2.5 py-2 text-[11px] leading-4 text-[#ff6b6b]">
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
              <span>
                {totalCost > balance
                  ? `Insufficient Main Balance. You need $${formatUsd(Math.max(0, totalCost - balance))} more USDT.`
                  : invalidReason}
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={busy || !!invalidReason || lots < 1}
            onClick={async () => {
              const res = await onConfirm(r, lots, idemRef.current);
              if (res) setReceipt(res);
            }}
            className="mt-4 flex h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-[#F0B90B] text-[14px] font-bold text-[#1a1200] transition-all hover:bg-[#FFD87F] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-40"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            {busy ? 'Submitting…' : `Confirm & Subscribe ${formatUsd(totalCost)} USDT`}
          </button>
          <button
            type="button"
            onClick={() => setReviewing(false)}
            className="mt-2 h-10 w-full rounded-xl border border-[#262626] bg-[#171717] text-[12px] font-semibold text-on-surface transition-colors hover:bg-[#262626]"
          >
            Back to Edit
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" />
      <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-white/[0.08] bg-[#0d0d0d] p-5 pb-7 shadow-2xl sm:max-w-md sm:rounded-3xl">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/15 sm:hidden" />

        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[16px] leading-[21px] font-bold text-on-surface">IPO Subscription</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close application"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-[#171717] text-on-surface-variant hover:text-on-surface"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
          </button>
        </div>

        {/* Target IPO summary */}
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111111] p-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <CryptoIcon symbol={r.token_symbol} size="lg" />
            <div className="min-w-0">
              <h4 className="truncate text-[14px] leading-[19px] font-bold text-on-surface">
                {r.token_name} ({r.token_symbol})
              </h4>
              <p className="truncate text-[11px] leading-[15px] text-on-surface-variant font-mono-tabular">
                ${formatUsd(r.lot_price)} USDT / token
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-[#3FE397]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#3FE397]">
            Live
          </span>
        </div>

        {/* Funding source */}
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#111111] p-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F0B90B] text-[#1a1200]">
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4"/><path d="M3 5v14a2 2 0 0 0 2 2h16v-5"/><path d="M18 12a2 2 0 0 0 0 4h4v-4Z"/></svg>
            </span>
            <div>
              <span className="block text-[10px] leading-[13px] uppercase tracking-wide text-on-surface-variant">
                Funding Source
              </span>
              <span className="text-[13px] leading-[18px] font-semibold text-on-surface">USDT Main Balance</span>
            </div>
          </div>
          <div className="shrink-0 text-right font-mono-tabular">
            <span className="block text-[12px] leading-[16px] font-semibold text-on-surface">${formatUsd(balance)}</span>
            <span className="text-[10px] leading-[13px] text-[#3FE397]">Available USDT</span>
          </div>
        </div>

        {/* Amount input */}
        <div className="mt-4">
          <label htmlFor="ipo-usdt-amount" className="text-[12px] font-medium text-on-surface">
            Subscription Amount (USDT)
          </label>
          <input
            id="ipo-usdt-amount"
            type="number"
            inputMode="decimal"
            min={0}
            max={maxPrincipal}
            step="any"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            className="mt-1.5 h-12 w-full rounded-lg border border-white/[0.08] bg-[#111111] px-4 text-[17px] font-bold text-on-surface font-mono-tabular focus:border-[#F0B90B] focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <p className="mt-1 text-[11px] leading-[15px] text-on-surface-variant">
            Share price ${formatUsd(r.lot_price)} · {formatUsd(lotSize, 0)} shares/lot · Min lot ${formatUsd(minLots * perLot)} · Fee ${formatUsd(feePerLot)}/lot
          </p>
        </div>

        {/* Lot quantity selector */}
        <div className="mt-2.5 flex items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#111111] px-3 py-2">
          <span className="text-[12px] font-medium text-on-surface">Lots</span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Decrease lots"
              disabled={lots <= 0}
              onClick={() => applyLots(lots - 1)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626] disabled:opacity-30"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="5" x2="19" y1="12" y2="12"/></svg>
            </button>
            <span className="min-w-[2ch] text-center text-[14px] font-bold text-on-surface font-mono-tabular">{lots}</span>
            <button
              type="button"
              aria-label="Increase lots"
              disabled={lots >= maxAllowed}
              onClick={() => applyLots(lots + 1)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626] disabled:opacity-30"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" x2="12" y1="5" y2="19"/><line x1="5" x2="19" y1="12" y2="12"/></svg>
            </button>
          </div>
        </div>

        {/* Quick amount chips */}
        <div className="mt-2.5 flex gap-1.5" role="group" aria-label="Quick USDT amounts">
          {chipValues.map((v) => {
            const isMax = Math.abs(v - maxPrincipal) < 0.005;
            const active = Math.abs(amount - v) < 0.005;
            return (
              <button
                key={isMax ? 'max' : v}
                type="button"
                onClick={() => setAmountText(String(Number(v.toFixed(2))))}
                className={`h-8 flex-1 rounded-full text-[11px] font-semibold font-mono-tabular transition-colors ${
                  active
                    ? 'bg-[#F0B90B] text-[#1a1200]'
                    : 'border border-white/[0.08] bg-[#171717] text-on-surface hover:bg-[#262626]'
                }`}
              >
                {isMax ? 'Max' : formatUsd(v, 0)}
              </button>
            );
          })}
        </div>

        {/* Order summary */}
        <div className="mt-4 space-y-2 rounded-xl border border-white/[0.07] bg-[#111111] p-3.5 text-[12px] font-mono-tabular">
          <div className="flex justify-between gap-2">
            <span className="text-on-surface-variant">Estimated Allocation</span>
            <span className="font-semibold text-on-surface">
              {formatUsd(estTokens, 0)} {r.token_symbol}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-on-surface-variant">
              Lot Value ({lots} × ${formatUsd(perLot)})
            </span>
            <span className="text-on-surface">${formatUsd(lotValueTotal)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-on-surface-variant">Subscription Fee</span>
            <span className="text-[#3FE397]">${formatUsd(feeTotal)}</span>
          </div>
          <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
            <span className="font-semibold text-on-surface">Remaining Balance</span>
            <span className="font-semibold text-on-surface">${formatUsd(remainingBalance)} USDT</span>
          </div>
        </div>

        {totalCost > balance ? (
          <div className="mt-3 flex items-start gap-1.5 rounded-lg border border-[#ff3b3b]/40 bg-[#ff3b3b]/10 px-2.5 py-2 text-[11px] leading-4 text-[#ff6b6b]">
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
            <span>
              Insufficient Main Balance. You need ${formatUsd(Math.max(0, totalCost - balance))} more USDT.
            </span>
          </div>
        ) : invalidReason ? (
          <p className="mt-3 text-[12px] font-medium text-[#F0B90B]">{invalidReason}</p>
        ) : null}

        <button
          type="button"
          disabled={busy || !!invalidReason}
          onClick={openReview}
          className="mt-4 flex h-12 w-full items-center justify-center gap-1.5 rounded-xl bg-[#F0B90B] text-[14px] font-bold text-[#1a1200] transition-all hover:bg-[#FFD87F] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-40"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 12 2 2 4-4"/><path d="M5 7c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v12H5V7Z"/><path d="M22 19H2"/></svg>
          {busy ? 'Submitting…' : `Subscribe ${formatUsd(totalCost)} USDT`}
        </button>
        <p className="mt-2.5 flex items-start justify-center gap-1.5 text-center text-[11px] text-on-surface-variant">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
          Winning lots are credited after the draw. Non-winning principal refunds to Claimable automatically.
        </p>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ */
/* Launchpad / IPO presentation pieces                                 */
/* ------------------------------------------------------------------ */

const StatTile: React.FC<{ label: string; value: string; hint?: string; accent?: boolean }> = ({
  label,
  value,
  hint,
  accent,
}) => (
  <div className="min-w-0 rounded-xl border border-white/[0.06] bg-[#111111] px-3.5 py-3">
    <span className="block text-[10px] leading-[14px] font-semibold uppercase tracking-[0.12em] text-on-surface-variant truncate">{label}</span>
    <div className={`mt-1 text-[20px] leading-[25px] font-bold font-mono-tabular truncate ${accent ? 'text-[#3FE397]' : 'text-on-surface'}`}>
      {value}
    </div>
    {hint && <span className="mt-0.5 block text-[10px] leading-[14px] text-on-surface-variant truncate">{hint}</span>}
  </div>
);

const Metric: React.FC<{ label: string; value: string; valueClass?: string }> = ({ label, value, valueClass }) => (
  <div className="min-w-0">
    <span className="block text-[10px] leading-[14px] font-semibold uppercase tracking-[0.1em] text-on-surface-variant truncate">{label}</span>
    <div
      className={`mt-0.5 text-[13px] leading-[17px] font-bold font-mono-tabular truncate ${valueClass || 'text-on-surface'}`}
      title={value}
    >
      {value}
    </div>
  </div>
);

const EmptyCard: React.FC<{ text: string; action?: React.ReactNode }> = ({ text, action }) => (
  <div className="rounded-2xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-8 text-center text-sm text-on-surface-variant">
    <p>{text}</p>
    {action && <div className="mt-3 flex justify-center">{action}</div>}
  </div>
);

const ICO_NODES: Record<string, React.ReactNode> = {
  check_circle: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  how_to_vote: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  insert_chart: (
    <>
      <path d="M3 3v18h18" />
      <path d="M18 17V9" />
      <path d="M13 17V5" />
      <path d="M8 17v-3" />
    </>
  ),
  account_balance_wallet: (
    <>
      <path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" />
      <path d="M3 5v14a2 2 0 0 0 2 2h16v-5" />
      <path d="M18 12a2 2 0 0 0 0 4h4v-4Z" />
    </>
  ),
  confirmation_number: (
    <>
      <path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z" />
      <path d="M13 5v2" />
      <path d="M13 17v2" />
      <path d="M13 11v2" />
    </>
  ),
  emoji_events: (
    <>
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </>
  ),
  currency_exchange: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
      <path d="M12 18V6" />
    </>
  ),
  schedule: (
    <>
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </>
  ),
  rocket_launch: (
    <>
      <path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" />
      <path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" />
      <path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0" />
      <path d="M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" />
    </>
  ),
  trending_up: (
    <>
      <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
      <polyline points="16 7 22 7 22 13" />
    </>
  ),
  workspace_premium: (
    <>
      <circle cx="12" cy="8" r="6" />
      <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
    </>
  ),
  account_balance: (
    <>
      <line x1="3" x2="21" y1="22" y2="22" />
      <line x1="6" x2="6" y1="18" y2="11" />
      <line x1="10" x2="10" y1="18" y2="11" />
      <line x1="14" x2="14" y1="18" y2="11" />
      <line x1="18" x2="18" y1="18" y2="11" />
      <polygon points="12 2 20 7 4 7" />
    </>
  ),
  sell: (
    <>
      <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
      <circle cx="7.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  layers: (
    <>
      <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
      <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
      <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
    </>
  ),
  calculate: (
    <>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <line x1="8" x2="16" y1="6" y2="6" />
      <line x1="16" x2="16" y1="14" y2="18" />
      <path d="M16 10h.01" />
      <path d="M12 10h.01" />
      <path d="M8 10h.01" />
      <path d="M12 14h.01" />
      <path d="M8 14h.01" />
      <path d="M12 18h.01" />
      <path d="M8 18h.01" />
    </>
  ),
  calendar_month: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" x2="16" y1="2" y2="6" />
      <line x1="8" x2="8" y1="2" y2="6" />
      <line x1="3" x2="21" y1="10" y2="10" />
    </>
  ),
  casino: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
};

const Ico: React.FC<{ name: string; className?: string }> = ({ name, className = 'h-5 w-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {ICO_NODES[name] || ICO_NODES.check_circle}
  </svg>
);

const PIPELINE_STEPS = [
  { icon: 'check_circle', title: 'Snapshot', hint: 'Balance verified' },
  { icon: 'how_to_vote', title: 'Subscription', hint: 'Commit window open' },
  { icon: 'insert_chart', title: 'Allocation', hint: 'Ratio calculation' },
  { icon: 'account_balance_wallet', title: 'Distribution', hint: 'Tokens + refund' },
];

interface FeaturedSpotlightProps {
  round: PresaleRound;
  balance: number;
  committedUsd: number;
  kycVerified: boolean;
  onCommit: (round: PresaleRound, lots: number) => void;
}

const FeaturedSpotlight: React.FC<FeaturedSpotlightProps> = ({ round: r, balance, committedUsd, kycVerified, onCommit }) => {
  const [amountText, setAmountText] = useState('');
  useEffect(() => {
    setAmountText('');
  }, [r.id]);

  const perLot = perLotPriceOf(r);
  const lotSize = lotSizeOf(r);
  const feePerLot = Number(r.network_fee || 0);
  const maxLots = maxLotsFor(r);
  const maxUsd = maxLots * perLot;
  const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);
  const statusUpper = r.status.toUpperCase();
  const ended = isEndedStatus(statusUpper);
  const upcoming = statusUpper === 'UPCOMING';
  const step = roundStepOf(r);

  const amount = Math.min(maxUsd, Math.max(0, Number(amountText) || 0));
  const lots = perLot > 0 ? Math.floor(amount / perLot) : 0;
  const estTokens = lots * lotSize;
  const totalCost = amount + lots * feePerLot;
  const soldLots = Math.max(0, Number(r.sold_lots || 0));
  const totalLotsPool = Math.max(0, Number(r.total_lots || 0));
  const demandPct = totalLotsPool > 0 ? (soldLots / totalLotsPool) * 100 : 0;
  const demandX = totalLotsPool > 0 ? soldLots / totalLotsPool : 0;

  const invalidReason =
    maxLots <= 0
      ? 'This IPO is sold out.'
      : amount > maxUsd
        ? `Maximum $${formatUsd(maxUsd)} available for you.`
        : lots > maxLots
          ? `Maximum ${maxLots} lots available for you.`
          : lots < 1
            ? `Enter at least $${formatUsd(perLot)} for 1 lot.`
            : lots < minLots
              ? `Minimum ${minLots} lots per application.`
              : totalCost > balance
                ? 'Insufficient Main Balance.'
                : null;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
      <div className="lg:col-span-8 rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wide ${
              ended
                ? 'bg-[#262626] text-on-surface-variant'
                : upcoming
                  ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                  : 'bg-[#3FE397]/15 text-[#3FE397]'
            }`}
          >
            {!ended && <span className={`w-1.5 h-1.5 rounded-full ${upcoming ? 'bg-[#F0B90B]' : 'bg-[#3FE397] animate-pulse'}`} />}
            {ended ? 'Offering Ended' : upcoming ? 'Upcoming Offering' : 'Subscription Live'}
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-on-surface-variant">
            Round {r.id} {r.winning_number ? `· Winning #${r.winning_number}` : ''}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <CryptoIcon symbol={r.token_symbol} size="lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[19px] leading-[24px] font-bold text-on-surface truncate">{r.token_name}</h2>
                <span className="px-2 py-0.5 rounded bg-[#1d1f26] text-[#F0B90B] text-[10px] font-bold shrink-0">{r.token_symbol}</span>
              </div>
              <p className="text-[12px] text-on-surface-variant truncate">
                {lotSize} {r.token_symbol} per lot · Lot-based token offering
              </p>
            </div>
          </div>
          {!ended && (
            <div className="sm:min-w-[258px]">
              <EndedCountdown date={r.draw_date} upcoming={upcoming} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border border-white/[0.06] bg-[#111111] p-3.5">
          <Metric label="IPO Token Price" value={`1 ${r.token_symbol} = $${formatUsd(r.lot_price)}`} />
          <Metric label="Entry Range & Min Lot" value={`${minLots}–${maxLots} lots`} />
          <Metric
            label="Total Issue Size"
            value={`$${formatUsd(
              Number(r.total_issue_size || 0) > 0 ? Number(r.total_issue_size) : Number(r.total_lots || 0) * perLot,
              0
            )}`}
          />
          <Metric label="Lot Size" value={`${formatUsd(lotSize, 0)} ${r.token_symbol}`} />
          <Metric
            label="Demand (Oversubscribed)"
            value={`${demandX.toFixed(1)}x`}
            valueClass="text-[#3FE397]"
          />
          <Metric label="Lots Offered" value={formatUsd(Number(r.total_lots || 0), 0)} />
          <Metric label="Projected Win Payout" value={`$${formatUsd(r.projected_win_payout)}`} />
          <Metric label="Your Max Buy Limit" value={`$${formatUsd(maxUsd, 0)}`} valueClass="text-[#F0B90B]" />
        </div>

        {/* Pool subscription progress */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-on-surface-variant">
            <span>
              {formatUsd(Number(r.sold_lots || 0), 0)} / {formatUsd(Number(r.total_lots || 0), 0)} lots subscribed
            </span>
            <span className={demandPct >= 100 ? 'text-[#3FE397] font-semibold' : 'text-[#F0B90B] font-semibold'}>
              {demandPct.toFixed(1)}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-[#171717] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#F0B90B] to-[#3FE397] transition-all"
              style={{ width: `${Math.min(100, demandPct)}%` }}
            />
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-on-surface">Subscription Timeline</span>
            <span className={`text-[11px] font-semibold ${ended ? 'text-on-surface-variant' : 'text-[#3FE397]'}`}>
              {ended ? 'Completed' : `Step ${step} of 4 Active`}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {PIPELINE_STEPS.map((s, i) => {
              const index = i + 1;
              const done = index < step || ended;
              const active = index === step && !ended;
              return (
                <div
                  key={s.title}
                  className={`rounded-xl border p-2.5 ${
                    active
                      ? 'border-[#F0B90B]/50 bg-[#F0B90B]/[0.06]'
                      : done
                        ? 'border-[#3FE397]/25 bg-[#3FE397]/[0.04]'
                        : 'border-white/[0.06] bg-[#111111]'
                  }`}
                >
                  <div
                    className={`flex items-center gap-1.5 text-[11px] leading-[15px] font-bold ${
                      done ? 'text-[#3FE397]' : active ? 'text-[#F0B90B]' : 'text-on-surface-variant'
                    }`}
                  >
                    <Ico name={s.icon} className="h-3.5 w-3.5 shrink-0" />
                    {index}. {s.title}
                  </div>
                  <p className="mt-1 text-[11px] leading-[14px] text-on-surface-variant truncate">{s.hint}</p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <aside className="lg:col-span-4 rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4 sm:p-5 flex flex-col justify-between gap-5">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] leading-[20px] font-bold text-on-surface">Apply for IPO</h3>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                kycVerified ? 'bg-[#3FE397]/15 text-[#3FE397]' : 'bg-[#F0B90B]/15 text-[#F0B90B]'
              }`}
            >

              {kycVerified ? 'Eligible' : 'KYC Pending'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.06] bg-[#111111] p-3.5">
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Your Applied</span>
              <div className="mt-0.5 text-[14px] font-bold font-mono-tabular text-on-surface">${formatUsd(committedUsd)}</div>
            </div>
            <div className="text-right">
              <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-on-surface-variant">Max Limit</span>
              <div className="mt-0.5 text-[14px] font-bold font-mono-tabular text-[#F0B90B]">${formatUsd(maxUsd)}</div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="commit-amount" className="text-[12px] font-medium text-on-surface-variant">
                Amount to Invest (USDT)
              </label>
              <span className="text-[10px] text-on-surface-variant font-mono-tabular">Avail: ${formatUsd(balance)}</span>
            </div>
            <div className="relative flex items-center">
              <input
                id="commit-amount"
                type="number"
                inputMode="decimal"
                min={0}
                max={maxUsd}
                step="any"
                value={amountText}
                disabled={ended || upcoming || maxLots <= 0}
                onChange={(e) => setAmountText(e.target.value)}
                placeholder="0.00"
                className="w-full h-11 pr-16 pl-4 rounded-lg bg-[#111111] border border-white/[0.08] text-on-surface font-mono-tabular text-[14px] focus:outline-none focus:border-[#F0B90B] disabled:opacity-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <button
                type="button"
                disabled={ended || upcoming || maxLots <= 0}
                onClick={() => setAmountText(maxUsd > 0 ? String(Number(maxUsd.toFixed(2))) : '')}
                className="absolute right-2 px-2.5 py-1 rounded bg-[#1d1f26] text-[#F0B90B] text-[11px] font-bold hover:bg-[#282a30] transition-colors disabled:opacity-40"
              >
                MAX
              </button>
            </div>
            <p className="text-[10px] text-on-surface-variant font-mono-tabular">
              Network fee ${formatUsd(feePerLot)} per lot (non-refundable)
            </p>
          </div>

          <div className="flex items-center justify-between gap-2 text-[12px] pt-1">
            <span className="text-on-surface-variant">Est. Token Allocation</span>
            <span className="text-[#3FE397] font-semibold font-mono-tabular">
              {formatUsd(estTokens, 0)} {r.token_symbol}
            </span>
          </div>
        </div>

        <div className="space-y-3">
          <button
            type="button"
            disabled={ended || upcoming || !!invalidReason}
            onClick={() => onCommit(r, lots)}
            className="w-full h-12 rounded-lg bg-gradient-to-b from-[#FFD87F] to-[#F0B90B] hover:brightness-105 active:scale-[0.99] transition-all disabled:opacity-40 disabled:pointer-events-none text-[#1a1200] text-[14px] font-bold flex items-center justify-center gap-2"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            {upcoming ? `Opens ${formatShortDate(r.draw_date)}` : ended ? 'Offering Ended' : 'Apply with USDT'}
          </button>
          <div className="flex items-start gap-2 text-on-surface-variant">
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
            <span className="text-[11px] leading-[15px]">
              {ended
                ? `This offering ended on ${formatShortDate(r.draw_date)}.`
                : upcoming
                  ? 'Subscription has not opened yet. Watch the countdown to the draw.'
                  : invalidReason || `Funds locked until distribution on ${formatShortDate(r.draw_date)}.`}
            </span>
          </div>
        </div>
      </aside>
    </section>
  );
};

const UpcomingOfferingRow: React.FC<{ round: PresaleRound }> = ({ round: r }) => {
  const perLot = perLotPriceOf(r);
  const hardCap = Number(r.total_issue_size || 0) > 0 ? Number(r.total_issue_size) : Number(r.total_lots || 0) * perLot;

  return (
    <article className="rounded-2xl border border-white/[0.07] bg-[#0d0d0d] p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <CryptoIcon symbol={r.token_symbol} size="lg" />
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-[15px] leading-[20px] font-bold text-on-surface truncate">{r.token_name}</h3>
            <span className="px-2 py-0.5 rounded bg-[#1d1f26] text-[#F0B90B] text-[10px] font-bold shrink-0">{r.token_symbol}</span>
          </div>
          <p className="text-[12px] text-on-surface-variant truncate">
            {lotSizeOf(r)} {r.token_symbol} per lot · Upcoming token offering
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 xl:gap-7 xl:text-right">
        <Metric label="Initial Rate" value={`1 ${r.token_symbol} = $${formatUsd(r.lot_price)}`} />
        <Metric label="Hard Cap" value={`$${formatUsd(hardCap, 0)}`} valueClass="text-[#F0B90B]" />
        <Metric label="Draw Date" value={formatShortDate(r.draw_date)} />
      </div>

      <button
        type="button"
        disabled
        className="shrink-0 h-10 px-4 rounded-lg border border-white/[0.07] bg-[#171717] text-on-surface-variant text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-not-allowed"
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="M4.2 2.4C2.8 3.6 2 5.2 2 7"/><path d="M19.8 2.4C21.2 3.6 22 5.2 22 7"/></svg>
        Opens {formatShortDate(r.draw_date)}
      </button>
    </article>
  );
};

const TrackRecordTable: React.FC<{
  rounds: PresaleRound[];
  summaryByRound: Map<string, { lots: number; committed: number; winPayout: number; refunded: number }>;
}> = ({ rounds, summaryByRound }) => (
  <section className="rounded-2xl border border-white/[0.08] bg-[#0d0d0d] overflow-hidden">
    <div className="p-4 sm:p-5 border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="text-[15px] leading-[20px] font-bold text-on-surface">Past Track Record</h2>
        <p className="text-[12px] text-on-surface-variant mt-0.5">Historical performance from completed Nepefy IPOs</p>
      </div>
      <span className="text-[11px] font-semibold text-[#3FE397] font-mono-tabular">{rounds.length} Projects Settled</span>
    </div>
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse min-w-[720px]">
        <thead>
          <tr className="border-b border-white/[0.06] bg-[#111111]">
            {['Project', 'Issue Price', 'Win Lot Value', 'Total Raised', 'Your Result'].map((h, i) => (
              <th
                key={h}
                className={`px-5 py-3 text-[10px] font-bold uppercase tracking-[0.12em] text-on-surface-variant ${i === 0 ? '' : 'text-right'}`}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {rounds.map((r) => {
            const summary = summaryByRound.get(r.id);
            const perLot = perLotPriceOf(r);
            const raised = Number(r.sold_lots || 0) * perLot;
            let resultNode: React.ReactNode = <span className="text-on-surface-variant">—</span>;
            if (summary && summary.lots > 0) {
              if (summary.winPayout > 0) {
                resultNode = <span className="text-[#3FE397] font-semibold">Won ${formatUsd(summary.winPayout)}</span>;
              } else if (summary.refunded > 0) {
                resultNode = <span className="text-[#F0B90B] font-semibold">Refunded ${formatUsd(summary.refunded)}</span>;
              } else {
                resultNode = <span className="text-on-surface-variant">{summary.lots} lots pending</span>;
              }
            }
            return (
              <tr key={r.id} className="hover:bg-white/[0.02] transition-colors">
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <CryptoIcon symbol={r.token_symbol} size="md" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-on-surface truncate">{r.token_name}</div>
                      <div className="text-[11px] text-on-surface-variant truncate">
                        {r.token_symbol} · {r.winning_number ? `Winning #${r.winning_number}` : r.status}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="px-5 py-3.5 text-right text-[12px] font-mono-tabular text-on-surface">${formatUsd(r.lot_price)}</td>
                <td className="px-5 py-3.5 text-right text-[12px] font-mono-tabular text-on-surface">${formatUsd(r.projected_win_payout)}</td>
                <td className="px-5 py-3.5 text-right text-[12px] font-mono-tabular text-on-surface-variant">${formatUsd(raised, 0)}</td>
                <td className="px-5 py-3.5 text-right text-[12px] font-mono-tabular">{resultNode}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  </section>
);

const ParticipationSteps: React.FC = () => (
  <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
    {[
      { title: 'Hold USDT', text: 'Keep USDT in your Main Balance before the application window closes.' },
      { title: 'Apply for Lots', text: 'Pick your lots within the per-user minimum and maximum; the fee is charged per lot.' },
      { title: 'Get Tokens or Refund', text: 'Winning lots credit tokens after the draw; losing principal returns to Claimable automatically.' },
    ].map((s, i) => (
      <div key={s.title} className="rounded-2xl border border-white/[0.07] bg-[#0d0d0d] p-4 flex items-start gap-3">
        <span className="w-7 h-7 rounded-full bg-[#1d1f26] border border-white/[0.08] text-[#F0B90B] flex items-center justify-center text-[11px] font-bold shrink-0">
          {i + 1}
        </span>
        <div className="min-w-0">
          <h3 className="text-[13px] leading-[17px] font-bold text-on-surface">{s.title}</h3>
          <p className="mt-1 text-[12px] leading-[16px] text-on-surface-variant">{s.text}</p>
        </div>
      </div>
    ))}
  </section>
);

const OfferingRulesRow: React.FC<{
  round: PresaleRound;
  kycVerified: boolean;
  mine?: { lots: number; committed: number; winPayout: number; refunded: number } | null;
}> = ({ round: r, kycVerified, mine }) => {
  const perLot = perLotPriceOf(r);
  const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);
  const maxLots = maxLotsFor(r);
  const feePerLot = Number(r.network_fee || 0);
  const listingDate = r.listing_date || r.draw_date;
  const rules = [
    { label: 'Min / Max per user', value: `${minLots}–${maxLots} lots` },
    { label: 'Lot value', value: `$${formatUsd(perLot)}` },
    { label: 'Network fee', value: `$${formatUsd(feePerLot)} / lot` },
    { label: 'Commit pair', value: 'USDT' },
    { label: 'Draw / settlement', value: formatShortDate(r.draw_date) },
    { label: 'Listing', value: formatShortDate(listingDate) },
    { label: 'Non-winning lots', value: 'Principal auto-refunded' },
    { label: 'Eligibility', value: kycVerified ? 'KYC verified' : 'KYC required' },
  ];

  const lotsHeld = Number(mine?.lots || 0);
  const sharePct = Number(r.total_lots || 0) > 0 ? (lotsHeld / Number(r.total_lots)) * 100 : 0;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
      <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
          <div>
            <h2 className="text-[15px] leading-[20px] font-bold text-on-surface">Offering Rules &amp; Lock-up</h2>
            <p className="text-[12px] text-on-surface-variant mt-0.5">How this round settles and when tokens unlock</p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#111111] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#3FE397]">
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>
            Audited
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {rules.map((rule) => (
            <div key={rule.label} className="rounded-lg border border-white/[0.06] bg-[#111111] px-3 py-2.5 min-w-0">
              <div className="text-[10px] leading-[14px] uppercase tracking-wide text-on-surface-variant truncate">{rule.label}</div>
              <div className="mt-0.5 text-[12px] leading-[16px] font-semibold text-on-surface truncate">{rule.value}</div>
            </div>
          ))}
        </div>

        <div className="flex items-start gap-2 pt-1 text-on-surface-variant">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>
          <span className="text-[11px] leading-[15px]">
            Tokens are distributed after the draw settles. Locked lots cannot be withdrawn before distribution; losing
            principal returns to Claimable automatically.
          </span>
        </div>
      </div>

      <div className="lg:col-span-5 rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4 sm:p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
          <div>
            <h2 className="text-[15px] leading-[20px] font-bold text-on-surface">Your Position</h2>
            <p className="text-[12px] text-on-surface-variant mt-0.5">{r.token_symbol} allocation in this round</p>
          </div>
          <span className="font-mono-tabular text-[11px] font-semibold text-[#F0B90B]">{sharePct.toFixed(2)}% of pool</span>
        </div>

        {lotsHeld > 0 ? (
          <div className="divide-y divide-white/[0.05] text-[12px]">
            {[
              { label: 'Lots applied', value: `${formatUsd(lotsHeld, 0)} lots`, cls: 'text-on-surface' },
              { label: 'Principal committed', value: `$${formatUsd(Number(mine?.committed || 0))}`, cls: 'text-on-surface' },
              { label: 'Win payouts', value: `+$${formatUsd(Number(mine?.winPayout || 0))}`, cls: 'text-[#3FE397]' },
              { label: 'Refunded principal', value: `$${formatUsd(Number(mine?.refunded || 0))}`, cls: 'text-[#F0B90B]' },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-2 py-2">
                <span className="text-on-surface-variant">{row.label}</span>
                <span className={`font-mono-tabular font-semibold ${row.cls}`}>{row.value}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-6 text-center text-[12px] leading-[16px] text-on-surface-variant">
            No application yet in this round. Commit USDT above to receive lot ticket numbers.
          </div>
        )}

        <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11px] text-on-surface-variant">
          <span>Win chance scales with lots held</span>
          <span className="font-mono-tabular text-on-surface">{formatUsd(Number(r.projected_win_payout), 0)} USDT / win lot</span>
        </div>
      </div>
    </section>
  );
};

const CompactCountdown: React.FC<{ date: string }> = ({ date }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const target = Date.parse(date);
  if (!Number.isFinite(target)) return null;
  const diff = Math.max(0, target - now);
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return (
    <span className="inline-flex items-center gap-1 font-mono-tabular tabular-nums">
      <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
      {d}d {String(h).padStart(2, '0')}h {String(m).padStart(2, '0')}m
    </span>
  );
};

const MobileIpoCard: React.FC<{ round: PresaleRound; onApply: (r: PresaleRound) => void }> = ({
  round: r,
  onApply,
}) => {
  const perLot = perLotPriceOf(r);
  const upcoming = r.status.toUpperCase() === 'UPCOMING';
  const ended = isEndedStatus(r.status);
  const totalLotsPool = Math.max(0, Number(r.total_lots || 0));
  const demand = totalLotsPool > 0 ? Number(r.sold_lots || 0) / totalLotsPool : 0;
  const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);

  return (
    <article className="space-y-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4">
      <header className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <CryptoIcon symbol={r.token_symbol} size="md" />
          <div className="min-w-0">
            <h3 className="truncate text-[15px] leading-[20px] font-bold text-on-surface">{r.token_name}</h3>
            <p className="truncate text-[11px] leading-[15px] text-on-surface-variant">
              {r.token_symbol} · Token Launch
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
            ended
              ? 'bg-[#262626] text-on-surface-variant'
              : upcoming
                ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                : 'bg-[#3FE397]/15 text-[#3FE397]'
          }`}
        >
          {!ended && !upcoming && <span className="h-1.5 w-1.5 rounded-full bg-[#3FE397] animate-pulse" />}
          {upcoming ? 'Upcoming' : ended ? 'Ended' : 'Live'}
        </span>
      </header>

      <div className="grid grid-cols-3 gap-2 rounded-lg border border-white/[0.05] bg-[#111111] p-2.5 font-mono-tabular">
        <div className="min-w-0">
          <span className="block text-[10px] leading-[13px] text-on-surface-variant">Offer Price</span>
          <span className="block truncate text-[12px] leading-[16px] font-semibold text-on-surface">
            ${formatUsd(r.lot_price)}
          </span>
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] leading-[13px] text-on-surface-variant">Subscribed</span>
          <span className="block truncate text-[12px] leading-[16px] font-semibold text-[#3FE397]">
            {demand.toFixed(1)}x
          </span>
        </div>
        <div className="min-w-0">
          <span className="block text-[10px] leading-[13px] text-on-surface-variant">Min Lot</span>
          <span className="block truncate text-[12px] leading-[16px] font-semibold text-on-surface">
            ${formatUsd(minLots * perLot, 0)}
          </span>
        </div>
      </div>

      <footer className="flex items-center justify-between gap-2">
        <span className="text-[11px] leading-[15px] text-on-surface-variant">
          {ended ? `Ended ${formatShortDate(r.draw_date)}` : <CompactCountdown date={r.draw_date} />}
        </span>
        {upcoming ? (
          <button
            type="button"
            disabled
            className="h-8 shrink-0 rounded-lg border border-[#262626] bg-[#171717] px-4 text-[11px] font-semibold text-on-surface-variant"
          >
            Opens Soon
          </button>
        ) : ended ? (
          <span className="text-[11px] font-semibold text-on-surface-variant">Settled</span>
        ) : (
          <button
            type="button"
            onClick={() => onApply(r)}
            className="h-8 shrink-0 rounded-lg bg-[#F0B90B] px-4 text-[11px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
          >
            Subscribe
          </button>
        )}
      </footer>
    </article>
  );
};

const DesktopUpcomingIpos: React.FC<{
  upcomingRounds: PresaleRound[];
  onBrowseLive: () => void;
}> = ({ upcomingRounds, onBrowseLive }) => {
  const [query, setQuery] = useState('');
  const [reminders, setReminders] = useState<Record<string, boolean>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const q = query.trim().toLowerCase();
  const matches = (r: PresaleRound) => !q || `${r.token_name} ${r.token_symbol}`.toLowerCase().includes(q);
  const sorted = [...upcomingRounds.filter(matches)].sort((a, b) => {
    const ta = Date.parse(a.start_at || a.draw_date);
    const tb = Date.parse(b.start_at || b.draw_date);
    return (Number.isFinite(ta) ? ta : Infinity) - (Number.isFinite(tb) ? tb : Infinity);
  });
  const featured = sorted[0] || null;
  const rest = sorted.slice(1);

  const openLabel = (r: PresaleRound) => (r.start_at ? formatShortDate(r.start_at) : 'TBA');
  const daysUntil = (r: PresaleRound) => {
    const ms = Date.parse(r.start_at || r.draw_date) - nowMs;
    if (!Number.isFinite(ms)) return 'TBA';
    if (ms <= 0) return 'Opening Soon';
    return `In ${Math.max(1, Math.ceil(ms / 86400000))} Days`;
  };
  const toggleReminder = (id: string) => setReminders((prev) => ({ ...prev, [id]: !prev[id] }));
  const reminderCount = Object.values(reminders).filter(Boolean).length;

  const featuredOpenMs = featured ? Date.parse(featured.start_at || featured.draw_date) : NaN;
  const countdownMs = Number.isFinite(featuredOpenMs) ? Math.max(0, featuredOpenMs - nowMs) : 0;
  const countdown = [
    { label: 'Days', value: Math.floor(countdownMs / 86400000) },
    { label: 'Hours', value: Math.floor((countdownMs % 86400000) / 3600000) },
    { label: 'Mins', value: Math.floor((countdownMs % 3600000) / 60000) },
  ];

  const notifyButton = (r: PresaleRound, big = false) => {
    const active = Boolean(reminders[r.id]);
    return (
      <button
        type="button"
        onClick={() => toggleReminder(r.id)}
        className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 font-semibold transition-colors ${
          big ? 'h-11 text-[13px]' : 'h-10 text-[12px]'
        } ${
          active
            ? 'border border-[#3FE397]/40 bg-[#3FE397]/15 text-[#3FE397]'
            : big
              ? 'bg-[#F0B90B] text-[#1a1200] hover:bg-[#FFD87F]'
              : 'border border-[#262626] bg-[#171717] text-on-surface hover:border-[#F0B90B] hover:text-[#F0B90B]'
        }`}
      >
        <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
        {active ? 'Reminder Set' : big ? 'Remind Me at Launch' : 'Notify Me'}
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* Featured next launch */}
      {!featured && upcomingRounds.length === 0 && (
        <EmptyCard
          text="No upcoming IPOs right now. New offerings will appear here before their subscription opens."
          action={
            <button
              type="button"
              onClick={onBrowseLive}
              className="rounded-lg bg-[#F0B90B] px-4 py-2 text-[12px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
            >
              Browse Live Offerings
            </button>
          }
        />
      )}
      {featured && (
        <section className="flex flex-col justify-between gap-6 rounded-xl border border-[#F0B90B]/40 bg-[#171717] p-6 xl:flex-row xl:items-center">
          <div className="flex-1 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <CryptoIcon symbol={featured.token_symbol} size="lg" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#F0B90B] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#1a1200]">
                    Next to Launch
                  </span>
                  <span className="rounded-full bg-[#262626] px-2.5 py-0.5 text-[10px] font-semibold text-on-surface-variant">
                    {featured.status} • Verified
                  </span>
                </div>
                <h2 className="mt-1 text-[22px] leading-[28px] font-bold text-on-surface">
                  {featured.token_name} <span className="text-[#F0B90B]">({featured.token_symbol})</span>
                </h2>
              </div>
            </div>

            <p className="max-w-2xl text-[12px] leading-[18px] text-on-surface-variant">
              IPO subscription for {featured.token_name} shares at ${formatUsd(featured.lot_price)} per share.{' '}
              {formatUsd(lotSizeOf(featured), 0)} shares per lot, {Math.max(1, Math.floor(Number(featured.min_lots || 1)))}–
              {Math.max(1, Math.floor(Number(featured.max_lots || 1)))} lots per application.
            </p>

            <div className="grid grid-cols-2 gap-4 pt-1 sm:grid-cols-4">
              {[
                { label: 'Est. Share Price', value: `$${formatUsd(featured.lot_price)} USDT`, cls: 'text-on-surface' },
                { label: '1 Lot Size', value: `${formatUsd(lotSizeOf(featured), 0)} Shares ($${formatUsd(perLotPriceOf(featured))})`, cls: 'text-[#F0B90B]' },
                { label: 'Target Raise', value: `$${formatUsd(Number(featured.total_lots) * perLotPriceOf(featured), 0)}`, cls: 'text-on-surface' },
                { label: 'Opens On', value: openLabel(featured), cls: 'text-[#3FE397]' },
              ].map((m) => (
                <div key={m.label} className="rounded-lg border border-[#262626] bg-[#0d0d0d] p-3">
                  <div className="text-[10px] leading-[13px] text-on-surface-variant">{m.label}</div>
                  <div className={`mt-0.5 truncate text-[13px] font-semibold font-mono-tabular ${m.cls}`}>{m.value}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Countdown & notify */}
          <div className="flex w-full shrink-0 flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-5 xl:w-80">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-medium text-on-surface-variant">
                {featured.start_at ? 'Subscription Opens In' : 'Subscription Window'}
              </span>
              <span className="h-2 w-2 rounded-full bg-[#F0B90B]" />
            </div>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              {countdown.map((c) => (
                <div key={c.label} className="rounded-lg border border-[#262626] bg-[#111111] p-2.5">
                  <div className="text-[20px] leading-[26px] font-bold text-[#F0B90B] font-mono-tabular">
                    {String(c.value).padStart(2, '0')}
                  </div>
                  <div className="text-[10px] text-on-surface-variant">{c.label}</div>
                </div>
              ))}
            </div>
            {notifyButton(featured, true)}
            <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
              <span>Lots Available</span>
              <span className="font-semibold text-[#3FE397] font-mono-tabular">
                {formatUsd(Math.max(0, Number(featured.total_lots) - Number(featured.sold_lots)), 0)} / {formatUsd(Number(featured.total_lots), 0)}
              </span>
            </div>
          </div>
        </section>
      )}

      {/* Upcoming grid */}
      {rest.length > 0 && (
        <section className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">More Upcoming Offerings</h2>
              <p className="text-[11px] leading-[15px] text-on-surface-variant">
                Verified companies scheduled to open their subscription windows.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-[#F0B90B] px-3 py-1.5 text-[10px] font-semibold text-[#1a1200]">
                All Upcoming ({rest.length})
              </span>
              <div className="flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-1.5">
                <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search upcoming IPOs..."
                  aria-label="Search upcoming IPOs"
                  className="w-44 bg-transparent text-[11px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {rest.map((r) => (
              <article
                key={r.id}
                className="flex flex-col justify-between gap-5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <CryptoIcon symbol={r.token_symbol} size="md" />
                      <div>
                        <h3 className="text-[16px] leading-[21px] font-bold text-on-surface">{r.token_name}</h3>
                        <span className="text-[10px] leading-[13px] text-on-surface-variant">
                          {r.token_symbol} • Token Launch
                        </span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-[#262626] bg-[#171717] px-2.5 py-1 text-[10px] font-semibold text-[#F0B90B]">
                      {daysUntil(r)}
                    </span>
                  </div>

                  <p className="text-[11px] leading-[16px] text-on-surface-variant">
                    Subscribe to {r.token_name} IPO shares at ${formatUsd(r.lot_price)} per share.{" "}
                    {formatUsd(lotSizeOf(r), 0)} shares per lot.
                  </p>

                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#262626] bg-[#111111] p-3.5 font-mono-tabular">
                    <div>
                      <div className="text-[10px] leading-[13px] text-on-surface-variant">Share Price</div>
                      <div className="text-[12px] font-semibold text-on-surface">${formatUsd(r.lot_price)} USDT</div>
                    </div>
                    <div>
                      <div className="text-[10px] leading-[13px] text-on-surface-variant">
                        1 Lot ({formatUsd(lotSizeOf(r), 0)} Shares)
                      </div>
                      <div className="text-[12px] font-semibold text-[#F0B90B]">${formatUsd(perLotPriceOf(r))}</div>
                    </div>
                    <div>
                      <div className="text-[10px] leading-[13px] text-on-surface-variant">Total Offering</div>
                      <div className="text-[11px] font-semibold text-on-surface">
                        {formatUsd(Number(r.total_lots) * lotSizeOf(r), 0)} {r.token_symbol}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] leading-[13px] text-on-surface-variant">Opens</div>
                      <div className="text-[11px] font-semibold text-[#3FE397]">{openLabel(r)}</div>
                    </div>
                  </div>
                </div>
                {notifyButton(r)}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Launch schedule table */}
      <section className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">Launch Schedule &amp; Key Dates</h2>
            <p className="text-[11px] leading-[15px] text-on-surface-variant">
              Plan your USDT allocation ahead of each offering window.
            </p>
          </div>
          <span className="rounded-full border border-[#262626] bg-[#171717] px-3 py-1 text-[10px] text-on-surface-variant">
            Reminders Active: <strong className="text-[#F0B90B]">{reminderCount}</strong>
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#262626] text-[10px] uppercase tracking-wider text-on-surface-variant">
                <th className="py-3 pr-4 font-medium">Company</th>
                <th className="px-4 py-3 font-medium">Est. Price</th>
                <th className="px-4 py-3 font-medium">Min. Lot</th>
                <th className="px-4 py-3 font-medium">Subscription Window</th>
                <th className="px-4 py-3 font-medium">Est. Listing</th>
                <th className="py-3 pl-4 text-right font-medium">Readiness</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626]/60 text-[11px]">
              {sorted.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-on-surface-variant">
                    No upcoming IPOs scheduled yet.
                  </td>
                </tr>
              )}
              {sorted.map((r) => (
                <tr key={r.id}>
                  <td className="py-3.5 pr-4 font-medium text-on-surface">
                    {r.token_name} <span className="text-[#F0B90B]">({r.token_symbol})</span>
                  </td>
                  <td className="px-4 py-3.5 text-on-surface font-mono-tabular">${formatUsd(r.lot_price)}</td>
                  <td className="px-4 py-3.5 font-medium text-[#F0B90B] font-mono-tabular">
                    ${formatUsd(Math.max(1, Math.floor(Number(r.min_lots || 1))) * perLotPriceOf(r))}
                  </td>
                  <td className="px-4 py-3.5 text-on-surface font-mono-tabular">
                    {openLabel(r)} – {formatShortDate(r.end_at || r.draw_date)}
                  </td>
                  <td className="px-4 py-3.5 text-on-surface-variant font-mono-tabular">
                    {formatShortDate(r.listing_date || r.draw_date)}
                  </td>
                  <td className="py-3.5 pl-4 text-right">
                    <span className="rounded-full bg-[#F0B90B]/15 px-2.5 py-1 text-[10px] font-semibold text-[#F0B90B]">
                      {r.start_at ? 'Scheduled' : 'Awaiting Schedule'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const DesktopIpoAllocationDraw: React.FC<{
  tickets: PresaleTicket[];
  rounds: PresaleRound[];
  onViewAll: (tab: TabKey) => void;
}> = ({ tickets, rounds, onViewAll }) => {
  const roundsById = useMemo(() => new Map(rounds.map((r) => [r.id, r])), [rounds]);
  const drawRounds = useMemo(
    () =>
      [...rounds
        .filter((r) => Boolean(r.winning_number) || tickets.some((t) => t.round_id === r.id))
        .sort((a, b) => Date.parse(b.draw_date) - Date.parse(a.draw_date))],
    [rounds, tickets]
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const selected = drawRounds.find((r) => r.id === selectedId) || drawRounds[0] || null;

  const myTickets = selected ? tickets.filter((t) => t.round_id === selected.id) : [];
  const myWon = myTickets.filter((t) => t.result === 'WIN');
  const myLost = myTickets.filter((t) => t.result === 'LOSS');
  const myPending = myTickets.filter((t) => t.result === 'PENDING');
  const myLots = myTickets.reduce((s, t) => s + Number(t.lots_count || 0), 0);
  const wonLots = myWon.reduce((s, t) => s + Number(t.lots_count || 0), 0);
  const creditedTokens = myWon.reduce(
    (s, t) => s + Number(t.lots_count || 0) * Number(t.tokens_per_lot || 0),
    0
  );
  const refundedUsd = myLost.reduce((s, t) => s + Number(t.payout_amount || t.principal_paid || 0), 0);
  const lockedUsd = myPending.reduce((s, t) => s + Number(t.principal_paid || 0), 0);

  const allWonLots = tickets.filter((t) => t.result === 'WIN').reduce((s, t) => s + Number(t.lots_count || 0), 0);
  const allWonUsd = tickets.filter((t) => t.result === 'WIN').reduce((s, t) => s + Number(t.payout_amount || 0), 0);
  const allRefundedUsd = tickets
    .filter((t) => t.result === 'LOSS')
    .reduce((s, t) => s + Number(t.payout_amount || t.principal_paid || 0), 0);
  const allPending = tickets.filter((t) => t.result === 'PENDING').length;
  const myOrders = new Set(tickets.map((t) => t.round_id)).size;

  const nowMs = Date.now();
  const nextDraw = [...rounds]
    .filter((r) => !isEndedStatus(r.status) && Number.isFinite(Date.parse(r.draw_date)) && Date.parse(r.draw_date) >= nowMs)
    .sort((a, b) => Date.parse(a.draw_date) - Date.parse(b.draw_date))[0] || null;

  const winNumber = selected?.winning_number ? String(selected.winning_number).replace(/\D/g, '').slice(0, 6) : '';
  const digits = winNumber ? winNumber.split('') : ['–', '–', '–', '–', '–', '–'];

  const ticketChip = (t: PresaleTicket) => {
    const num = t.ticket_numbers?.[0] || t.id.replace(/[^A-Z0-9]/gi, '').slice(-4).toUpperCase();
    const st =
      t.result === 'WIN'
        ? { label: 'Won', cls: 'border-[#3FE397]/30 bg-[#3FE397]/15 text-[#3FE397]' }
        : t.result === 'LOSS'
          ? { label: 'Refunded', cls: 'border-[#262626] bg-[#171717] text-on-surface-variant' }
          : { label: 'Pending', cls: 'border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#F0B90B]' };
    return (
      <span key={t.id} className={`rounded-lg border px-2.5 py-1 text-[10px] font-mono-tabular ${st.cls}`}>
        #{num} • {st.label}
      </span>
    );
  };

  const groupedByRound = useMemo(() => {
    const map = new Map<string, PresaleTicket[]>();
    for (const t of tickets) {
      const list = map.get(t.round_id) || [];
      list.push(t);
      map.set(t.round_id, list);
    }
    return [...map.entries()].sort((a, b) => {
      const ra = roundsById.get(a[0]);
      const rb = roundsById.get(b[0]);
      return Date.parse(rb?.draw_date || '') - Date.parse(ra?.draw_date || '') || 0;
    });
  }, [tickets, roundsById]);

  const historyRows = drawRounds.slice(0, 8);

  const ticketSection = groupedByRound.length === 0 ? (
    <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#111111] p-6 text-center text-[12px] text-on-surface-variant">
      No draw tickets yet. Subscribe to an open IPO and your tickets will appear here.
      <button type="button" onClick={() => onViewAll('ACTIVE')} className="mt-2 block w-full text-[11px] font-semibold text-[#F0B90B] hover:underline">
        Browse Live Offerings →
      </button>
    </div>
  ) : (
    groupedByRound.map(([roundId, list]) => {
      const round = roundsById.get(roundId);
      const won = list.filter((t) => t.result === 'WIN');
      const lost = list.filter((t) => t.result === 'LOSS');
      const pending = list.filter((t) => t.result === 'PENDING');
      const credited = won.reduce((s, t) => s + Number(t.lots_count || 0) * Number(t.tokens_per_lot || 0), 0);
      const refund = lost.reduce((s, t) => s + Number(t.payout_amount || t.principal_paid || 0), 0);
      const locked = pending.reduce((s, t) => s + Number(t.principal_paid || 0), 0);
      const shown = list.slice(0, 6);
      return (
        <div
          key={roundId}
          className={`space-y-2.5 rounded-xl border bg-[#111111] p-4 ${
            pending.length > 0 ? 'border-[#F0B90B]/35' : 'border-[#262626]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[14px] font-bold text-on-surface">{round?.token_name || 'IPO'}</span>
              <span className="shrink-0 rounded bg-[#262626] px-1.5 py-0.5 text-[9px] text-on-surface-variant">
                {round?.token_symbol || 'IPO'}
              </span>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                pending.length > 0 ? 'bg-[#F0B90B]/15 text-[#F0B90B]' : 'bg-[#3FE397]/15 text-[#3FE397]'
              }`}
            >
              {pending.length > 0
                ? `Draw ${formatShortDate(round?.draw_date || '')}`
                : `Won ${won.length} / ${list.length} Lots`}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">{shown.map(ticketChip)}</div>
          {list.length > shown.length && (
            <div className="text-[10px] text-on-surface-variant">+{list.length - shown.length} more tickets</div>
          )}
          <div className="flex flex-wrap justify-between gap-2 border-t border-white/[0.06] pt-2 text-[10px]">
            <span className="text-on-surface-variant">
              Credited: <strong className="text-on-surface">{formatUsd(credited, 0)} {round?.token_symbol || ''}</strong>
            </span>
            {refund > 0 && (
              <span className="text-[#F0B90B]">
                Refund: <strong>${formatUsd(refund)} USDT</strong>
              </span>
            )}
            {locked > 0 && (
              <span className="text-on-surface-variant">
                Locked: <strong className="text-[#F0B90B]">${formatUsd(locked)} USDT</strong>
              </span>
            )}
          </div>
        </div>
      );
    })
  );

  return (
    <div className="space-y-5">
      {/* KPI summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            icon: 'confirmation_number',
            label: 'My Draw Tickets',
            value: `${tickets.reduce((s, t) => s + Number(t.lots_count || 0), 0)} Lots`,
            hint: `(${myOrders} Orders)`,
            cls: 'text-on-surface',
          },
          {
            icon: 'emoji_events',
            label: 'Allocated (Won)',
            value: `${allWonLots} Lots`,
            hint: `($${formatUsd(allWonUsd)})`,
            cls: 'text-[#3FE397]',
          },
          {
            icon: 'currency_exchange',
            label: 'Refunded to Wallet',
            value: `$${formatUsd(allRefundedUsd)}`,
            hint: 'USDT',
            cls: 'text-on-surface',
          },
          {
            icon: 'schedule',
            label: 'Next Draw',
            value: nextDraw ? `${nextDraw.token_symbol} • ${formatShortDate(nextDraw.draw_date)}` : 'No draw scheduled',
            hint: '',
            cls: 'text-[#F0B90B]',
          },
        ].map((k) => (
          <div key={k.label} className="flex items-center gap-3.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
              <Ico name={k.icon} className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <span className="block truncate text-[10px] leading-[13px] text-on-surface-variant">{k.label}</span>
              <div className={`truncate text-[17px] leading-[23px] font-bold font-mono-tabular ${k.cls}`}>
                {k.value}{' '}
                {k.hint && <span className="text-[10px] font-medium text-on-surface-variant">{k.hint}</span>}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* Draw event + my tickets */}
      <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {selected ? <CryptoIcon symbol={selected.token_symbol} size="md" /> : (
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F0B90B] text-[#1a1200]">
                  <Ico name="casino" className="h-6 w-6" />
                </span>
              )}
              <div>
                <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">
                  {selected ? `${selected.token_name} (${selected.token_symbol}) — Draw` : 'IPO Draw Event'}
                </h2>
                <p className="text-[11px] leading-[15px] text-on-surface-variant">
                  {selected
                    ? `${selected.winning_number ? 'Completed' : 'Scheduled'} ${formatShortDate(selected.draw_date)} • Provably fair lottery`
                    : 'Select an IPO to inspect its draw'}
                </p>
              </div>
            </div>
            {drawRounds.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto rounded-lg border border-[#262626] bg-[#111111] p-1">
                {drawRounds.slice(0, 4).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`whitespace-nowrap rounded-md px-3 py-1 text-[10px] font-semibold transition-colors ${
                      selected?.id === r.id ? 'bg-[#F0B90B] text-[#1a1200]' : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {r.token_symbol}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Pool Lots', value: selected ? formatUsd(Number(selected.total_lots), 0) : '–' },
              { label: 'Sold Lots', value: selected ? formatUsd(Number(selected.sold_lots), 0) : '–' },
              { label: 'My Tickets', value: String(myTickets.length) },
              { label: 'Draw Status', value: selected?.winning_number ? 'Completed' : selected ? 'Pending' : '–' },
            ].map((m) => (
              <div key={m.label} className="rounded-xl border border-[#262626] bg-[#111111] p-3.5">
                <div className="text-[10px] leading-[13px] text-on-surface-variant">{m.label}</div>
                <div className={`mt-0.5 text-[14px] font-bold font-mono-tabular ${m.label === 'Draw Status' && m.value === 'Completed' ? 'text-[#3FE397]' : 'text-on-surface'}`}>
                  {m.value}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-3 rounded-xl border border-[#262626] bg-[#111111] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[12px] font-bold text-on-surface">Winning Ticket Number</div>
                <p className="text-[10px] text-on-surface-variant">
                  Tickets holding this exact verified draw number receive full lot allocation.
                </p>
              </div>
              <span className="rounded-full border border-[#3FE397]/30 bg-[#3FE397]/15 px-2.5 py-1 text-[10px] font-semibold text-[#3FE397]">
                {selected?.winning_number ? 'Verified Draw' : 'Awaiting Draw'}
              </span>
            </div>
            <div className="grid grid-cols-6 gap-2.5">
              {digits.map((d, i) => (
                <div
                  key={i}
                  className={`rounded-lg border py-2.5 text-center text-[18px] leading-[24px] font-bold font-mono-tabular ${
                    winNumber
                      ? 'border-[#F0B90B]/50 bg-[#262626] text-[#F0B90B]'
                      : 'border-[#262626] bg-[#171717] text-on-surface-variant'
                  }`}
                >
                  {d}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-[#262626] bg-[#111111] p-4">
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>
            <div className="space-y-1">
              <div className="text-[12px] font-bold text-on-surface">Automatic Refund Guarantee</div>
              <p className="text-[10px] leading-[15px] text-on-surface-variant">
                Any unallocated lot is automatically refunded in full to your Claimable Wallet after the draw settles
                — no manual claim required for refunds.
              </p>
            </div>
          </div>
        </div>

        {/* My draw tickets */}
        <div className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">My Draw Tickets</h2>
              <p className="text-[11px] leading-[15px] text-on-surface-variant">Instant status for your subscribed IPO lots.</p>
            </div>
            <span className="shrink-0 rounded-full border border-[#F0B90B]/40 bg-[#F0B90B]/15 px-2.5 py-1 text-[10px] font-semibold text-[#F0B90B]">
              {myOrders} Application{myOrders === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex max-h-[520px] flex-col gap-3 overflow-y-auto pr-0.5">{ticketSection}</div>

          <button
            type="button"
            onClick={() => setVerified(true)}
            disabled={tickets.length === 0}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F0B90B] px-4 py-3 text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F] disabled:pointer-events-none disabled:opacity-40"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" x2="8" y1="13" y2="13"/><line x1="16" x2="8" y1="17" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
            Verify All Draw Tickets
          </button>

          {verified && (
            <div className="flex items-center gap-2 rounded-lg border border-[#3FE397]/40 bg-[#3FE397]/15 p-3 text-[11px] text-[#3FE397]">
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/><path d="m9 12 2 2 4-4"/></svg>
              <span>
                {tickets.length} tickets verified: {allWonLots} Won (${formatUsd(allWonUsd)} allocated), $
                {formatUsd(allRefundedUsd)} refunded, {allPending} pending.
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Draw history */}
      <section className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6">
        <div>
          <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">IPO Draw History</h2>
          <p className="text-[11px] leading-[15px] text-on-surface-variant">
            Summary of completed and upcoming allocation draws.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#262626] text-[10px] uppercase tracking-wider text-on-surface-variant">
                <th className="py-3 pr-4 font-medium">IPO Offering</th>
                <th className="px-4 py-3 font-medium">Draw Date</th>
                <th className="px-4 py-3 font-medium">Pool Lots</th>
                <th className="px-4 py-3 font-medium">Winning #</th>
                <th className="px-4 py-3 font-medium">My Result</th>
                <th className="py-3 pl-4 text-right font-medium">Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626]/60 text-[11px]">
              {historyRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-on-surface-variant">
                    No draws yet. Your IPO draw history will appear here.
                  </td>
                </tr>
              ) : (
                historyRows.map((r) => {
                  const list = tickets.filter((t) => t.round_id === r.id);
                  const won = list.filter((t) => t.result === 'WIN').length;
                  const pending = list.filter((t) => t.result === 'PENDING').length;
                  return (
                    <tr key={r.id}>
                      <td className="py-3.5 pr-4 font-medium text-on-surface">
                        {r.token_name} <span className="text-[#F0B90B]">({r.token_symbol})</span>
                      </td>
                      <td className="px-4 py-3.5 text-on-surface-variant font-mono-tabular">{formatShortDate(r.draw_date)}</td>
                      <td className="px-4 py-3.5 text-on-surface font-mono-tabular">{formatUsd(Number(r.total_lots), 0)}</td>
                      <td className="px-4 py-3.5 text-on-surface font-mono-tabular">{r.winning_number || 'TBD'}</td>
                      <td className="px-4 py-3.5 font-medium text-[#F0B90B] font-mono-tabular">
                        {list.length === 0 ? 'Not entered' : pending > 0 ? `${pending} Lots Entered` : `Won ${won} / ${list.length} Lots`}
                      </td>
                      <td className="py-3.5 pl-4 text-right">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                            r.winning_number
                              ? 'bg-[#3FE397]/15 text-[#3FE397]'
                              : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                          }`}
                        >
                          {r.winning_number ? 'Credited + Refunded' : 'Scheduled'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const DesktopPastIpoListings: React.FC<{
  endedRounds: PresaleRound[];
  markets: MarketPair[];
  onTrade: () => void;
}> = ({ endedRounds, markets, onTrade }) => {
  const [filter, setFilter] = useState('all');

  const priceBySymbol = useMemo(() => {
    const map = new Map<string, number>();
    markets.forEach((m) => {
      map.set(m.base_asset, m.current_price);
      map.set(m.symbol, m.current_price);
    });
    return map;
  }, [markets]);

  const metricsOf = (r: PresaleRound) => {
    const perLot = perLotPriceOf(r);
    const shares = lotSizeOf(r);
    const marketPrice = priceBySymbol.get(r.token_symbol) || 0;
    const estPrice =
      marketPrice > 0 ? marketPrice : shares > 0 ? Number(r.projected_win_payout || 0) / shares : 0;
    const issue = Number(r.lot_price || 0);
    const roi = issue > 0 && estPrice > 0 ? ((estPrice - issue) / issue) * 100 : null;
    return { perLot, shares, estPrice, roi, raised: Number(r.total_lots) * perLot };
  };

  const allMetrics = endedRounds.map((r) => ({ r, ...metricsOf(r) }));
  const withRoi = allMetrics.filter((x) => x.roi !== null);
  const avgRoi = withRoi.length ? withRoi.reduce((s, x) => s + Number(x.roi), 0) / withRoi.length : null;
  const top = [...withRoi].sort((a, b) => Number(b.roi) - Number(a.roi)).slice(0, 3);
  const best = top[0] || null;
  const totalRaised = allMetrics.reduce((s, x) => s + x.raised, 0);
  const tickers = Array.from(new Set(endedRounds.map((r) => r.token_symbol)));
  const visible = allMetrics.filter((x) => filter === 'all' || x.r.token_symbol === filter);

  const sparkPoints = (seed: string, up: boolean) => {
    let h = 0;
    for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) % 100000;
    const pts: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      h = (h * 1103515245 + 12345) % 2147483647;
      const noise = ((h % 1000) / 1000 - 0.5) * 9;
      const y = 24 + (up ? -2.6 : 1.6) * i + noise;
      pts.push(`${i * 34},${Math.max(4, Math.min(44, y)).toFixed(1)}`);
    }
    return pts.join(' ');
  };

  return (
    <div className="space-y-5">
      {/* KPI summary */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            icon: 'rocket_launch',
            label: 'Completed IPOs',
            value: String(endedRounds.length),
            hint: 'Launches',
            cls: 'text-on-surface',
          },
          {
            icon: 'trending_up',
            label: 'Avg. ROI',
            value: avgRoi === null ? '—' : `${avgRoi >= 0 ? '+' : ''}${avgRoi.toFixed(1)}%`,
            hint: '',
            cls: avgRoi !== null && avgRoi >= 0 ? 'text-[#3FE397]' : 'text-[#ff6b6b]',
          },
          {
            icon: 'workspace_premium',
            label: 'Top Performer',
            value: best ? `${best.r.token_symbol} (${Number(best.roi) >= 0 ? '+' : ''}${Number(best.roi).toFixed(1)}%)` : '—',
            hint: '',
            cls: 'text-[#F0B90B]',
          },
          {
            icon: 'account_balance',
            label: 'Total Capital Raised',
            value: `$${formatUsd(totalRaised, 0)}`,
            hint: 'USDT',
            cls: 'text-on-surface',
          },
        ].map((k) => (
          <div key={k.label} className="flex items-center gap-3.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
              <Ico name={k.icon} className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <span className="block truncate text-[10px] leading-[13px] text-on-surface-variant">{k.label}</span>
              <div className={`truncate text-[17px] leading-[23px] font-bold font-mono-tabular ${k.cls}`}>
                {k.value}{' '}
                {k.hint && <span className="text-[10px] font-medium text-on-surface-variant">{k.hint}</span>}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* Top performers */}
      {top.length > 0 && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">Top Performing Graduates</h2>
            <span className="text-[11px] text-on-surface-variant">
              ROI measured from IPO issue price to current / projected spot price
            </span>
          </div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {top.map((x, idx) => (
              <div
                key={x.r.id}
                className={`flex flex-col gap-4 rounded-xl border bg-[#0d0d0d] p-5 ${
                  idx === 0 ? 'border-[#F0B90B]/40' : 'border-[#262626]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <CryptoIcon symbol={x.r.token_symbol} size="md" />
                    <div>
                      <h3 className="text-[16px] leading-[21px] font-bold text-on-surface">{x.r.token_name}</h3>
                      <span className="text-[10px] leading-[13px] text-on-surface-variant">
                        {x.r.token_symbol} • Listed {formatShortDate(x.r.listing_date || x.r.draw_date)}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                      Number(x.roi) >= 0 ? 'bg-[#3FE397]/15 text-[#3FE397]' : 'bg-[#ff3b3b]/15 text-[#ff6b6b]'
                    }`}
                  >
                    {Number(x.roi) >= 0 ? '+' : ''}
                    {Number(x.roi).toFixed(1)}%
                  </span>
                </div>

                <svg viewBox="0 0 240 48" className="h-12 w-full" fill="none" aria-hidden="true">
                  <polyline
                    points={sparkPoints(x.r.id, Number(x.roi) >= 0)}
                    stroke={Number(x.roi) >= 0 ? '#3FE397' : '#ff3b3b'}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#262626] bg-[#111111] p-3">
                  <div>
                    <div className="text-[10px] leading-[13px] text-on-surface-variant">IPO Price</div>
                    <div className="text-[13px] font-semibold text-on-surface font-mono-tabular">
                      ${formatUsd(x.r.lot_price)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] leading-[13px] text-on-surface-variant">
                      {priceBySymbol.get(x.r.token_symbol) ? 'Current Spot' : 'Est. Price'}
                    </div>
                    <div className="text-[13px] font-semibold text-[#F0B90B] font-mono-tabular">
                      ${formatUsd(x.estPrice)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* All past listings table */}
      <section className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">All Past IPO Listings</h2>
            <p className="text-[11px] leading-[15px] text-on-surface-variant">
              Compare historical returns across completed offerings.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {['all', ...tickers].map((tk) => (
              <button
                key={tk}
                type="button"
                onClick={() => setFilter(tk)}
                className={`rounded-full px-3 py-1 text-[10px] font-semibold transition-colors ${
                  filter === tk
                    ? 'bg-[#F0B90B] text-[#1a1200]'
                    : 'border border-[#262626] bg-[#171717] text-on-surface-variant hover:text-[#F0B90B]'
                }`}
              >
                {tk === 'all' ? 'All' : tk}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#262626] text-[10px] uppercase tracking-wider text-on-surface-variant">
                <th className="py-3 pr-4 font-medium">Company</th>
                <th className="px-4 py-3 font-medium">Listed Date</th>
                <th className="px-4 py-3 font-medium">IPO Price</th>
                <th className="px-4 py-3 font-medium">Est. Price</th>
                <th className="px-4 py-3 font-medium">Est. ROI</th>
                <th className="px-4 py-3 font-medium">Total Raised</th>
                <th className="py-3 pl-4 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626]/60 text-[11px]">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-on-surface-variant">
                    No completed IPO listings yet.
                  </td>
                </tr>
              ) : (
                visible.map((x) => (
                  <tr key={x.r.id}>
                    <td className="py-3.5 pr-4 font-medium text-on-surface">
                      {x.r.token_name} <span className="text-[#F0B90B]">({x.r.token_symbol})</span>
                    </td>
                    <td className="px-4 py-3.5 text-on-surface-variant font-mono-tabular">
                      {formatShortDate(x.r.listing_date || x.r.draw_date)}
                    </td>
                    <td className="px-4 py-3.5 text-on-surface font-mono-tabular">${formatUsd(x.r.lot_price)}</td>
                    <td className="px-4 py-3.5 font-medium text-[#F0B90B] font-mono-tabular">
                      {x.estPrice > 0 ? `$${formatUsd(x.estPrice)}` : '—'}
                    </td>
                    <td
                      className={`px-4 py-3.5 font-semibold font-mono-tabular ${
                        x.roi === null ? 'text-on-surface-variant' : Number(x.roi) >= 0 ? 'text-[#3FE397]' : 'text-[#ff6b6b]'
                      }`}
                    >
                      {x.roi === null ? '—' : `${Number(x.roi) >= 0 ? '+' : ''}${Number(x.roi).toFixed(1)}%`}
                    </td>
                    <td className="px-4 py-3.5 text-on-surface font-mono-tabular">${formatUsd(x.raised, 0)}</td>
                    <td className="py-3.5 pl-4 text-right">
                      <button
                        type="button"
                        onClick={onTrade}
                        className="rounded-lg border border-[#262626] bg-[#171717] px-3 py-1 text-[10px] font-semibold text-[#F0B90B] transition-colors hover:border-[#F0B90B]"
                      >
                        Trade Spot
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

const IpoSharesBoard: React.FC<{
  rounds: PresaleRound[];
  tickets: PresaleTicket[];
  balance: number;
  onApply: (r: PresaleRound, lots?: number) => void;
  onSelectRound: (r: PresaleRound) => void;
  onViewBids: () => void;
}> = ({ rounds, tickets, balance, onApply, onSelectRound, onViewBids }) => {
  const openRounds = rounds.filter((r) => r.status.toUpperCase() === 'OPEN');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lots, setLots] = useState(1);
  const [subFilter, setSubFilter] = useState('all');

  const selected = openRounds.find((r) => r.id === selectedId) || openRounds[0] || null;

  useEffect(() => {
    setLots(1);
  }, [selected?.id]);

  const roundsById = useMemo(() => new Map(rounds.map((r) => [r.id, r])), [rounds]);

  if (!selected) {
    return (
      <EmptyCard text="No live IPO offerings right now. Check the Upcoming tab for the next subscription window." />
    );
  }

  const sharesPerLot = lotSizeOf(selected);
  const perLot = perLotPriceOf(selected);
  const feePerLot = Number(selected.network_fee || 0);
  const minLots = Math.max(1, Math.floor(Number(selected.min_lots || 1)) || 1);
  const maxLots = Math.max(minLots, maxLotsFor(selected) || minLots);
  const safeLots = Math.max(minLots, Math.min(maxLots, lots));
  const totalShares = safeLots * sharesPerLot;
  const lotValue = safeLots * perLot;
  const feeTotal = safeLots * feePerLot;
  const totalPayable = lotValue + feeTotal;
  const insufficient = totalPayable > balance;
  const soldPct =
    Number(selected.total_lots) > 0
      ? Math.min(100, (Number(selected.sold_lots) / Number(selected.total_lots)) * 100)
      : 0;

  const tickers = Array.from(new Set(tickets.map((t) => t.token_symbol).filter(Boolean)));
  const visibleTickets = tickets.filter((t) => subFilter === 'all' || t.token_symbol === subFilter);
  const totalCommitted = tickets.reduce(
    (s, t) => s + Number(t.principal_paid || 0) + Number(t.fee_paid || 0),
    0
  );

  const applyLots = (n: number) => setLots(Math.max(minLots, Math.min(maxLots, Math.floor(n) || minLots)));

  const ticketStatus = (t: PresaleTicket) =>
    t.result === 'WIN'
      ? { label: 'Allotted', cls: 'bg-[#3FE397]/15 text-[#3FE397]' }
      : t.result === 'LOSS'
        ? { label: 'Refunded', cls: 'bg-[#262626] text-on-surface-variant' }
        : { label: 'Pending', cls: 'bg-[#F0B90B]/15 text-[#F0B90B]' };

  const kpis = [
    { icon: 'sell', label: 'Share Price', value: `$${formatUsd(selected.lot_price)}`, unit: 'USDT' },
    { icon: 'layers', label: '1 Lot =', value: formatUsd(sharesPerLot, 0), unit: 'Shares' },
    { icon: 'calculate', label: 'Price per Lot', value: `$${formatUsd(perLot)}`, unit: 'USDT' },
    {
      icon: 'calendar_month',
      label: 'Subscription Period',
      value: `${formatShortDate(selected.start_at || selected.created_at)} – ${formatShortDate(selected.end_at || selected.draw_date)}`,
      unit: '',
    },
  ];

  const timeline = [
    { label: 'Subscription Open', date: selected.start_at || selected.created_at, tone: 'text-[#3FE397]', dot: 'bg-[#3FE397]' },
    { label: 'Subscription Close', date: selected.end_at || selected.draw_date, tone: 'text-[#F0B90B]', dot: 'bg-[#F0B90B]' },
    { label: 'Share Allocation', date: selected.draw_date, tone: 'text-on-surface-variant', dot: 'bg-[#4A4D55]' },
    { label: 'Public Trading', date: selected.listing_date || selected.draw_date, tone: 'text-on-surface-variant', dot: 'bg-[#4A4D55]' },
  ];

  return (
    <div className="space-y-5">
      {/* Offering KPI strip */}
      <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="flex items-center gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-3"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
              <Ico name={k.icon} className="h-[18px] w-[18px]" />
            </span>
            <div className="min-w-0">
              <span className="block truncate text-[10px] leading-[13px] text-on-surface-variant">{k.label}</span>
              <div className="truncate text-[15px] leading-[20px] font-bold text-on-surface font-mono-tabular">
                {k.value}{' '}
                {k.unit && <span className="text-[10px] font-medium text-on-surface-variant">{k.unit}</span>}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* Overview + Subscribe */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-[4fr_4fr_3fr]">
      {/* Left column: live offerings list */}
      <section aria-label="Select an IPO offering" className="flex flex-col gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 lg:min-h-0 lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2 pb-1">
          <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">Live Offerings</h2>
          <span className="rounded-full bg-[#F0B90B]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#F0B90B] font-mono-tabular">
            {openRounds.length}
          </span>
        </div>
        {openRounds.map((r) => {
          const isSel = r.id === selected.id;
          const rPerLot = perLotPriceOf(r);
          const rPct =
            Number(r.total_lots) > 0 ? Math.min(100, (Number(r.sold_lots) / Number(r.total_lots)) * 100) : 0;
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedId(r.id)}
              className={`relative flex items-start gap-2.5 rounded-xl p-2.5 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0B90B] ${
                isSel
                  ? 'border-2 border-[#F0B90B] bg-[#171717]'
                  : 'border border-[#262626] bg-[#0d0d0d] hover:border-[#4A4D55]'
              }`}
            >
              {isSel && (
                <span
                  aria-label="Selected"
                  className="absolute right-2 top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-[#F0B90B] text-[#1a1200]"
                >
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m5 12 5 5L20 7" />
                  </svg>
                </span>
              )}

              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#111111]">
                <CryptoIcon symbol={r.token_symbol} size="md" />
              </span>

              <div className="min-w-0 flex-1 pr-5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[12px] leading-[16px] font-bold text-on-surface">{r.token_name}</span>
                  <span className={`shrink-0 text-[9px] font-semibold font-mono-tabular ${rPct >= 80 ? 'text-[#F0B90B]' : 'text-[#3FE397]'}`}>
                    {rPct.toFixed(0)}% Filled
                  </span>
                </div>

                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] leading-[12px] font-mono-tabular">
                  <span className="text-on-surface-variant">Share <b className="font-semibold text-on-surface">${formatUsd(r.lot_price)}</b></span>
                  <span className="text-on-surface-variant">Lot <b className="font-semibold text-[#F0B90B]">${formatUsd(rPerLot)}</b></span>
                  <span className="text-on-surface-variant">Payout <b className="font-semibold text-[#3FE397]">${formatUsd(Number(r.projected_win_payout || 0))}</b></span>
                  <span className="text-on-surface-variant">Fee <b className="font-semibold text-on-surface">${formatUsd(Number(r.network_fee || 0))}</b></span>
                  <span className="text-on-surface-variant">Limit <b className="font-semibold text-on-surface">{Math.max(1, Math.floor(Number(r.min_lots || 1)))}–{maxLotsFor(r)}</b></span>
                  <span className="text-on-surface-variant">Total <b className="font-semibold text-on-surface">{formatUsd(Number(r.total_lots) * lotSizeOf(r), 0)}</b></span>
                </div>

                <div className="mt-1 flex items-center justify-between text-[9px] leading-[12px]">
                  <span className="text-on-surface-variant">Ends {formatShortDate(r.end_at || r.draw_date)}</span>
                  <span className="text-on-surface-variant font-mono-tabular">
                    {formatUsd(Number(r.sold_lots), 0)}/{formatUsd(Number(r.total_lots), 0)}
                  </span>
                </div>

                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#262626]">
                  <div className="h-full rounded-full bg-[#F0B90B]" style={{ width: `${Math.max(2, rPct)}%` }} />
                </div>
              </div>
            </button>
          );
        })}
      </section>
        {/* Middle column: offering overview */}
        <div className="flex flex-col gap-5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 lg:col-span-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <CryptoIcon symbol={selected.token_symbol} size="md" />
              <div>
                <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">
                  {selected.token_name} ({selected.token_symbol}) — Overview
                </h2>
                <p className="text-[11px] leading-[15px] text-on-surface-variant">
                  {selected.token_symbol} • Token Launch • {selected.status}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onSelectRound(selected)}
              className="rounded-full border border-[#3FE397]/30 bg-[#3FE397]/15 px-3 py-1 text-[10px] font-semibold text-[#3FE397] hover:bg-[#3FE397]/25"
            >
              Subscription Active · Details
            </button>
          </div>

          <p className="text-[12px] leading-[18px] text-on-surface-variant">
            Subscribe to {selected.token_name} shares at ${formatUsd(selected.lot_price)} per share.{' '}
            {formatUsd(sharesPerLot, 0)} shares per lot, {minLots}–{maxLots} lots per application. Winning lots are
            credited after the draw; non-winning principal is refunded.
          </p>

          <div className="space-y-2.5 rounded-xl border border-[#262626] bg-[#111111] p-4">
            <div className="flex items-center justify-between">
              <span className="text-[12px] text-on-surface-variant">Subscription Progress</span>
              <span className="text-[13px] font-bold text-[#F0B90B] font-mono-tabular">
                {soldPct.toFixed(0)}% Subscribed
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#262626]">
              <div className="h-full rounded-full bg-[#F0B90B] transition-all duration-300" style={{ width: `${Math.max(2, soldPct)}%` }} />
            </div>
            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <div className="text-[10px] leading-[13px] text-on-surface-variant">Total Offering</div>
                <div className="text-[12px] font-semibold text-on-surface font-mono-tabular">
                  {formatUsd(Number(selected.total_lots) * sharesPerLot, 0)} {selected.token_symbol}
                </div>
              </div>
              <div>
                <div className="text-[10px] leading-[13px] text-on-surface-variant">Min. Allocation</div>
                <div className="text-[12px] font-semibold text-on-surface font-mono-tabular">
                  {minLots} Lot{minLots === 1 ? '' : 's'} (${formatUsd(minLots * perLot, 0)})
                </div>
              </div>
              <div>
                <div className="text-[10px] leading-[13px] text-on-surface-variant">Max. Allocation</div>
                <div className="text-[12px] font-semibold text-on-surface font-mono-tabular">
                  {maxLots} Lots (${formatUsd(maxLots * perLot, 0)})
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            <div className="space-y-2.5 rounded-xl border border-[#262626] bg-[#111111] p-4">
              <div className="text-[12px] font-bold text-on-surface">Key Offering Terms</div>
              <div className="space-y-2 text-[11px]">
                {[
                  { label: 'Settlement Currency', value: 'USDT', accent: false },
                  { label: 'Shares per Lot', value: `${formatUsd(sharesPerLot, 0)} ${selected.token_symbol}`, accent: false },
                  { label: 'Lock-up Period', value: 'None (Trade at Listing)', accent: false },
                  { label: 'Allocation Method', value: 'Guaranteed + Pro-Rata', accent: true },
                ].map((row) => (
                  <div key={row.label} className="flex justify-between gap-2">
                    <span className="shrink-0 text-on-surface-variant">{row.label}</span>
                    <span className={`whitespace-nowrap text-right font-medium ${row.accent ? 'text-[#3FE397]' : 'text-on-surface'}`}>{row.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[#262626] bg-[#111111] p-4">
              <div className="text-[12px] font-bold text-on-surface">Launch Timeline</div>
              <div className="space-y-2 text-[11px]">
                {timeline.map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2">
                    <span className={`flex items-center gap-2 whitespace-nowrap ${row.tone}`}>
                      <span className={`h-2 w-2 rounded-full ${row.dot}`} />
                      {row.label}
                    </span>
                    <span className="whitespace-nowrap text-on-surface-variant font-mono-tabular">{formatShortDate(row.date)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: subscribe form */}
        <div className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 lg:col-span-1">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">Subscribe to IPO</h2>
              <p className="text-[11px] leading-[15px] text-on-surface-variant">
                Applying for <span className="font-semibold text-[#F0B90B]">{selected.token_name} ({selected.token_symbol})</span>
              </p>
            </div>
            <span className="rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/15 px-3 py-1 text-[12px] font-semibold text-[#F0B90B]">
              {selected.token_symbol}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-[#262626] bg-[#111111] px-3.5 py-3">
            <span className="text-[11px] text-on-surface-variant">Available Balance</span>
            <span className="text-[13px] font-semibold text-[#F0B90B] font-mono-tabular">${formatUsd(balance)} USDT</span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="desk-lot-input" className="text-[12px] font-medium text-on-surface">
                Number of Lots
              </label>
              <span className="text-[10px] text-on-surface-variant">
                1 Lot = {formatUsd(sharesPerLot, 0)} Shares (${formatUsd(perLot)})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease lots"
                onClick={() => applyLots(safeLots - 1)}
                disabled={safeLots <= minLots}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-on-surface transition-colors hover:border-[#F0B90B] disabled:opacity-30"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="5" x2="19" y1="12" y2="12"/></svg>
              </button>
              <input
                id="desk-lot-input"
                type="number"
                min={minLots}
                max={maxLots}
                value={safeLots}
                onChange={(e) => applyLots(Number(e.target.value))}
                className="h-11 min-w-0 flex-1 rounded-lg border border-[#262626] bg-[#111111] text-center text-[16px] font-bold text-on-surface font-mono-tabular focus:border-[#F0B90B] focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
              <button
                type="button"
                aria-label="Increase lots"
                onClick={() => applyLots(safeLots + 1)}
                disabled={safeLots >= maxLots}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-on-surface transition-colors hover:border-[#F0B90B] disabled:opacity-30"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" x2="12" y1="5" y2="19"/><line x1="5" x2="19" y1="12" y2="12"/></svg>
              </button>
            </div>
            <div className="grid grid-cols-4 gap-2 pt-1">
              {[1, 2, 5, 10]
                .filter((n) => n >= minLots && n <= maxLots)
                .map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => applyLots(n)}
                    className={`rounded-lg py-1.5 text-[10px] font-semibold transition-colors ${
                      safeLots === n
                        ? 'border border-[#F0B90B]/50 bg-[#262626] text-[#F0B90B]'
                        : 'border border-[#262626] bg-[#171717] text-on-surface-variant hover:border-[#F0B90B] hover:text-[#F0B90B]'
                    }`}
                  >
                    {n} Lot{n === 1 ? '' : 's'}
                  </button>
                ))}
            </div>
          </div>

          <div className="space-y-2.5 rounded-xl border border-[#262626] bg-[#111111] p-4">
            <div className="flex justify-between text-[11px]">
              <span className="text-on-surface-variant">Total Shares</span>
              <span className="font-semibold text-on-surface font-mono-tabular">
                {formatUsd(totalShares, 0)} {selected.token_symbol}
              </span>
            </div>
            <div className="flex justify-between text-[11px]">
              <span className="text-on-surface-variant">Lot Value ({safeLots} × ${formatUsd(perLot)})</span>
              <span className="text-on-surface font-mono-tabular">${formatUsd(lotValue)}</span>
            </div>
            <div className="flex justify-between text-[11px]">
              <span className="text-on-surface-variant">Subscription Fee</span>
              <span className="font-medium text-[#3FE397] font-mono-tabular">
                {feeTotal > 0 ? `$${formatUsd(feeTotal)}` : '$0.00 (Free)'}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-white/[0.06] pt-2">
              <span className="text-[13px] font-semibold text-on-surface">Total Payable</span>
              <span className="text-[18px] leading-[24px] font-bold text-[#F0B90B] font-mono-tabular">
                ${formatUsd(totalPayable)} USDT
              </span>
            </div>
          </div>

          {insufficient && (
            <div className="flex items-start gap-1.5 rounded-lg border border-[#ff3b3b]/40 bg-[#ff3b3b]/10 px-2.5 py-2 text-[11px] leading-4 text-[#ff6b6b]">
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>
              <span>
                Insufficient Main Balance. You need ${formatUsd(Math.max(0, totalPayable - balance))} more USDT.
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={insufficient}
            onClick={() => onApply(selected, safeLots)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F0B90B] px-5 py-3.5 text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F] disabled:pointer-events-none disabled:opacity-40"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            Subscribe to {selected.token_name}
          </button>
        </div>
      </section>

      {/* My IPO subscriptions */}
      <section className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-[18px] leading-[24px] font-bold text-on-surface">My IPO Subscriptions</h2>
            <p className="text-[11px] leading-[15px] text-on-surface-variant">
              Track your applications across all active IPO launches in one place.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {['all', ...tickers].map((tk) => (
              <button
                key={tk}
                type="button"
                onClick={() => setSubFilter(tk)}
                className={`rounded-full px-3 py-1 text-[10px] font-semibold transition-colors ${
                  subFilter === tk
                    ? 'bg-[#F0B90B] text-[#1a1200]'
                    : 'border border-[#262626] bg-[#171717] text-on-surface-variant hover:text-[#F0B90B]'
                }`}
              >
                {tk === 'all' ? 'All' : tk}
              </button>
            ))}
            <span className="rounded-full border border-[#262626] bg-[#171717] px-3 py-1 text-[10px] text-on-surface-variant">
              Total: <strong className="text-[#F0B90B] font-mono-tabular">${formatUsd(totalCommitted)}</strong>
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#262626] text-[10px] uppercase tracking-wider text-on-surface-variant">
                <th className="py-3 pr-4 font-medium">Order ID</th>
                <th className="px-4 py-3 font-medium">IPO Offering</th>
                <th className="px-4 py-3 font-medium">Lots</th>
                <th className="px-4 py-3 font-medium">Shares</th>
                <th className="px-4 py-3 font-medium">Amount (USDT)</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="py-3 pl-4 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626]/60 text-[11px]">
              {visibleTickets.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[11px] text-on-surface-variant">
                    No IPO subscriptions yet. Subscribe above to see your applications here.
                  </td>
                </tr>
              ) : (
                visibleTickets.slice(0, 12).map((t) => {
                  const r = roundsById.get(t.round_id);
                  const st = ticketStatus(t);
                  const shares = Number(t.lots_count || 0) * Number(t.tokens_per_lot || 0);
                  const amount = Number(t.principal_paid || 0) + Number(t.fee_paid || 0);
                  return (
                    <tr key={t.id}>
                      <td className="py-3.5 pr-4 font-medium text-on-surface font-mono-tabular">
                        #{t.id.replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase()}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-[#F0B90B]" />
                          <span className="font-medium text-on-surface">{r?.token_name || t.token_name || t.token_symbol}</span>
                          <span className="rounded bg-[#262626] px-1.5 py-0.5 text-[9px] text-on-surface-variant">
                            {t.token_symbol}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-on-surface">
                        {t.lots_count} Lot{Number(t.lots_count) === 1 ? '' : 's'}
                      </td>
                      <td className="px-4 py-3.5 text-on-surface font-mono-tabular">
                        {formatUsd(shares, 0)} {t.token_symbol}
                      </td>
                      <td className="px-4 py-3.5 font-medium text-[#F0B90B] font-mono-tabular">${formatUsd(amount)}</td>
                      <td className="px-4 py-3.5 text-on-surface-variant font-mono-tabular">
                        {formatShortDate(t.created_at)}
                      </td>
                      <td className="py-3.5 pl-4 text-right">
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${st.cls}`}>{st.label}</span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <button
          type="button"
          onClick={onViewBids}
          className="self-end text-[11px] font-semibold text-[#F0B90B] hover:underline"
        >
          View all bids →
        </button>
      </section>
    </div>
  );
};

const MobileIpoList: React.FC<{
  rounds: PresaleRound[];
  initialFilter?: 'all' | 'open' | 'upcoming' | 'listed';
  onApply: (r: PresaleRound) => void;
}> = ({ rounds, initialFilter = 'all', onApply }) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'upcoming' | 'listed'>(initialFilter);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifiedIds, setNotifiedIds] = useState<string[]>([]);

  const kindOf = (r: PresaleRound): 'open' | 'upcoming' | 'listed' =>
    isEndedStatus(r.status) ? 'listed' : r.status.toUpperCase() === 'UPCOMING' ? 'upcoming' : 'open';

  const matches = (r: PresaleRound) => {
    const q = query.trim().toLowerCase();
    return !q || `${r.token_name} ${r.token_symbol}`.toLowerCase().includes(q);
  };
  const estGainOf = (r: PresaleRound) => {
    const perLot = perLotPriceOf(r);
    const payout = Number(r.projected_win_payout || 0);
    const gain = payout - perLot;
    const pct = perLot > 0 ? (gain / perLot) * 100 : 0;
    return { gain, pct, ok: payout > 0, positive: gain >= 0 };
  };
  const signedUsd = (v: number) => `${v >= 0 ? '+' : '-'}$${formatUsd(Math.abs(v))}`;
  const signedPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
  const byStage = (kind: 'open' | 'upcoming' | 'listed') =>
    rounds.filter((r) => kindOf(r) === kind).filter(matches);

  const openRounds = byStage('open');
  const upcomingRounds = byStage('upcoming');
  const listedRounds = byStage('listed');

  const show = (kind: 'open' | 'upcoming' | 'listed') => filter === 'all' || filter === kind;
  const visibleTotal = rounds.filter(matches).filter((r) => filter === 'all' || kindOf(r) === filter).length;

  const featured = [...openRounds].sort((a, b) => Date.parse(a.draw_date) - Date.parse(b.draw_date))[0] || null;
  const featuredCloseMs = featured ? Date.parse(featured.draw_date) - Date.now() : 0;
  const featuredClosesToday = featuredCloseMs > 0 && featuredCloseMs < 86400000;
  const featuredGain = featured ? estGainOf(featured) : null;

  const avgDemand = openRounds.length
    ? openRounds.reduce((s, r) => {
        const total = Math.max(0, Number(r.total_lots || 0));
        return s + (total > 0 ? Number(r.sold_lots || 0) / total : 0);
      }, 0) / openRounds.length
    : 0;
  const closingToday = rounds.filter((r) => {
    if (kindOf(r) !== 'open') return false;
    const ms = Date.parse(r.draw_date) - Date.now();
    return Number.isFinite(ms) && ms > 0 && ms < 86400000;
  });
  const newToday = rounds.filter((r) => formatShortDate(r.created_at) === formatShortDate(new Date().toISOString())).length;

  const chips: { key: 'all' | 'open' | 'upcoming' | 'listed'; label: string }[] = [
    { key: 'all', label: `All (${rounds.filter(matches).length})` },
    { key: 'open', label: `Open (${openRounds.length})` },
    { key: 'upcoming', label: `Upcoming (${upcomingRounds.length})` },
    { key: 'listed', label: `Listed (${listedRounds.length})` },
  ];

  const toggleNotify = (id: string) =>
    setNotifiedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const statusChip = (r: PresaleRound) => {
    const kind = kindOf(r);
    if (kind === 'listed') {
      return <span className="rounded-full bg-[#262626] px-2 py-0.5 text-[10px] font-bold uppercase text-on-surface-variant">Listed</span>;
    }
    if (kind === 'upcoming') {
      return <span className="rounded-full bg-[#F0B90B]/15 px-2 py-0.5 text-[10px] font-bold uppercase text-[#F0B90B]">Upcoming</span>;
    }
    const ms = Date.parse(r.draw_date) - Date.now();
    const closing = Number.isFinite(ms) && ms > 0 && ms < 86400000;
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
          closing ? 'bg-[#F0B90B]/15 text-[#F0B90B]' : 'bg-[#3FE397]/15 text-[#3FE397]'
        }`}
      >
        {!closing && <span className="h-1.5 w-1.5 rounded-full bg-[#3FE397] animate-pulse" />}
        {closing ? 'Closing' : 'Live'}
      </span>
    );
  };

  const demandOf = (r: PresaleRound) => {
    const total = Math.max(0, Number(r.total_lots || 0));
    return total > 0 ? Number(r.sold_lots || 0) / total : 0;
  };
  const minLotUsd = (r: PresaleRound) => (Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1)) * perLotPriceOf(r);
  const poolOf = (r: PresaleRound) => Math.max(0, Number(r.total_lots || 0)) * perLotPriceOf(r);
  const searching = query.trim().length > 0;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#F0B90B] text-[#1a1200]">
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5v4"/><rect width="4" height="6" x="7" y="9" rx="1"/><path d="M9 15v2"/><path d="M17 3v2"/><rect width="4" height="8" x="15" y="5" rx="1"/><path d="M17 13v3"/></svg>
          </span>
          <h1 className="truncate text-[18px] leading-[24px] font-bold text-on-surface">IPO Overview</h1>
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#3FE397]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#3FE397]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#3FE397]" />
            LIVE
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            aria-label="Search IPOs"
            aria-expanded={searchOpen}
            onClick={() => setSearchOpen((v) => !v)}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#262626] bg-[#0d0d0d] text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
          </button>
          <button
            type="button"
            aria-label="IPO alerts"
            className="relative flex h-8 w-8 items-center justify-center rounded-md border border-[#262626] bg-[#0d0d0d] text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
            <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#ff3b3b]" />
          </button>
        </div>
      </div>

      {/* Market pulse */}
      <section aria-label="IPO market pulse" className="grid grid-cols-3 gap-2">
        <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Open Issues</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[16px] leading-[21px] font-bold text-on-surface font-mono-tabular">{openRounds.length}</span>
            <span className="truncate text-[10px] font-medium text-[#3FE397]">+{newToday} new</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Avg. Subscribed</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[16px] leading-[21px] font-bold text-[#3FE397] font-mono-tabular">{avgDemand.toFixed(1)}x</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Closing Today</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[16px] leading-[21px] font-bold text-[#ff3b3b] font-mono-tabular">{closingToday.length}</span>
            <span className="truncate text-[10px] text-on-surface-variant">
              {closingToday[0]
                ? new Date(closingToday[0].draw_date).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
                : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* Search */}
      {searchOpen && (
        <div className="relative flex items-center">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by company or ticker..."
            aria-label="Search IPOs"
            autoFocus
            className="h-10 w-full rounded-lg border border-[#262626] bg-[#0d0d0d] pl-10 pr-10 text-[12px] text-on-surface placeholder:text-on-surface-variant focus:border-[#F0B90B] focus:outline-none"
          />
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              setSearchOpen(false);
            }}
            className="absolute right-2 flex h-6 w-6 items-center justify-center rounded text-on-surface-variant hover:text-on-surface"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
          </button>
        </div>
      )}

      {/* Stage pills */}
      <div className="flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="IPO stage filter">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={filter === c.key}
            onClick={() => setFilter(c.key)}
            className={`h-8 shrink-0 rounded-full px-3.5 text-[11px] font-semibold transition-colors ${
              filter === c.key
                ? 'bg-[#F0B90B] text-[#1a1200]'
                : 'border border-[#262626] bg-[#0d0d0d] text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {visibleTotal === 0 && searching && (
        <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-6 text-center text-[12px] text-on-surface-variant">
          No IPOs match your search.
        </div>
      )}

      {/* Featured closing today */}
      {show('open') && featured && (
        <section aria-label="Featured IPO" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">
              {featuredClosesToday ? 'Featured Closing Today' : 'Featured IPO'}
            </h2>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-on-surface-variant">
              {featuredClosesToday ? 'High Demand' : 'Soonest Close'}
            </span>
          </div>

          <article className="space-y-3 rounded-xl border border-[#F0B90B]/40 bg-gradient-to-b from-[#171307] to-[#0d0d0d] p-4">
            <header className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-3">
                <CryptoIcon symbol={featured.token_symbol} size="md" />
                <div className="min-w-0">
                  <h3 className="truncate text-[14px] leading-[19px] font-bold text-on-surface">{featured.token_name}</h3>
                  <p className="truncate text-[11px] leading-[15px] text-on-surface-variant">
                    {featured.token_symbol} · Token Launch
                  </p>
                </div>
              </div>
              {featuredClosesToday ? (
                <span className="inline-flex shrink-0 items-center rounded bg-[#ff3b3b]/15 px-2 py-0.5 text-[10px] font-bold text-[#ff6b6b]">
                  CLOSES {new Date(featured.draw_date).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}
                </span>
              ) : (
                statusChip(featured)
              )}
            </header>

            <div className="grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2.5 font-mono-tabular">
              <div className="min-w-0">
                <p className="text-[10px] leading-[13px] text-on-surface-variant">Price</p>
                <p className="truncate text-[12px] font-semibold text-on-surface">${formatUsd(featured.lot_price)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] leading-[13px] text-on-surface-variant">Est. GMP</p>
                <p className={`truncate text-[12px] font-semibold ${featuredGain && featuredGain.ok ? (featuredGain.positive ? 'text-[#3FE397]' : 'text-[#ff6b6b]') : 'text-on-surface'}`}>
                  {featuredGain && featuredGain.ok
                    ? `${signedUsd(featuredGain.gain)} (${featuredGain.pct.toFixed(0)}%)`
                    : 'Pending'}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-[10px] leading-[13px] text-on-surface-variant">Lot Size</p>
                <p className="truncate text-[12px] font-semibold text-on-surface">
                  {formatUsd(lotSizeOf(featured), 0)} {featured.token_symbol}
                </p>
              </div>
            </div>

            <div className="space-y-1.5 rounded-lg bg-black/30 p-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-on-surface-variant">Total Subscription</span>
                <span className="font-mono-tabular font-semibold text-[#F0B90B]">
                  {demandOf(featured).toFixed(2)}x Subscribed
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/60">
                <div
                  className="h-full rounded-full bg-[#3FE397]"
                  style={{ width: `${Math.max(2, Math.min(100, demandOf(featured) * 100))}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5 pt-1 font-mono-tabular">
                {[
                  { label: 'Sold', value: formatUsd(Number(featured.sold_lots || 0), 0) },
                  { label: 'Remaining', value: formatUsd(Math.max(0, Number(featured.total_lots || 0) - Number(featured.sold_lots || 0)), 0) },
                  { label: 'Pool', value: formatUsd(Number(featured.total_lots || 0), 0) },
                ].map((s) => (
                  <div key={s.label} className="rounded border border-[#262626] bg-[#111111] px-2 py-1">
                    <span className="block text-[9px] leading-[12px] text-on-surface-variant">{s.label}</span>
                    <span className="block truncate text-[11px] leading-[14px] font-semibold text-on-surface">{s.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <footer className="flex items-end justify-between gap-2">
              <div>
                <span className="text-[10px] leading-[13px] text-on-surface-variant">Min. Investment</span>
                <div className="font-mono-tabular text-[12px] font-semibold text-on-surface">
                  ${formatUsd(minLotUsd(featured))} ({Math.max(1, Math.floor(Number(featured.min_lots || 1))) } Lot)
                </div>
              </div>
              <button
                type="button"
                onClick={() => onApply(featured)}
                className="h-8 shrink-0 rounded-md bg-[#F0B90B] px-4 text-[11px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
              >
                Apply Now
              </button>
            </footer>
          </article>
        </section>
      )}

      {show('open') && openRounds.length === 0 && !searching && (
        <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-5 text-center text-[12px] text-on-surface-variant">
          No open IPOs right now. New offerings appear here when bidding opens.
        </div>
      )}

      {/* Open for bidding */}
      {show('open') && openRounds.filter((r) => r.id !== featured?.id).length > 0 && (
        <section aria-label="Open for bidding" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Open for Bidding</h2>
            <span className="text-[10px] text-on-surface-variant">
              {openRounds.filter((r) => r.id !== featured?.id).length} More Active
            </span>
          </div>
          <div className="space-y-2.5">
            {openRounds
              .filter((r) => r.id !== featured?.id)
              .map((r) => (
                <article key={r.id} className="space-y-2.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5">
                  <header className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">{r.token_name}</h3>
                      <p className="truncate text-[10px] leading-[14px] text-on-surface-variant">
                        Token Launch · Closes {formatShortDate(r.draw_date)}
                      </p>
                    </div>
                    <span className={`shrink-0 font-mono-tabular text-[10px] font-semibold ${estGainOf(r).ok && !estGainOf(r).positive ? 'text-[#ff6b6b]' : 'text-[#3FE397]'}`}>
                      {estGainOf(r).ok
                        ? `${signedUsd(estGainOf(r).gain)} GMP`
                        : `${demandOf(r).toFixed(2)}x Subscribed`}
                    </span>
                  </header>
                  <div className="grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2 font-mono-tabular">
                    <div className="min-w-0">
                      <p className="text-[10px] leading-[13px] text-on-surface-variant">Price</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">${formatUsd(r.lot_price)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] leading-[13px] text-on-surface-variant">Lot Size</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">
                        {formatUsd(lotSizeOf(r), 0)} {r.token_symbol}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] leading-[13px] text-on-surface-variant">Subscribed</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">{demandOf(r).toFixed(2)}x</p>
                    </div>
                  </div>
                  <footer className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-on-surface-variant font-mono-tabular">
                      Min ${formatUsd(minLotUsd(r))}
                    </span>
                    <button
                      type="button"
                      onClick={() => onApply(r)}
                      className="h-7 shrink-0 rounded-md bg-[#F0B90B] px-3.5 text-[10px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
                    >
                      Apply Now
                    </button>
                  </footer>
                </article>
              ))}
          </div>
        </section>
      )}

      {/* Upcoming pipeline */}
      {show('upcoming') && (upcomingRounds.length > 0 || !searching) && (
        <section aria-label="Upcoming pipeline" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Upcoming Pipeline</h2>
            <span className="text-[10px] text-on-surface-variant">Next 14 Days</span>
          </div>
          {upcomingRounds.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-5 text-center text-[12px] text-on-surface-variant">
              No upcoming IPOs. New tranches will be announced here.
            </div>
          ) : (
          <div className="flex items-stretch gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {upcomingRounds.map((r) => {
              const notified = notifiedIds.includes(r.id);
              return (
                <article
                  key={r.id}
                  className="flex w-56 shrink-0 flex-col justify-between gap-2.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="rounded bg-[#171717] px-1.5 py-0.5 text-[10px] font-semibold text-on-surface-variant">
                        {formatShortDate(r.draw_date)}
                      </span>
                      <span className={`font-mono-tabular text-[10px] font-semibold ${estGainOf(r).ok && !estGainOf(r).positive ? 'text-[#ff6b6b]' : 'text-[#3FE397]'}`}>
                        {estGainOf(r).ok ? `${signedPct(estGainOf(r).pct)} GMP` : `Lot $${formatUsd(perLotPriceOf(r), 0)}`}
                      </span>
                    </div>
                    <h3 className="truncate text-[13px] leading-[17px] font-bold text-on-surface">{r.token_name}</h3>
                    <p className="truncate font-mono-tabular text-[10px] text-on-surface-variant">
                      ${formatUsd(r.lot_price)} USDT • ${formatUsd(poolOf(r), 0)} Pool
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleNotify(r.id)}
                    className={`inline-flex h-7 w-full items-center justify-center gap-1 rounded-md border text-[10px] font-semibold transition-colors ${
                      notified
                        ? 'border-[#3FE397]/40 bg-[#3FE397]/10 text-[#3FE397]'
                        : 'border-[#262626] bg-[#111111] text-[#F0B90B] hover:bg-[#171717]'
                    }`}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
                    {notified ? 'Alert Active' : 'Set Alert'}
                  </button>
                </article>
              );
            })}
          </div>
          )}
        </section>
      )}

      {/* Recently listed */}
      {show('listed') && (listedRounds.length > 0 || !searching) && (
        <section aria-label="Recently listed" className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Recently Listed</h2>
            <span className="text-[10px] text-on-surface-variant">Est. vs Issue</span>
          </div>
          {listedRounds.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-5 text-center text-[12px] text-on-surface-variant">
              No listed IPOs yet. Completed offerings will appear here.
            </div>
          ) : (
          <div className="space-y-2">
            {listedRounds.map((r) => {
              const perLot = perLotPriceOf(r);
              const ratio = perLot > 0 ? ((Number(r.projected_win_payout || 0) - perLot) / perLot) * 100 : 0;
              return (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3"
                >
                  <div className="min-w-0">
                    <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">{r.token_name}</h3>
                    <p className="truncate text-[10px] text-on-surface-variant font-mono-tabular">
                      Listed {formatShortDate(r.draw_date)} • Issue ${formatUsd(r.lot_price)} USDT
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono-tabular">
                    <p className="text-[11px] font-semibold text-on-surface">${formatUsd(r.projected_win_payout)}</p>
                    <p className={`text-[10px] font-semibold ${ratio >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
                      {ratio >= 0 ? '+' : ''}
                      {ratio.toFixed(1)}%
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </section>
      )}
    </div>
  );
};

const shortAppNo = (id: string) => id.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();

const AllocationStatusView: React.FC<{
  tickets: PresaleTicket[];
  rounds: PresaleRound[];
  accountId: string;
  onRefresh: () => Promise<void>;
  onSelectRound: (r: PresaleRound) => void;
  onBrowseActive?: () => void;
}> = ({ tickets, rounds, accountId, onRefresh, onSelectRound, onBrowseActive }) => {
  const [filter, setFilter] = useState<'all' | 'allotted' | 'pending' | 'not-allotted'>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [slip, setSlip] = useState<PresaleTicket | null>(null);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [justSynced, setJustSynced] = useState(false);
  const [syncedAt, setSyncedAt] = useState(() => new Date());

  const roundById = useMemo(() => {
    const m = new Map<string, PresaleRound>();
    for (const r of rounds) m.set(r.id, r);
    return m;
  }, [rounds]);

  const kindOf = (t: PresaleTicket): 'allotted' | 'pending' | 'not-allotted' =>
    t.result === 'WIN' ? 'allotted' : t.result === 'LOSS' ? 'not-allotted' : 'pending';

  const counts = {
    all: tickets.length,
    allotted: tickets.filter((t) => kindOf(t) === 'allotted').length,
    pending: tickets.filter((t) => kindOf(t) === 'pending').length,
    'not-allotted': tickets.filter((t) => kindOf(t) === 'not-allotted').length,
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const sorted = [...tickets].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const visible = sorted.filter((t) => {
    if (filter !== 'all' && kindOf(t) !== filter) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      t.token_name || '',
      t.token_symbol || '',
      shortAppNo(t.id),
      t.id,
      ...(t.ticket_numbers || []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalizedQuery);
  });

  const allottedShares = tickets
    .filter((t) => t.result === 'WIN')
    .reduce((s, t) => s + Number(t.lots_count || 0) * Number(t.tokens_per_lot || 0), 0);
  const nextResultDate = tickets
    .filter((t) => t.result === 'PENDING')
    .map((t) => t.draw_date || '')
    .filter(Boolean)
    .sort()[0];
  const releasedUsdt = tickets
    .filter((t) => t.result === 'LOSS')
    .reduce((s, t) => s + Number(t.payout_amount || 0), 0);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
      setSyncedAt(new Date());
      setJustSynced(true);
    } finally {
      setRefreshing(false);
    }
  };

  const chips: { key: 'all' | 'allotted' | 'pending' | 'not-allotted'; label: string }[] = [
    { key: 'all', label: `All (${counts.all})` },
    { key: 'allotted', label: `Allotted (${counts.allotted})` },
    { key: 'pending', label: `Pending (${counts.pending})` },
    { key: 'not-allotted', label: `Not Allotted (${counts['not-allotted']})` },
  ];

  const badge = (t: PresaleTicket) => {
    const kind = kindOf(t);
    return (
      <span
        className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
          kind === 'allotted'
            ? 'bg-[#3FE397]/15 text-[#3FE397]'
            : kind === 'pending'
              ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
              : 'bg-[#ff3b3b]/15 text-[#ff3b3b]'
        }`}
      >
        {kind === 'allotted' ? 'Allotted' : kind === 'pending' ? 'Pending' : 'Not Allotted'}
      </span>
    );
  };

  const inspected = visible.find((t) => t.id === inspectedId) || visible[0] || null;
  const inspectedRound = inspected ? roundById.get(inspected.round_id) : undefined;

  return (
    <div className="space-y-3">
      {/* Desktop Top Summary + Search Row */}
      <div className="hidden lg:flex items-center justify-between gap-3 flex-wrap">
        <section aria-label="Allocation summary" className="grid grid-cols-4 gap-2.5">
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2">
            <span className="text-[11px] text-on-surface-variant">Allotted</span>
            <span className="text-[16px] font-bold text-[#3FE397] font-mono-tabular">{counts.allotted}</span>
            <span className="text-[11px] text-on-surface-variant font-mono-tabular">{formatUsd(allottedShares, 0)} Tok.</span>
          </div>
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2">
            <span className="text-[11px] text-on-surface-variant">Pending</span>
            <span className="text-[16px] font-bold text-[#F0B90B] font-mono-tabular">{counts.pending}</span>
            <span className="text-[11px] text-on-surface-variant">
              {nextResultDate ? formatShortDate(nextResultDate) : '—'}
            </span>
          </div>
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2">
            <span className="text-[11px] text-on-surface-variant">Released</span>
            <span className="text-[16px] font-bold text-on-surface font-mono-tabular">${formatUsd(releasedUsdt)}</span>
          </div>
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#111111] px-3.5 py-2">
            <span className="text-[11px] text-on-surface-variant">Account</span>
            <span className="truncate max-w-[110px] text-[12px] font-semibold text-on-surface font-mono-tabular">
              {accountId}
            </span>
          </div>
        </section>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3 py-1.5 w-60">
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search company or App #..."
              aria-label="Search applications"
              className="w-full bg-transparent text-[12px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl border border-[#262626] bg-[#171717] px-3 text-[11px] font-semibold text-[#F0B90B] transition-colors hover:bg-[#262626] disabled:opacity-50"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
            {refreshing ? 'Syncing' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Mobile Summary strip */}
      <section aria-label="Allocation summary" className="grid grid-cols-3 gap-2 lg:hidden">
        <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Allotted</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[16px] leading-[21px] font-bold text-[#3FE397] font-mono-tabular">{counts.allotted}</span>
            <span className="truncate text-[10px] text-on-surface-variant font-mono-tabular">{formatUsd(allottedShares, 0)} Tok.</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Pending</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[16px] leading-[21px] font-bold text-[#F0B90B] font-mono-tabular">{counts.pending}</span>
            <span className="truncate text-[10px] text-on-surface-variant">
              {nextResultDate ? formatShortDate(nextResultDate) : '—'}
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Released</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="truncate text-[16px] leading-[21px] font-bold text-on-surface font-mono-tabular">
              ${formatUsd(releasedUsdt)}
            </span>
          </div>
        </div>
      </section>

      {/* Mobile Account / search / refresh */}
      <section className="flex lg:hidden items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] p-2.5">
        <div className="flex min-w-0 items-center gap-2">

          <div className="min-w-0">
            <span className="block text-[10px] leading-[13px] text-on-surface-variant">Account ID</span>
            <span className="block truncate text-[12px] leading-[16px] font-semibold text-on-surface font-mono-tabular">
              {accountId}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            aria-label="Search applications"
            aria-expanded={searchOpen}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
              searchOpen || normalizedQuery
                ? 'border-[#F0B90B]/50 bg-[#F0B90B]/15 text-[#F0B90B]'
                : 'border-[#262626] bg-[#171717] text-on-surface-variant hover:text-on-surface'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[#262626] bg-[#171717] px-3 text-[11px] font-semibold text-[#F0B90B] transition-colors hover:bg-[#262626] disabled:opacity-50"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>
            {refreshing ? 'Syncing' : 'Refresh'}
          </button>
        </div>
      </section>

      {searchOpen && (
        <div className="flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-2">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search token, symbol, or app #..."
            aria-label="Search IPO applications"
            autoFocus
            className="w-full bg-transparent text-[12px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="text-on-surface-variant hover:text-on-surface"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
            </button>
          )}
        </div>
      )}

      {/* Status pills */}
      <div className="flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Allocation status filter">
        {chips.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={filter === c.key}
            onClick={() => setFilter(c.key)}
            className={`h-8 shrink-0 rounded-full px-3.5 text-[11px] font-semibold transition-colors ${
              filter === c.key
                ? 'bg-[#F0B90B] text-[#1a1200]'
                : 'border border-[#262626] bg-[#0d0d0d] text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Applications (12-Column Grid on Desktop) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      <section className="lg:col-span-8 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Your Applications</h2>
          <span className="hidden lg:inline text-[11px] text-on-surface-variant">Click a row to inspect slip</span>
          <span className="lg:hidden text-[10px] text-on-surface-variant font-mono-tabular">
            {justSynced
              ? 'Synced just now'
              : `Updated ${syncedAt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}`}
          </span>
        </div>

        {visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-6 text-center text-[12px] text-on-surface-variant">
            {tickets.length === 0 ? (
              <>
                No applications yet.{' '}
                {onBrowseActive ? (
                  <button type="button" onClick={onBrowseActive} className="text-[#F0B90B] font-semibold hover:underline">
                    Browse Active IPOs
                  </button>
                ) : (
                  'Apply for lots in the Active tab.'
                )}
              </>
            ) : (
              'No applications match your filter or search.'
            )}
          </div>
        ) : (
          <>
          {/* Desktop Compact Rows */}
          <div className="hidden lg:flex flex-col gap-2">
            {visible.map((t) => {
              const kind = kindOf(t);
              const gain = Number(t.payout_amount || 0) - Number(t.principal_paid || 0);
              const isSelected = inspected?.id === t.id;
              return (
                <article
                  key={t.id}
                  onClick={() => setInspectedId(t.id)}
                  className={`flex cursor-pointer items-center justify-between gap-4 rounded-xl border bg-[#0d0d0d] px-4 py-3 transition-colors ${
                    isSelected ? 'border-[#F0B90B]/60 bg-[#111111]' : 'border-[#262626] hover:border-[#F0B90B]/30'
                  }`}
                >
                  <div className="min-w-0">
                    <h3 className="truncate text-[13px] font-bold text-on-surface">
                      {t.token_name || t.token_symbol}
                    </h3>
                    <p className="truncate text-[11px] text-on-surface-variant font-mono-tabular">
                      App #{shortAppNo(t.id)} · {t.lots_count} lot{Number(t.lots_count) === 1 ? '' : 's'} ·{' '}
                      {kind === 'allotted'
                        ? `Allocated ${formatShortDate(t.settled_at || t.created_at)}`
                        : kind === 'pending'
                          ? `Result ${formatShortDate(t.draw_date || t.created_at)}`
                          : `Refunded ${formatShortDate(t.settled_at || t.created_at)}`}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="text-right font-mono-tabular">
                      <p className="text-[12px] font-semibold text-on-surface">
                        ${formatUsd(kind === 'allotted' ? Number(t.payout_amount || t.principal_paid || 0) : Number(t.principal_paid || 0))}
                      </p>
                      <p
                        className={`text-[11px] ${
                          kind === 'allotted'
                            ? gain >= 0
                              ? 'text-[#3FE397]'
                              : 'text-[#ff3b3b]'
                            : 'text-on-surface-variant'
                        }`}
                      >
                        {kind === 'allotted'
                          ? `${gain >= 0 ? '+' : '-'}$${formatUsd(Math.abs(gain))}`
                          : kind === 'pending'
                            ? 'Escrowed'
                            : 'Refunded'}
                      </p>
                    </div>
                    {badge(t)}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 gap-2.5 lg:hidden">
            {visible.map((t) => {
              const kind = kindOf(t);
              const shares = Number(t.lots_count || 0) * Number(t.tokens_per_lot || 0);
              const gain = Number(t.payout_amount || 0) - Number(t.principal_paid || 0);
              return (
                <article key={t.id} className="space-y-2.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5">
                  <header className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">
                        {t.token_name || t.token_symbol}
                      </h3>
                      <p className="truncate text-[10px] leading-[14px] text-on-surface-variant font-mono-tabular">
                        App #{shortAppNo(t.id)} · {t.lots_count} lot{Number(t.lots_count) === 1 ? '' : 's'}
                      </p>
                    </div>
                    {badge(t)}
                  </header>

                  <div className="grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2 font-mono-tabular">
                    {kind === 'allotted' ? (
                      <>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Tokens</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">{formatUsd(shares, 0)}</p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Amount</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">
                            ${formatUsd(Number(t.principal_paid || 0))}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Est. Gain</p>
                          <p className={`truncate text-[11px] font-semibold ${gain >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
                            {gain >= 0 ? '+' : '-'}${formatUsd(Math.abs(gain))}
                          </p>
                        </div>
                      </>
                    ) : kind === 'pending' ? (
                      <>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Applied</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">{formatUsd(shares, 0)} Tok.</p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Escrowed</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">
                            ${formatUsd(Number(t.principal_paid || 0))}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Result On</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">
                            {formatShortDate(t.draw_date || t.created_at)}
                          </p>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Tokens</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">0 / {formatUsd(shares, 0)}</p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Released</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">
                            ${formatUsd(Number(t.payout_amount || 0))}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-[10px] leading-[13px] text-on-surface-variant">Refunded</p>
                          <p className="truncate text-[11px] font-semibold text-on-surface">
                            {formatShortDate(t.settled_at || t.created_at)}
                          </p>
                        </div>
                      </>
                    )}
                  </div>

                  <footer className="flex items-center justify-between gap-2">
                    <span className="text-[10px] leading-[14px] text-on-surface-variant">
                      {kind === 'allotted'
                        ? `Allocated ${formatShortDate(t.settled_at || t.created_at)}`
                        : kind === 'pending'
                          ? 'USDT escrow approved'
                          : 'USDT refunded to wallet'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSlip(t)}
                      className="inline-flex h-7 shrink-0 items-center rounded-md border border-[#262626] bg-[#171717] px-3 text-[10px] font-semibold text-[#F0B90B] transition-colors hover:bg-[#262626]"
                    >
                      View Slip
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
          </>
        )}
      </section>

      {/* Desktop Right 4 Columns: Allotment Slip Inspector */}
      <aside className="hidden lg:flex lg:col-span-4 flex-col gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wide text-[#F0B90B]">Allotment Slip</span>
          <h3 className="truncate text-[16px] font-bold text-on-surface">
            {inspected ? inspected.token_name || inspected.token_symbol : 'No Application Selected'}
          </h3>
        </div>

        {inspected ? (
          <>
            <div className="space-y-2 rounded-xl border border-[#262626] bg-[#111111] p-3.5 text-[12px] font-mono-tabular">
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Application No.</span>
                <span className="font-semibold text-on-surface">#{shortAppNo(inspected.id)}</span>
              </div>
              {inspected.ticket_numbers && inspected.ticket_numbers.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">Lot Numbers</span>
                  <span className="truncate font-semibold text-[#F0B90B]">
                    #{inspected.ticket_numbers.join(' · #')}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">
                  {inspected.result === 'WIN' ? 'Allotted Tokens' : 'Applied Tokens'}
                </span>
                <span className="font-semibold text-on-surface">
                  {formatUsd(Number(inspected.lots_count || 0) * Number(inspected.tokens_per_lot || 0), 0)}{' '}
                  {inspected.token_symbol}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-on-surface-variant">Settled Amount</span>
                <span className="font-semibold text-on-surface">
                  ${formatUsd(Number(inspected.payout_amount || inspected.principal_paid || 0))}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-[#262626] pt-2">
                <span className="text-on-surface-variant">Status</span>
                <span
                  className={`font-semibold ${
                    inspected.result === 'WIN'
                      ? 'text-[#3FE397]'
                      : inspected.result === 'LOSS'
                        ? 'text-[#ff3b3b]'
                        : 'text-[#F0B90B]'
                  }`}
                >
                  {inspected.result === 'WIN'
                    ? 'Allotted'
                    : inspected.result === 'LOSS'
                      ? 'Not Allotted · Refunded'
                      : 'Pending Draw'}
                </span>
              </div>
            </div>

            {inspectedRound && (
              <button
                type="button"
                onClick={() => onSelectRound(inspectedRound)}
                className="h-10 w-full rounded-lg bg-[#F0B90B] text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
              >
                View IPO Details
              </button>
            )}
          </>
        ) : (
          <p className="text-[12px] text-on-surface-variant">Select an application on the left to inspect its slip.</p>
        )}
      </aside>
      </div>

      {/* Allotment slip */}
      {slip && (
        <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="slip-title">
          <button type="button" aria-label="Close slip" onClick={() => setSlip(null)} className="absolute inset-0 bg-black/70 backdrop-blur-[2px]" />
          <div className="relative flex w-full flex-col gap-3 rounded-t-3xl border border-white/[0.08] bg-[#0d0d0d] p-5 pb-7 shadow-2xl sm:max-w-md sm:rounded-3xl">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wide text-[#F0B90B]">Allotment Slip</span>
                <h3 id="slip-title" className="truncate text-[16px] leading-[21px] font-bold text-on-surface">
                  {slip.token_name || slip.token_symbol}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSlip(null)}
                aria-label="Close allotment slip"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-on-surface-variant hover:text-on-surface"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
              </button>
            </div>

            <div className="space-y-2 rounded-xl border border-[#262626] bg-[#111111] p-3.5 text-[12px] font-mono-tabular">
              {[
                ['Application No.', `#${shortAppNo(slip.id)}`],
                ...(slip.ticket_numbers && slip.ticket_numbers.length > 0
                  ? [['Lot Numbers', `#${slip.ticket_numbers.join(' · #')}`]]
                  : []),
                [
                  slip.result === 'WIN' ? 'Allotted Tokens' : 'Applied Tokens',
                  formatUsd(Number(slip.lots_count || 0) * Number(slip.tokens_per_lot || 0), 0),
                ],
                ['Settled Amount', `$${formatUsd(Number(slip.payout_amount || slip.principal_paid || 0))}`],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">{label}</span>
                  <span className="font-semibold text-on-surface">{value}</span>
                </div>
              ))}
              <div className="flex items-center justify-between gap-2 border-t border-[#262626] pt-2">
                <span className="text-on-surface-variant">Status</span>
                <span
                  className={`font-semibold ${
                    slip.result === 'WIN'
                      ? 'text-[#3FE397]'
                      : slip.result === 'LOSS'
                        ? 'text-[#ff3b3b]'
                        : 'text-[#F0B90B]'
                  }`}
                >
                  {slip.result === 'WIN'
                    ? 'Allotted'
                    : slip.result === 'LOSS'
                      ? 'Not Allotted · Refunded'
                      : 'Pending Draw'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSlip(null)}
              className="h-11 w-full rounded-lg bg-[#F0B90B] text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

type CalendarEventKind = 'close' | 'open' | 'milestone';

interface CalendarEventItem {
  id: string;
  round: PresaleRound;
  kind: CalendarEventKind;
  badge: string;
  dateIso: string;
  subtitle: string;
  demandLabel?: string;
}

const IpoCalendarView: React.FC<{
  rounds: PresaleRound[];
  onSelectRound: (r: PresaleRound) => void;
}> = ({ rounds, onSelectRound }) => {
  const [filter, setFilter] = useState<'all' | CalendarEventKind>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [alertIds, setAlertIds] = useState<Record<string, boolean>>({});

  const events = useMemo<CalendarEventItem[]>(() => {
    const items: CalendarEventItem[] = [];
    const now = Date.now();

    for (const r of rounds) {
      const status = String(r.status || '').toUpperCase();
      const perLot = perLotPriceOf(r);
      const payout = Number(r.projected_win_payout || 0);
      const gainPct = perLot > 0 ? ((payout - perLot) / perLot) * 100 : 0;
      const totalLots = Math.max(1, Number(r.total_lots || 1));
      const soldLots = Math.max(0, Number(r.sold_lots || 0));
      const subPct = Math.min(100, (soldLots / totalLots) * 100);
      const drawMs = Date.parse(r.draw_date || '');
      const closesSoon = Number.isFinite(drawMs) && drawMs >= now && drawMs - now <= 86400000;

      if (status === 'OPEN') {
        items.push({
          id: `${r.id}-close`,
          round: r,
          kind: 'close',
          badge: closesSoon ? 'CLOSES TODAY' : 'CLOSES',
          dateIso: r.draw_date,
          subtitle: `$${formatUsd(perLot)} / lot · ${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(0)}% Est.`,
          demandLabel: `${subPct.toFixed(0)}% Sub.`,
        });
        items.push({
          id: `${r.id}-allot`,
          round: r,
          kind: 'milestone',
          badge: 'ALLOTMENT',
          dateIso: r.draw_date,
          subtitle: `Basis of allotment finalized · ${r.token_symbol}`,
        });
      } else if (status === 'UPCOMING') {
        items.push({
          id: `${r.id}-open`,
          round: r,
          kind: 'open',
          badge: 'OPENS',
          dateIso: r.draw_date,
          subtitle: `$${formatUsd(perLot)} / lot · ${lotSizeOf(r)} ${r.token_symbol}`,
        });
      } else {
        items.push({
          id: `${r.id}-ended`,
          round: r,
          kind: 'milestone',
          badge: 'LISTING',
          dateIso: r.listing_date || r.draw_date,
          subtitle: `Payout $${formatUsd(payout)} vs Issue $${formatUsd(perLot)}`,
        });
      }

      if (r.listing_date && (status === 'OPEN' || status === 'UPCOMING')) {
        items.push({
          id: `${r.id}-list`,
          round: r,
          kind: 'milestone',
          badge: 'LISTING',
          dateIso: r.listing_date,
          subtitle: `Market debut · Est. $${formatUsd(payout)}`,
        });
      }
    }

    return items.sort((a, b) => (Date.parse(a.dateIso) || 0) - (Date.parse(b.dateIso) || 0));
  }, [rounds]);

  const counts = {
    all: events.length,
    close: events.filter((e) => e.kind === 'close').length,
    open: events.filter((e) => e.kind === 'open').length,
    milestone: events.filter((e) => e.kind === 'milestone').length,
  };

  const q = searchQuery.trim().toLowerCase();
  const visible = events.filter((ev) => {
    if (filter !== 'all' && ev.kind !== filter) return false;
    if (!q) return true;
    const name = `${ev.round.token_name || ''} ${ev.round.token_symbol || ''}`.toLowerCase();
    return name.includes(q);
  });

  const pills: { key: 'all' | CalendarEventKind; label: string }[] = [
    { key: 'all', label: `All (${counts.all})` },
    { key: 'close', label: `Closes (${counts.close})` },
    { key: 'open', label: `Opens (${counts.open})` },
    { key: 'milestone', label: `Allot & List (${counts.milestone})` },
  ];

  const formatCalDate = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'TBA';
    return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', weekday: 'short' });
  };

  const badgeStyle = (badge: string) => {
    if (badge === 'CLOSES TODAY') return 'bg-[#ff3b3b]/15 text-[#ff3b3b]';
    if (badge === 'CLOSES') return 'bg-[#F0B90B]/15 text-[#F0B90B]';
    if (badge === 'OPENS') return 'bg-[#3FE397]/15 text-[#3FE397]';
    if (badge === 'LISTING') return 'bg-[#F0B90B]/15 text-[#F0B90B]';
    return 'bg-[#262626] text-on-surface-variant';
  };

  return (
    <div className="space-y-3">
      {/* Header & Search Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-[15px] leading-[20px] font-bold text-on-surface">IPO Schedule</h2>
          <p className="text-[11px] text-on-surface-variant font-mono-tabular">{events.length} Key Dates</p>
        </div>
        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          aria-label="Search calendar events"
          aria-expanded={searchOpen}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
            searchOpen || q
              ? 'border-[#F0B90B]/50 bg-[#F0B90B]/15 text-[#F0B90B]'
              : 'border-[#262626] bg-[#171717] text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
        </button>
      </div>

      {searchOpen && (
        <div className="flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-2">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by company or symbol..."
            aria-label="Filter calendar by company"
            autoFocus
            className="w-full bg-transparent text-[12px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="text-on-surface-variant hover:text-on-surface"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
            </button>
          )}
        </div>
      )}

      {/* Filter Pills */}
      <div
        className="flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label="Event Type Filter"
      >
        {pills.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={filter === p.key}
            onClick={() => setFilter(p.key)}
            className={`h-8 shrink-0 rounded-full px-3.5 text-[11px] font-semibold transition-colors ${
              filter === p.key
                ? 'bg-[#F0B90B] text-[#1a1200]'
                : 'border border-[#262626] bg-[#0d0d0d] text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Timeline Events */}
      {visible.length === 0 ? (
        <EmptyCard text="No calendar events match your filter." />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {visible.map((ev) => {
            const isAlertOn = Boolean(alertIds[ev.round.id]);
            return (
              <article
                key={ev.id}
                onClick={() => onSelectRound(ev.round)}
                className="cursor-pointer space-y-2 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5 transition-colors hover:border-[#F0B90B]/40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-on-surface font-mono-tabular">
                    {formatCalDate(ev.dateIso)}
                  </span>
                  <span className={`inline-flex items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${badgeStyle(ev.badge)}`}>
                    {ev.badge}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">
                      {ev.round.token_name || ev.round.token_symbol}
                    </h3>
                    <p className="truncate text-[11px] leading-[15px] text-on-surface-variant font-mono-tabular">
                      {ev.subtitle}
                    </p>
                  </div>

                  {ev.badge === 'CLOSES TODAY' ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectRound(ev.round);
                      }}
                      className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[#F0B90B] px-3 text-[11px] font-bold text-[#1a1200] hover:bg-[#FFD87F]"
                    >
                      View
                    </button>
                  ) : ev.kind === 'open' ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAlertIds((prev) => ({ ...prev, [ev.round.id]: !prev[ev.round.id] }));
                      }}
                      className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                        isAlertOn
                          ? 'border-[#3FE397]/40 bg-[#3FE397]/15 text-[#3FE397]'
                          : 'border-[#262626] bg-[#171717] text-[#F0B90B] hover:bg-[#262626]'
                      }`}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>
                      {isAlertOn ? 'Alert Active' : 'Set Alert'}
                    </button>
                  ) : ev.demandLabel ? (
                    <span className="shrink-0 text-[12px] font-semibold text-[#3FE397] font-mono-tabular">
                      {ev.demandLabel}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

const MyBidsView: React.FC<{
  tickets: PresaleTicket[];
  rounds: PresaleRound[];
  onViewAllotment: () => void;
  onSelectRound: (r: PresaleRound) => void;
  onBrowseActive: () => void;
}> = ({ tickets, rounds, onViewAllotment, onSelectRound, onBrowseActive }) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'settled'>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [receiptTicket, setReceiptTicket] = useState<PresaleTicket | null>(null);

  const roundById = useMemo(() => {
    const m = new Map<string, PresaleRound>();
    for (const r of rounds) m.set(r.id, r);
    return m;
  }, [rounds]);

  const activeBids = useMemo(() => tickets.filter((t) => t.result === 'PENDING'), [tickets]);
  const settledBids = useMemo(() => tickets.filter((t) => t.result === 'WIN' || t.result === 'LOSS'), [tickets]);

  const escrowedTotal = useMemo(
    () => activeBids.reduce((s, t) => s + Number(t.principal_paid || 0), 0),
    [activeBids]
  );
  const settledTotal = useMemo(
    () => settledBids.reduce((s, t) => s + Number(t.payout_amount || 0), 0),
    [settledBids]
  );

  const q = searchQuery.trim().toLowerCase();
  const sorted = useMemo(
    () => [...tickets].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)),
    [tickets]
  );
  const visible = sorted.filter((t) => {
    const isSettled = t.result === 'WIN' || t.result === 'LOSS';
    if (filter === 'active' && isSettled) return false;
    if (filter === 'settled' && !isSettled) return false;
    if (!q) return true;
    const hay = `${t.token_name || ''} ${t.token_symbol || ''} ${shortAppNo(t.id)} ${t.id}`.toLowerCase();
    return hay.includes(q);
  });

  const pills: { key: 'all' | 'active' | 'settled'; label: string }[] = [
    { key: 'all', label: `All (${tickets.length})` },
    { key: 'active', label: `Active (${activeBids.length})` },
    { key: 'settled', label: `Settled (${settledBids.length})` },
  ];

  return (
    <div className="space-y-3">
      {/* Header & Search */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[15px] leading-[20px] font-bold text-on-surface">My Bids</h2>
          <span className="inline-flex items-center gap-1 rounded bg-[#3FE397]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#3FE397]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#3FE397]" />
            LIVE
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSearchOpen((v) => !v)}
          aria-label="Search bids"
          aria-expanded={searchOpen}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
            searchOpen || q
              ? 'border-[#F0B90B]/50 bg-[#F0B90B]/15 text-[#F0B90B]'
              : 'border-[#262626] bg-[#171717] text-on-surface-variant hover:text-on-surface'
          }`}
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
        </button>
      </div>

      {searchOpen && (
        <div className="flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-2">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/></svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search bid by company, symbol, or ID..."
            aria-label="Search bids"
            autoFocus
            className="w-full bg-transparent text-[12px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="text-on-surface-variant hover:text-on-surface"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
            </button>
          )}
        </div>
      )}

      {/* Bid Portfolio Summary */}
      <section aria-label="Bid Summary" className="grid grid-cols-3 gap-2">
        <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Active Bids</span>
          <span className="text-[17px] leading-[22px] font-bold text-[#F0B90B] font-mono-tabular">
            {activeBids.length}
          </span>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Escrowed</span>
          <span className="truncate text-[17px] leading-[22px] font-bold text-on-surface font-mono-tabular">
            ${formatUsd(escrowedTotal)}
          </span>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-2.5">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Settled</span>
          <span className="truncate text-[17px] leading-[22px] font-bold text-[#3FE397] font-mono-tabular">
            ${formatUsd(settledTotal)}
          </span>
        </div>
      </section>

      {/* Filter Pills */}
      <div
        className="flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label="Bid Status Filter"
      >
        {pills.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={filter === p.key}
            onClick={() => setFilter(p.key)}
            className={`h-8 shrink-0 rounded-full px-3.5 text-[11px] font-semibold transition-colors ${
              filter === p.key
                ? 'bg-[#F0B90B] text-[#1a1200]'
                : 'border border-[#262626] bg-[#0d0d0d] text-on-surface-variant hover:text-on-surface'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Bid Cards */}
      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d0d] p-6 text-center text-[12px] text-on-surface-variant">
          {tickets.length === 0 ? (
            <>
              No bids submitted yet.{' '}
              <button type="button" onClick={onBrowseActive} className="text-[#F0B90B] font-semibold hover:underline">
                Browse Active IPOs
              </button>
            </>
          ) : (
            'No bids match your filter or search.'
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          {visible.map((t) => {
            const isPending = t.result === 'PENDING';
            const isWin = t.result === 'WIN';
            const shares = Number(t.lots_count || 0) * Number(t.tokens_per_lot || 0);
            const principal = Number(t.principal_paid || 0);
            const payout = Number(t.payout_amount || 0);
            const retPct = principal > 0 ? ((payout - principal) / principal) * 100 : 0;
            const round = roundById.get(t.round_id);

            return (
              <article key={t.id} className="space-y-2.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5">
                <header className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">
                      {t.token_name || t.token_symbol}
                    </h3>
                    <p className="truncate text-[10px] leading-[14px] text-on-surface-variant font-mono-tabular">
                      App #{shortAppNo(t.id)} ·{' '}
                      {isPending
                        ? `Draw ${formatShortDate(t.draw_date || t.created_at)}`
                        : `Settled ${formatShortDate(t.settled_at || t.created_at)}`}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      isPending
                        ? 'bg-[#3FE397]/15 text-[#3FE397]'
                        : isWin
                          ? 'bg-[#3FE397]/15 text-[#3FE397]'
                          : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                    }`}
                  >
                    {isPending ? 'ESCROWED' : isWin ? 'ALLOTTED' : 'REFUNDED'}
                  </span>
                </header>

                <div className="grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2 font-mono-tabular">
                  {isPending ? (
                    <>
                      <div className="min-w-0">
                        <p className="text-[10px] text-on-surface-variant">Lots</p>
                        <p className="truncate text-[11px] font-semibold text-on-surface">
                          {t.lots_count} ({formatUsd(shares, 0)} Tok.)
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] text-on-surface-variant">Price / Tok</p>
                        <p className="truncate text-[11px] font-semibold text-on-surface">
                          ${formatUsd(Number(t.lot_price || 0))}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] text-on-surface-variant">Total</p>
                        <p className="truncate text-[11px] font-semibold text-on-surface">${formatUsd(principal)}</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <p className="text-[10px] text-on-surface-variant">Tokens</p>
                        <p className="truncate text-[11px] font-semibold text-on-surface">
                          {formatUsd(shares, 0)} {t.token_symbol}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] text-on-surface-variant">Settled</p>
                        <p className="truncate text-[11px] font-semibold text-on-surface">${formatUsd(payout)}</p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] text-on-surface-variant">Return</p>
                        <p
                          className={`truncate text-[11px] font-semibold ${
                            retPct >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                          }`}
                        >
                          {retPct >= 0 ? '+' : ''}
                          {retPct.toFixed(1)}%
                        </p>
                      </div>
                    </>
                  )}
                </div>

                <footer className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setReceiptTicket(t)}
                    className="text-[11px] font-semibold text-[#F0B90B] hover:underline"
                  >
                    View Receipt
                  </button>
                  {isPending && round ? (
                    <button
                      type="button"
                      onClick={() => onSelectRound(round)}
                      className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[#F0B90B] px-3 text-[11px] font-bold text-[#1a1200] hover:bg-[#FFD87F]"
                    >
                      View IPO
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onViewAllotment}
                      className="text-[11px] font-semibold text-[#3FE397] hover:underline"
                    >
                      View Allotment
                    </button>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {/* Bid Receipt Modal */}
      {receiptTicket && (
        <div className="fixed inset-0 z-[95] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="bid-receipt-title">
          <button type="button" aria-label="Close receipt" onClick={() => setReceiptTicket(null)} className="absolute inset-0 bg-black/75 backdrop-blur-[2px]" />
          <div className="relative flex w-full flex-col gap-3 rounded-t-3xl border border-white/[0.08] bg-[#0d0d0d] p-5 pb-7 shadow-2xl sm:max-w-md sm:rounded-3xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wide text-[#F0B90B]">Bid Receipt</span>
                <h3 id="bid-receipt-title" className="text-[16px] font-bold text-on-surface">
                  {receiptTicket.token_name || receiptTicket.token_symbol}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setReceiptTicket(null)}
                aria-label="Close receipt"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-on-surface-variant hover:text-on-surface"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>
              </button>
            </div>
            <div className="space-y-2 rounded-xl border border-[#262626] bg-[#111111] p-3.5 text-[12px] font-mono-tabular">
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Application No.</span>
                <span className="font-semibold text-on-surface">#{shortAppNo(receiptTicket.id)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Lots / Tokens</span>
                <span className="font-semibold text-on-surface">
                  {receiptTicket.lots_count} ({formatUsd(Number(receiptTicket.lots_count || 0) * Number(receiptTicket.tokens_per_lot || 0), 0)} {receiptTicket.token_symbol})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Principal + Fee</span>
                <span className="font-semibold text-on-surface">
                  ${formatUsd(receiptTicket.principal_paid)} + ${formatUsd(receiptTicket.fee_paid)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-on-surface-variant">Submitted</span>
                <span className="font-semibold text-on-surface">{formatDateTime(receiptTicket.created_at)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReceiptTicket(null)}
              className="h-11 w-full rounded-lg bg-[#F0B90B] text-[13px] font-bold text-[#1a1200] hover:bg-[#FFD87F]"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const IpoDetailModal: React.FC<{
  round: PresaleRound;
  saved: boolean;
  onToggleSave: () => void;
  onClose: () => void;
  onApply: (round: PresaleRound, lots: number) => void;
}> = ({ round: r, saved, onToggleSave, onClose, onApply }) => {
  const [detailTab, setDetailTab] = useState<'overview' | 'financials' | 'subscription'>('overview');
  const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);
  const maxLots = Math.max(minLots, maxLotsFor(r) || minLots);
  const [lots, setLots] = useState(minLots);

  const lotSize = lotSizeOf(r);
  const perLot = perLotPriceOf(r);
  const feePerLot = Number(r.network_fee || 0);
  const totalLots = Math.max(1, Number(r.total_lots || 1));
  const soldLots = Math.max(0, Number(r.sold_lots || 0));
  const remainingLots = Math.max(0, totalLots - soldLots);
  const subPct = Math.min(100, (soldLots / totalLots) * 100);
  const hardCap = Number(r.total_issue_size || 0) > 0 ? Number(r.total_issue_size) : totalLots * perLot;
  const payoutPerLot = Number(r.projected_win_payout || 0);
  const gainUsd = payoutPerLot - perLot;
  const gainPct = perLot > 0 ? (gainUsd / perLot) * 100 : 0;

  const isOpen = String(r.status || '').toUpperCase() === 'OPEN';
  const isUpcoming = String(r.status || '').toUpperCase() === 'UPCOMING';
  const canApply = isOpen && maxLotsFor(r) >= minLots;
  const totalPayable = lots * (perLot + feePerLot);
  const estPayoutTotal = lots * payoutPerLot;

  return (
    <div className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="ipo-detail-title">
      <button type="button" aria-label="Close IPO detail" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-[2px]" />
      <div className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/[0.08] bg-[#0d0d0d] shadow-2xl sm:max-w-lg lg:max-w-5xl sm:rounded-3xl">
        {/* Contextual Detail Header */}
        <header className="flex items-center justify-between gap-2 border-b border-[#262626] bg-[#0d0d0d] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to IPO Overview"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626]"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>
            </button>
            <div className="min-w-0">
              <h3 id="ipo-detail-title" className="truncate text-[15px] leading-[20px] font-bold text-on-surface">
                {r.token_name || r.token_symbol}
              </h3>
              <span className="block truncate text-[11px] leading-[14px] text-on-surface-variant font-mono-tabular">
                {r.token_symbol} · {isOpen ? 'Live Offering' : isUpcoming ? 'Upcoming' : 'Ended'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleSave}
            aria-label="Save to watchlist"
            aria-pressed={saved}
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] transition-colors ${
              saved ? 'text-[#F0B90B]' : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >

          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 lg:p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-8 space-y-3">
          {/* Issue Summary Card */}
          <section className="space-y-3 rounded-xl border border-[#262626] bg-[#111111] p-3.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <CryptoIcon symbol={r.token_symbol} size="md" />
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-bold text-on-surface">{r.token_symbol} Offering</p>
                  <p className="truncate text-[11px] text-on-surface-variant font-mono-tabular">
                    Issue Size: ${formatUsd(hardCap, 0)} · {totalLots} Lots
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                  isOpen
                    ? 'bg-[#ff3b3b]/15 text-[#ff3b3b]'
                    : isUpcoming
                      ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                      : 'bg-[#262626] text-on-surface-variant'
                }`}
              >
                {isOpen ? `CLOSES ${formatShortDate(r.draw_date)}` : isUpcoming ? 'UPCOMING' : 'ENDED'}
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 border-t border-white/[0.06] pt-2.5 font-mono-tabular">
              <div className="rounded-lg border border-white/[0.05] bg-[#171717] p-2.5">
                <p className="text-[10px] text-on-surface-variant">Lot Price</p>
                <p className="truncate text-[12px] font-semibold text-on-surface">
                  ${formatUsd(perLot)} (${formatUsd(r.lot_price)}/tok)
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.05] bg-[#171717] p-2.5">
                <p className="text-[10px] text-on-surface-variant">Est. Gain</p>
                <p className={`truncate text-[12px] font-semibold ${gainUsd >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'}`}>
                  {gainUsd >= 0 ? '+' : '-'}${formatUsd(Math.abs(gainUsd))} ({gainPct.toFixed(0)}%)
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.05] bg-[#171717] p-2.5">
                <p className="text-[10px] text-on-surface-variant">Lot Size</p>
                <p className="truncate text-[12px] font-semibold text-on-surface">
                  {lotSize} {r.token_symbol}
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.05] bg-[#171717] p-2.5">
                <p className="text-[10px] text-on-surface-variant">Subscription</p>
                <p className="truncate text-[12px] font-semibold text-[#F0B90B]">
                  {subPct.toFixed(1)}% ({soldLots}/{totalLots})
                </p>
              </div>
            </div>
          </section>

          {/* Mobile Detail Tabs */}
          <section className="space-y-2.5 lg:hidden">
            <div role="tablist" aria-label="IPO detail sections" className="flex items-center gap-5 border-b border-[#262626]">
              {(
                [
                  ['overview', 'Overview'],
                  ['financials', 'Financials'],
                  ['subscription', 'Subscription'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={detailTab === key}
                  onClick={() => setDetailTab(key)}
                  className={`border-b-2 pb-2 text-[12px] font-semibold transition-colors ${
                    detailTab === key
                      ? 'border-[#F0B90B] text-[#F0B90B]'
                      : 'border-transparent text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {detailTab === 'overview' && (
              <div className="space-y-2.5">
                <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-2">
                  <h4 className="text-[13px] font-bold text-on-surface">Issue Timeline</h4>
                  <div className="grid grid-cols-4 gap-1.5 text-center font-mono-tabular">
                    <div className="rounded-lg bg-[#171717] p-2">
                      <p className="text-[10px] text-on-surface-variant">Open</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">{formatShortDate(r.created_at)}</p>
                    </div>
                    <div className="rounded-lg bg-[#ff3b3b]/15 p-2">
                      <p className="text-[10px] text-[#ff3b3b]">Draw</p>
                      <p className="truncate text-[11px] font-semibold text-[#ff3b3b]">{formatShortDate(r.draw_date)}</p>
                    </div>
                    <div className="rounded-lg bg-[#171717] p-2">
                      <p className="text-[10px] text-on-surface-variant">Allot.</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">{formatShortDate(r.draw_date)}</p>
                    </div>
                    <div className="rounded-lg bg-[#171717] p-2">
                      <p className="text-[10px] text-on-surface-variant">Listing</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">
                        {r.listing_date ? formatShortDate(r.listing_date) : 'TBA'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-2 text-[12px]">
                  <h4 className="text-[13px] font-bold text-on-surface">Offering Parameters</h4>
                  <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                    <span className="text-on-surface-variant">Min / Max Lots</span>
                    <span className="font-semibold text-on-surface font-mono-tabular">
                      {minLots} – {maxLots} Lots
                    </span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                    <span className="text-on-surface-variant">Network Fee</span>
                    <span className="font-semibold text-on-surface font-mono-tabular">${formatUsd(feePerLot)} / lot</span>
                  </div>
                  <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                    <span className="text-on-surface-variant">Projected Win Payout</span>
                    <span className="font-semibold text-[#3FE397] font-mono-tabular">${formatUsd(payoutPerLot)} / lot</span>
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'financials' && (
              <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-[13px] font-bold text-on-surface">Allocation &amp; Yield</h4>
                  <span className="text-[11px] font-semibold text-[#3FE397] font-mono-tabular">
                    {gainPct >= 0 ? '+' : ''}
                    {gainPct.toFixed(1)}% Est. Return
                  </span>
                </div>
                <div className="space-y-2 text-[11px] font-mono-tabular">
                  <div>
                    <div className="mb-1 flex justify-between text-on-surface-variant">
                      <span>Lot Pool Filled</span>
                      <span className="text-on-surface">{soldLots} / {totalLots} Lots</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#262626]">
                      <div className="h-full rounded-full bg-[#F0B90B]" style={{ width: `${subPct}%` }} />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-2.5 font-mono-tabular">
                  <div>
                    <p className="text-[10px] text-on-surface-variant">Lot Value</p>
                    <p className="text-[12px] font-semibold text-on-surface">${formatUsd(perLot)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-on-surface-variant">Win Payout</p>
                    <p className="text-[12px] font-semibold text-[#3FE397]">${formatUsd(payoutPerLot)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-on-surface-variant">Fee / Lot</p>
                    <p className="text-[12px] font-semibold text-on-surface">${formatUsd(feePerLot)}</p>
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'subscription' && (
              <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-2 text-[12px]">
                <div className="flex items-center justify-between">
                  <h4 className="text-[13px] font-bold text-on-surface">Live Book Demand</h4>
                  <span className="font-semibold text-[#F0B90B] font-mono-tabular">{subPct.toFixed(1)}% Filled</span>
                </div>
                <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                  <span className="text-on-surface-variant">Sold Lots</span>
                  <span className="font-semibold text-on-surface font-mono-tabular">{soldLots}</span>
                </div>
                <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                  <span className="text-on-surface-variant">Remaining Lots</span>
                  <span className="font-semibold text-on-surface font-mono-tabular">{remainingLots}</span>
                </div>
                <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                  <span className="text-on-surface-variant">Total Issue Cap</span>
                  <span className="font-semibold text-on-surface font-mono-tabular">${formatUsd(hardCap, 0)}</span>
                </div>
              </div>
            )}
          </section>

          {/* Desktop Expanded 2-Column Sections */}
          <div className="hidden lg:grid lg:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-2">
              <h4 className="text-[13px] font-bold text-on-surface">Issue Timeline</h4>
              <div className="grid grid-cols-2 gap-2 font-mono-tabular">
                <div className="rounded-lg bg-[#171717] p-2.5">
                  <p className="text-[10px] text-on-surface-variant">Open Date</p>
                  <p className="truncate text-[11px] font-semibold text-on-surface">{formatShortDate(r.created_at)}</p>
                </div>
                <div className="rounded-lg bg-[#ff3b3b]/15 p-2.5">
                  <p className="text-[10px] text-[#ff3b3b]">Draw / Close</p>
                  <p className="truncate text-[11px] font-semibold text-[#ff3b3b]">{formatShortDate(r.draw_date)}</p>
                </div>
                <div className="rounded-lg bg-[#171717] p-2.5">
                  <p className="text-[10px] text-on-surface-variant">Allotment</p>
                  <p className="truncate text-[11px] font-semibold text-on-surface">{formatShortDate(r.draw_date)}</p>
                </div>
                <div className="rounded-lg bg-[#171717] p-2.5">
                  <p className="text-[10px] text-on-surface-variant">Listing</p>
                  <p className="truncate text-[11px] font-semibold text-on-surface">
                    {r.listing_date ? formatShortDate(r.listing_date) : 'TBA'}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-2 text-[12px]">
              <h4 className="text-[13px] font-bold text-on-surface">Offering Parameters</h4>
              <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Min / Max Lots</span>
                <span className="font-semibold text-on-surface font-mono-tabular">{minLots} – {maxLots} Lots</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Network Fee</span>
                <span className="font-semibold text-on-surface font-mono-tabular">${formatUsd(feePerLot)} / lot</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Projected Win Payout</span>
                <span className="font-semibold text-[#3FE397] font-mono-tabular">${formatUsd(payoutPerLot)} / lot</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[13px] font-bold text-on-surface">Allocation &amp; Yield</h4>
                <span className="text-[11px] font-semibold text-[#3FE397] font-mono-tabular">
                  {gainPct >= 0 ? '+' : ''}
                  {gainPct.toFixed(1)}% Est. Return
                </span>
              </div>
              <div className="text-[11px] font-mono-tabular">
                <div className="mb-1 flex justify-between text-on-surface-variant">
                  <span>Lot Pool Filled</span>
                  <span className="text-on-surface">{soldLots} / {totalLots} Lots</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#262626]">
                  <div className="h-full rounded-full bg-[#F0B90B]" style={{ width: `${subPct}%` }} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 border-t border-white/[0.06] pt-2 font-mono-tabular">
                <div>
                  <p className="text-[10px] text-on-surface-variant">Lot Value</p>
                  <p className="text-[12px] font-semibold text-on-surface">${formatUsd(perLot)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-on-surface-variant">Win Payout</p>
                  <p className="text-[12px] font-semibold text-[#3FE397]">${formatUsd(payoutPerLot)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-on-surface-variant">Fee / Lot</p>
                  <p className="text-[12px] font-semibold text-on-surface">${formatUsd(feePerLot)}</p>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-[#262626] bg-[#111111] p-3.5 space-y-2 text-[12px]">
              <div className="flex items-center justify-between">
                <h4 className="text-[13px] font-bold text-on-surface">Live Book Demand</h4>
                <span className="font-semibold text-[#F0B90B] font-mono-tabular">{subPct.toFixed(1)}% Filled</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Sold Lots</span>
                <span className="font-semibold text-on-surface font-mono-tabular">{soldLots}</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Remaining Lots</span>
                <span className="font-semibold text-on-surface font-mono-tabular">{remainingLots}</span>
              </div>
              <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
                <span className="text-on-surface-variant">Total Issue Cap</span>
                <span className="font-semibold text-on-surface font-mono-tabular">${formatUsd(hardCap, 0)}</span>
              </div>
            </div>
          </div>
            </div>

          {/* Right 4 Columns (Desktop Sidebar) / Inline on Mobile */}
          <aside className="lg:col-span-4 space-y-3">
          {/* USDT Lot Calculator */}
          <section className="space-y-2.5 rounded-xl border border-[#262626] bg-[#111111] p-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-[13px] font-bold text-on-surface">USDT Lot Calculator</h4>
              <span className="text-[11px] text-on-surface-variant font-mono-tabular">
                1 Lot = {lotSize} {r.token_symbol}
              </span>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-[#262626] bg-[#171717] px-3 py-2">
              <div>
                <span className="block text-[10px] text-on-surface-variant">Number of Lots</span>
                <span className="text-[12px] font-semibold text-on-surface font-mono-tabular">
                  {formatUsd(lots * lotSize, 0)} {r.token_symbol}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLots((n) => Math.max(minLots, n - 1))}
                  aria-label="Decrease lots"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[#262626] bg-[#0d0d0d] text-on-surface hover:bg-[#262626]"
                >
                  -
                </button>
                <span className="w-7 text-center text-[15px] font-bold text-on-surface font-mono-tabular">{lots}</span>
                <button
                  type="button"
                  onClick={() => setLots((n) => Math.min(maxLots, n + 1))}
                  aria-label="Increase lots"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-[#262626] bg-[#0d0d0d] text-on-surface hover:bg-[#262626]"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.06] pt-2 text-[12px]">
              <span className="text-on-surface-variant">Est. Win Payout ({gainPct.toFixed(0)}%)</span>
              <span className="font-semibold text-[#3FE397] font-mono-tabular">${formatUsd(estPayoutTotal)} USDT</span>
            </div>

            <div className="hidden lg:flex items-center justify-between border-y border-white/[0.06] py-2">
              <span className="text-[12px] text-on-surface-variant">Total Payable</span>
              <span className="text-[15px] font-bold text-on-surface font-mono-tabular">${formatUsd(totalPayable)} USDT</span>
            </div>

            <button
              type="button"
              disabled={!canApply}
              onClick={() => onApply(r, lots)}
              className="hidden lg:flex h-10 w-full items-center justify-center rounded-lg bg-[#F0B90B] text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F] disabled:opacity-40"
            >
              {isOpen ? 'Apply for IPO' : isUpcoming ? 'Upcoming' : 'Offering Ended'}
            </button>
          </section>

          {/* Desktop Issue Metadata */}
          <section className="hidden lg:block space-y-2 rounded-xl border border-[#262626] bg-[#111111] p-3.5 text-[12px]">
            <h4 className="text-[13px] font-bold text-on-surface">Issue Metadata</h4>
            <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-on-surface-variant">Token Symbol</span>
              <span className="font-semibold text-on-surface font-mono-tabular">{r.token_symbol}</span>
            </div>
            <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-on-surface-variant">Face Value</span>
              <span className="font-semibold text-on-surface font-mono-tabular">
                ${formatUsd(Number(r.face_value || r.lot_price))} USDT
              </span>
            </div>
            <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-on-surface-variant">Settlement</span>
              <span className="font-semibold text-on-surface font-mono-tabular">USDT Main Balance</span>
            </div>
            <div className="flex justify-between gap-2 border-t border-white/[0.06] pt-2">
              <span className="text-on-surface-variant">Issue Size</span>
              <span className="font-semibold text-on-surface font-mono-tabular">${formatUsd(hardCap, 0)}</span>
            </div>
          </section>
          </aside>
          </div>
        </div>

        {/* Sticky Bottom Action Dock (Mobile) */}
        <footer className="flex lg:hidden items-center justify-between gap-3 border-t border-[#262626] bg-[#0d0d0d] px-4 py-3">
          <div>
            <span className="block text-[10px] text-on-surface-variant">Total Payable</span>
            <span className="text-[16px] font-bold text-on-surface font-mono-tabular">
              ${formatUsd(totalPayable)} USDT
            </span>
          </div>
          <button
            type="button"
            disabled={!canApply}
            onClick={() => onApply(r, lots)}
            className="h-10 flex-1 rounded-lg bg-[#F0B90B] text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F] disabled:opacity-40"
          >
            {isOpen ? 'Apply for IPO' : isUpcoming ? 'Upcoming' : 'Offering Ended'}
          </button>
        </footer>
      </div>
    </div>
  );
};

/* ─────────────────────────────────────────────────────────────────────────
   IpoDashboard — IPO Financial Overview
───────────────────────────────────────────────────────────────────────── */
interface IpoDashboardProps {
  tickets: PresaleTicket[];
  rounds: PresaleRound[];
  roundById: Map<string, PresaleRound>;
  wonTickets: PresaleTicket[];
  lostTickets: PresaleTicket[];
  pendingTickets: PresaleTicket[];
  totalInvested: number;
  totalAllocated: number;
  totalRefunded: number;
  totalLocked: number;
  netPnl: number;
  holdingsValue: number;
  nextPending: PresaleTicket | null;
  nextPendingRound: PresaleRound | null;
  daysUntilDraw: number | null;
  onViewBids: () => void;
  onViewUpcoming: () => void;
  onViewActive: () => void;
  onApply: (r: PresaleRound, lots?: number) => void;
  balance: number;
  kycVerified: boolean;
}

const IpoDashboard: React.FC<IpoDashboardProps> = ({
  tickets, rounds, roundById, wonTickets, lostTickets, pendingTickets,
  totalInvested, totalAllocated, totalRefunded, totalLocked, netPnl,
  holdingsValue, nextPending, nextPendingRound, daysUntilDraw,
  onViewBids, onViewUpcoming, onViewActive, onApply, balance, kycVerified,
}) => {
  const [holdingFilter, setHoldingFilter] = React.useState<'all' | 'profit' | 'loss' | 'pending'>('all');

  const holdingRows = React.useMemo(() => {
    return [...tickets]
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .filter((t) => {
        if (holdingFilter === 'all') return true;
        if (holdingFilter === 'profit') return t.result === 'WIN';
        if (holdingFilter === 'loss')   return t.result === 'LOSS';
        if (holdingFilter === 'pending') return t.result === 'PENDING';
        return true;
      });
  }, [tickets, holdingFilter]);

  const confirmedAlloc = wonTickets.reduce((s, t) => s + Number(t.principal_paid || 0), 0);
  const realizedGain   = wonTickets.reduce((s, t) => s + (Number(t.payout_amount || 0) - Number(t.principal_paid || 0)), 0);
  const unrealizedPnl  = holdingsValue - confirmedAlloc;
  const ledgerRows     = [...tickets].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 20);
  const pnlColor = (v: number) => v > 0 ? 'text-[#3FE397]' : v < 0 ? 'text-[#F6465D]' : 'text-on-surface-variant';

  const activeRounds = React.useMemo(() => rounds.filter((r) => String(r.status || '').toUpperCase() === 'OPEN'), [rounds]);
  const upcomingRounds = React.useMemo(() => rounds.filter((r) => String(r.status || '').toUpperCase() === 'UPCOMING'), [rounds]);
  const featuredRound = React.useMemo(() =>
    [...activeRounds].sort((a, b) => {
      const pa = Number(a.total_lots) > 0 ? Number(a.sold_lots) / Number(a.total_lots) : 0;
      const pb = Number(b.total_lots) > 0 ? Number(b.sold_lots) / Number(b.total_lots) : 0;
      return pb - pa;
    })[0] ?? null
  , [activeRounds]);

  const committedFor = (roundId: string) =>
    tickets.filter((t) => t.round_id === roundId).reduce((s, t) => s + Number(t.principal_paid || 0), 0);

  return (
    <div className="space-y-5 bg-[#0a0a0a] rounded-2xl p-4 sm:p-6">
      {/* ── Subscription Live Banner ── */}
      {activeRounds.length > 0 && (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#111111] border border-[#3FE397]/20 w-fit">
          <span className="w-2 h-2 rounded-full bg-[#3FE397] animate-pulse shrink-0" />
          <span className="text-[11px] font-bold text-[#3FE397] uppercase tracking-wide">Subscription Live</span>
          <span className="text-[11px] text-on-surface-variant">· {activeRounds.length} offering{activeRounds.length > 1 ? 's' : ''} open</span>
        </div>
      )}

      {/* ── Featured IPO + Apply (single section) ── */}
      {featuredRound ? (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* IPO Overview card */}
          <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#111111] p-5 flex flex-col gap-4">
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CryptoIcon symbol={featuredRound.token_symbol} size="lg" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-[18px] font-bold text-on-surface">{featuredRound.token_name} ({featuredRound.token_symbol})</h2>
                  </div>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    {lotSizeOf(featuredRound)} {featuredRound.token_symbol} per lot · Lot-based token offering · <span className="text-[#3FE397] font-semibold">OPEN</span>
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[#3FE397]/15 border border-[#3FE397]/25 px-2.5 py-1 text-[10px] font-bold text-[#3FE397]">
                Subscription Active · Details
              </span>
            </div>

            <p className="text-[12px] text-on-surface-variant leading-relaxed">
              Subscribe to {featuredRound.token_name} shares at ${formatUsd(featuredRound.lot_price)} per share.&nbsp;
              {lotSizeOf(featuredRound)} shares per lot, {Math.max(1, Math.floor(Number(featuredRound.min_lots || 1)))}–{Math.max(1, Math.floor(Number(featuredRound.max_lots || 1)))} lots per application.
              Winning lots are credited after the draw; non-winning principal is refunded.
            </p>

            {/* Subscription Progress */}
            {(() => {
              const soldPct = Number(featuredRound.total_lots) > 0
                ? Math.min(100, (Number(featuredRound.sold_lots) / Number(featuredRound.total_lots)) * 100) : 0;
              return (
                <div className="space-y-2 rounded-xl border border-white/[0.06] bg-[#0d0d0d] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-on-surface-variant">Subscription Progress</span>
                    <span className="text-[13px] font-bold text-[#F0B90B] font-mono-tabular">{soldPct.toFixed(0)}% Subscribed</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#1d1f26]">
                    <div className="h-full rounded-full bg-gradient-to-r from-[#F0B90B] to-[#3FE397] transition-all" style={{ width: `${Math.max(2, soldPct)}%` }} />
                  </div>
                  <div className="grid grid-cols-3 gap-3 pt-1 text-[11px] font-mono-tabular">
                    <div>
                      <div className="text-on-surface-variant">Total Offering</div>
                      <div className="font-semibold text-on-surface">{formatUsd(Number(featuredRound.total_lots) * lotSizeOf(featuredRound), 0)} {featuredRound.token_symbol}</div>
                    </div>
                    <div>
                      <div className="text-on-surface-variant">Min Allocation</div>
                      <div className="font-semibold text-on-surface">{Math.max(1, Math.floor(Number(featuredRound.min_lots || 1)))} Lot (${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.min_lots || 1))), 0)})</div>
                    </div>
                    <div>
                      <div className="text-on-surface-variant">Max Allocation</div>
                      <div className="font-semibold text-on-surface">{Math.max(1, Math.floor(Number(featuredRound.max_lots || 1)))} Lots (${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.max_lots || 1))), 0)})</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Key Metrics grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono-tabular">
              {[
                { label: 'IPO Token Price', val: `1 ${featuredRound.token_symbol} = $${formatUsd(featuredRound.lot_price)}` },
                { label: 'Entry Range & Min Lot', val: `${Math.max(1, Math.floor(Number(featuredRound.min_lots||1)))}–${Math.max(1, Math.floor(Number(featuredRound.max_lots||1)))} lots` },
                { label: 'Total Issue Size', val: `$${formatUsd(Number(featuredRound.total_issue_size||0) > 0 ? Number(featuredRound.total_issue_size) : Number(featuredRound.total_lots||0) * perLotPriceOf(featuredRound), 0)}` },
                { label: 'Projected Win Payout', val: `$${formatUsd(featuredRound.projected_win_payout)}` },
              ].map(({ label, val }) => (
                <div key={label} className="rounded-xl border border-white/[0.06] bg-[#0d0d0d] px-3 py-2.5">
                  <div className="text-on-surface-variant text-[10px] uppercase tracking-wide mb-1">{label}</div>
                  <div className="font-semibold text-on-surface">{val}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Apply for IPO (right panel) */}
          <div className="lg:col-span-5 rounded-2xl border border-[#F0B90B]/20 bg-gradient-to-b from-[#1a1200] to-[#111111] p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-on-surface">Apply for IPO</h3>
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${kycVerified ? 'bg-[#3FE397]/15 text-[#3FE397]' : 'bg-[#F0B90B]/15 text-[#F0B90B]'}`}>
                {kycVerified ? '✓ KYC Verified' : '⏳ KYC Pending'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.08] bg-[#111111] p-3.5 text-[11px] font-mono-tabular">
              <div>
                <div className="text-on-surface-variant uppercase tracking-wide text-[10px] mb-0.5">Your Applied</div>
                <div className="text-[16px] font-bold text-on-surface">${formatUsd(committedFor(featuredRound.id))}</div>
              </div>
              <div className="text-right">
                <div className="text-on-surface-variant uppercase tracking-wide text-[10px] mb-0.5">Max Limit</div>
                <div className="text-[16px] font-bold text-[#F0B90B]">${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.max_lots||1))))}</div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-on-surface-variant font-medium">Amount to Invest (USDT)</span>
                <span className="text-on-surface-variant font-mono-tabular">Avail: ${formatUsd(balance)}</span>
              </div>
              <div className="rounded-xl border border-white/[0.1] bg-[#0a0a0a] px-4 py-3 flex items-center justify-between">
                <span className="text-[20px] font-bold text-on-surface font-mono-tabular">0.00</span>
                <button
                  type="button"
                  onClick={() => onApply(featuredRound)}
                  className="rounded-lg bg-[#F0B90B]/15 border border-[#F0B90B]/30 px-3 py-1 text-[11px] font-bold text-[#F0B90B] hover:bg-[#F0B90B]/25 transition-colors"
                >
                  MAX
                </button>
              </div>
              <div className="text-[11px] text-on-surface-variant">
                Share price ${formatUsd(featuredRound.lot_price)} · {lotSizeOf(featuredRound)} shares/lot · Min lot ${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.min_lots||1))))} · Fee ${formatUsd(Number(featuredRound.network_fee||0))}/lot
              </div>
            </div>

            <button
              type="button"
              onClick={() => onApply(featuredRound)}
              disabled={!kycVerified}
              className="w-full h-12 rounded-xl bg-gradient-to-b from-[#FFD87F] to-[#F0B90B] text-[#1a1200] text-[14px] font-bold disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.99] transition-all shadow-[0_8px_20px_-8px_rgba(240,185,11,0.5)]"
            >
              Apply with USDT
            </button>

            <div className="flex items-start gap-2 text-[11px] text-on-surface-variant">
              <span className="shrink-0 mt-0.5 text-[#F0B90B]">ℹ</span>
              Enter at least ${formatUsd(perLotPriceOf(featuredRound))} for 1 lot.
            </div>

            {/* Other active rounds if more than 1 */}
            {activeRounds.length > 1 && (
              <div className="space-y-2 border-t border-white/[0.08] pt-4">
                <div className="text-[11px] text-on-surface-variant font-semibold uppercase tracking-wide">Other Open Offerings</div>
                {activeRounds.filter(r => r.id !== featuredRound.id).slice(0, 3).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onApply(r)}
                    className="w-full flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0d0d0d] px-3.5 py-2.5 hover:border-[#F0B90B]/30 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CryptoIcon symbol={r.token_symbol} size="sm" />
                      <div className="text-left min-w-0">
                        <div className="text-[13px] font-semibold text-on-surface truncate">{r.token_name}</div>
                        <div className="text-[10px] text-on-surface-variant">${formatUsd(perLotPriceOf(r))} / lot</div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-[#F0B90B]">Apply →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111111] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#1d1f26] border border-white/[0.08] px-3 py-1 text-[10px] font-bold text-on-surface-variant">
                No Live Offering
              </span>
              <h2 className="mt-3 text-[18px] font-bold text-on-surface">Check the next IPO before it opens</h2>
              <p className="mt-1 text-[12px] text-on-surface-variant">Live subscriptions appear here as soon as a round opens.</p>
            </div>
            <button type="button" onClick={onViewUpcoming}
              className="shrink-0 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#F0B90B] px-5 text-[13px] font-bold text-[#1a1200] hover:brightness-105 active:scale-[0.99] transition-all">
              Browse Upcoming IPOs
            </button>
          </div>
        </section>
      )}

      {/* ── 2-column section: Holdings + Draw/Cashflow ── */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Holdings & P&L */}
        <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#111111] p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-bold text-on-surface">My IPO Shares &amp; Profit / Loss</h2>
              <p className="text-[12px] text-on-surface-variant mt-0.5">Allocations, draw status and realized gains in one view.</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all','profit','loss','pending'] as const).map((f) => (
                <button key={f} type="button" onClick={() => setHoldingFilter(f)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                    holdingFilter === f ? 'bg-[#F0B90B] text-[#1a1200]' : 'bg-[#1d1f26] border border-white/[0.08] text-on-surface-variant hover:text-on-surface'
                  }`}>
                  {f === 'all' ? 'All' : f === 'profit' ? 'Won' : f === 'loss' ? 'Not Won' : 'Draw Pending'}
                </button>
              ))}
            </div>
          </div>

          {holdingRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0a0a0a] px-6 py-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F0B90B]/10 text-[#F0B90B]">
                <Trophy className="h-5 w-5" />
              </div>
              <p className="mt-3 text-[13px] font-semibold text-on-surface">
                {tickets.length === 0 ? 'No IPO subscriptions yet' : 'No entries match this filter'}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant">
                {tickets.length === 0
                  ? 'Subscribe to a live offering to see your shares, draw status and P&L here.'
                  : 'Try another filter.'}
              </p>
              {tickets.length === 0 && (
                <button type="button" onClick={onViewActive}
                  className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[#F0B90B] px-5 text-[13px] font-bold text-[#1a1200] hover:brightness-105 transition-all">
                  Browse Live Offerings
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {holdingRows.map((t) => {
                const r = roundById.get(t.round_id);
                const isWin = t.result === 'WIN'; const isLoss = t.result === 'LOSS';
                const paid = Number(t.principal_paid || 0) + Number(t.fee_paid || 0);
                const payout = Number(t.payout_amount || 0);
                const pnlAmt = isWin ? payout - paid : isLoss ? (payout || Number(t.principal_paid||0)) - paid : 0;
                const pnlPct = paid > 0 && (isWin || isLoss) ? (pnlAmt / paid) * 100 : null;
                const sym = t.token_symbol || r?.token_symbol || '?';
                const drawDate = r?.draw_date || t.draw_date || '';
                return (
                  <div key={t.id} className={`rounded-xl border bg-[#0d0d0d] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#111111] transition-colors ${isWin ? 'border-[#3FE397]/20' : isLoss ? 'border-[#F6465D]/20' : 'border-[#F0B90B]/15'}`}>
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <CryptoIcon symbol={sym} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13px] font-bold text-on-surface truncate">{t.token_name || r?.token_name || sym}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#1d1f26] text-on-surface-variant text-[10px] font-semibold">{sym}</span>
                          {isWin && <span className="px-2 py-0.5 rounded-full bg-[#3FE397]/15 text-[#3FE397] text-[10px] font-bold">✓ Allotted</span>}
                          {isLoss && <span className="px-2 py-0.5 rounded-full bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold">✗ Refunded</span>}
                          {!isWin && !isLoss && (
                            <span className="px-2 py-0.5 rounded-full bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B] animate-pulse" />
                              Draw: {formatShortDate(drawDate)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-on-surface-variant mt-0.5">
                          {t.lots_count} lot{Number(t.lots_count)>1?'s':''} · Paid ${formatUsd(paid)}
                          {isLoss && payout > 0 && ` · Refunded $${formatUsd(payout)}`}
                          {!isWin && !isLoss && daysUntilDraw !== null && r?.id === t.round_id && ` · In ${daysUntilDraw}d`}
                        </div>
                      </div>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      {(isWin || isLoss) && pnlPct !== null ? (
                        <>
                          <div className={`text-[13px] font-bold font-mono-tabular ${pnlColor(pnlAmt)}`}>{pnlAmt >= 0 ? '+' : ''}{formatUsd(pnlAmt)} ({pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(1)}%)</div>
                          <div className="text-[11px] text-on-surface-variant">{isWin ? `Value: $${formatUsd(payout)}` : `Refund: $${formatUsd(payout || Number(t.principal_paid||0))}`}</div>
                        </>
                      ) : (
                        <>
                          <div className="text-[13px] font-bold font-mono-tabular text-[#F0B90B]">${formatUsd(Number(t.principal_paid||0))} Locked</div>
                          <div className="text-[11px] text-on-surface-variant">Awaiting Draw</div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Draw + Allotments + Cashflow */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* Next Draw */}
          <div className="relative overflow-hidden rounded-2xl border border-[#F0B90B]/20 bg-gradient-to-br from-[#1a1200] to-[#111111] p-5">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#F0B90B]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-[#F0B90B]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B] animate-pulse" />
              Next Draw
            </span>
            {nextPendingRound ? (
              <>
                <div className="mt-3 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CryptoIcon symbol={nextPendingRound.token_symbol} size="md" />
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-on-surface truncate">{nextPendingRound.token_name}</div>
                      <div className="text-[11px] text-on-surface-variant">{nextPending!.lots_count} lot{Number(nextPending!.lots_count)>1?'s':''} applied</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[18px] font-bold font-mono-tabular text-on-surface">${formatUsd(Number(nextPending!.principal_paid||0))}</div>
                    <div className="text-[10px] text-on-surface-variant">committed</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#111111]/80 px-3.5 py-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Calendar className="w-4 h-4 text-[#F0B90B] shrink-0" />
                    <div>
                      <div className="text-[10px] text-on-surface-variant uppercase tracking-wide">Draw date</div>
                      <div className="text-[13px] font-semibold text-on-surface">{formatShortDate(nextPendingRound.draw_date)}</div>
                    </div>
                  </div>
                  {daysUntilDraw !== null && (
                    <span className="shrink-0 rounded-lg bg-[#F0B90B]/15 px-2.5 py-1 text-[11px] font-bold text-[#F0B90B] font-mono-tabular">
                      {daysUntilDraw === 0 ? 'Today' : `In ${daysUntilDraw}d`}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="mt-3 rounded-xl border border-dashed border-white/[0.1] bg-[#0a0a0a]/80 px-4 py-6 text-center">
                <p className="text-[13px] font-semibold text-on-surface">No pending draws</p>
                <p className="mt-1 text-[12px] text-on-surface-variant">Your applied lots settle here after the draw.</p>
                <button type="button" onClick={onViewUpcoming} className="mt-2 text-[11px] font-semibold text-[#F0B90B] hover:underline">View upcoming IPOs →</button>
              </div>
            )}
          </div>

          {/* Allotments & Refunds */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111111] p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-on-surface">Allotments &amp; Refunds</h2>
              <span className="px-2.5 py-1 rounded-full bg-[#3FE397]/10 border border-[#3FE397]/20 text-[#3FE397] text-[10px] font-bold">Live Sync</span>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0d0d] border border-white/[0.06] px-3.5 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#3FE397]/15 text-[#3FE397] shrink-0"><Trophy className="w-4 h-4" /></span>
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-on-surface">Allocated Shares Won</div>
                  <div className="text-[11px] text-on-surface-variant truncate">{wonTickets.length > 0 ? wonTickets.map(t => `${t.token_symbol} (${t.lots_count} lot${Number(t.lots_count)>1?'s':''})`).join(' · ') : 'No allotments yet'}</div>
                </div>
              </div>
              <span className="text-[14px] font-bold text-[#3FE397] shrink-0">{wonTickets.length}</span>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0d0d] border border-white/[0.06] px-3.5 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1d1f26] text-[#F0B90B] shrink-0"><Undo2 className="w-4 h-4" /></span>
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-on-surface">Auto-Refund Credited</div>
                  <div className="text-[11px] text-on-surface-variant truncate">{lostTickets.length > 0 ? lostTickets.map(t => `${t.token_symbol} · ${formatShortDate(roundById.get(t.round_id)?.draw_date||'')}`).join(' · ') : 'No refunds yet'}</div>
                </div>
              </div>
              <span className={`text-[14px] font-bold shrink-0 ${totalRefunded > 0 ? 'text-[#F0B90B]' : 'text-on-surface-variant'}`}>{totalRefunded > 0 ? `+$${formatUsd(totalRefunded)}` : '—'}</span>
            </div>
          </div>

          {/* Financial Cashflow */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111111] p-5 flex flex-col gap-3">
            <h2 className="text-[14px] font-bold text-on-surface">Financial Cashflow</h2>
            <div className="space-y-2 text-[12px]">
              {[
                { label: 'Total Applied Across IPOs', val: `$${formatUsd(totalInvested)}`, cls: 'text-on-surface' },
                { label: 'Confirmed Share Allocations', val: `$${formatUsd(confirmedAlloc)}`, cls: 'text-on-surface' },
                { label: 'Refunded (Unallocated Lots)', val: totalRefunded > 0 ? `+$${formatUsd(totalRefunded)}` : '—', cls: totalRefunded > 0 ? 'text-[#F0B90B]' : 'text-on-surface-variant' },
                { label: 'Locked in Pending Draw', val: totalLocked > 0 ? `$${formatUsd(totalLocked)}` : '—', cls: 'text-on-surface' },
                { label: 'Realized Gains (Won IPOs)', val: realizedGain !== 0 ? `${realizedGain>0?'+':''}$${formatUsd(realizedGain)}` : '—', cls: pnlColor(realizedGain) },
                { label: 'Unrealized P&L (Open Lots)', val: unrealizedPnl !== 0 ? `${unrealizedPnl>0?'+':''}$${formatUsd(unrealizedPnl)}` : '—', cls: pnlColor(unrealizedPnl) },
              ].map(({ label, val, cls }) => (
                <div key={label} className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">{label}</span>
                  <span className={`font-medium font-mono-tabular ${cls}`}>{val} USDT</span>
                </div>
              ))}
              <div className="mt-1 flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0d0d0d] px-3.5 py-3">
                <span className="text-[13px] font-bold text-on-surface">Total Net P/L</span>
                <span className={`text-[18px] font-bold font-mono-tabular ${pnlColor(netPnl)}`}>{netPnl >= 0 ? '+' : ''}{formatUsd(netPnl)}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Upcoming launches ── */}
      {upcomingRounds.length > 0 && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#111111] p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-on-surface">Coming Soon</h2>
              <p className="text-[12px] text-on-surface-variant mt-0.5">Verified offerings preparing to launch.</p>
            </div>
            <button type="button" onClick={onViewUpcoming} className="text-[11px] font-semibold text-[#F0B90B] hover:underline shrink-0">View all →</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {upcomingRounds.slice(0, 3).map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0d0d0d] px-3.5 py-3">
                <CryptoIcon symbol={r.token_symbol} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-bold text-on-surface truncate">{r.token_name}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#1d1f26] text-[#F0B90B] text-[10px] font-bold shrink-0">{r.token_symbol}</span>
                  </div>
                  <div className="text-[11px] text-on-surface-variant mt-0.5">Draw {formatShortDate(r.draw_date)} · ${formatUsd(perLotPriceOf(r))} / lot</div>
                </div>
                <span className="shrink-0 rounded-full bg-[#F0B90B]/15 px-2 py-0.5 text-[10px] font-bold text-[#F0B90B]">Soon</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Ledger ── */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#111111] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-on-surface">IPO Buy, Allocation &amp; Refund History</h2>
            <p className="text-[12px] text-on-surface-variant mt-0.5">Complete financial activity log for all IPO subscriptions and refunds.</p>
          </div>
          <button type="button" onClick={onViewBids} className="text-[11px] font-semibold text-[#F0B90B] hover:underline shrink-0">View all bids →</button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#111111] text-[10px] uppercase tracking-wider text-on-surface-variant">
                {['Date','Type','IPO Share','Lots / Qty','Lot Price','Total (USDT)','P&L / Status'].map((h, i) => (
                  <th key={h} className={`px-4 py-3 font-semibold ${i === 6 ? 'text-right' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-[12px]">
              {ledgerRows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-on-surface-variant">No IPO activity yet.</td></tr>
              ) : ledgerRows.map((t) => {
                const r = roundById.get(t.round_id);
                const isWin = t.result === 'WIN'; const isLoss = t.result === 'LOSS';
                const paid = Number(t.principal_paid || 0) + Number(t.fee_paid || 0);
                const payout = Number(t.payout_amount || 0);
                const pnlAmt = isWin ? payout - paid : 0;
                const sym = t.token_symbol || r?.token_symbol || '?';
                return (
                  <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-3.5 text-on-surface-variant whitespace-nowrap">{formatShortDate(t.created_at)}</td>
                    <td className="px-4 py-3.5">
                      {isLoss ? <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold">Refund</span>
                      : isWin ? <span className="px-2 py-0.5 rounded bg-[#3FE397]/15 text-[#3FE397] text-[10px] font-bold">Allotted</span>
                      : <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold">Buy (IPO)</span>}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-on-surface">{t.token_name || r?.token_name || sym} ({sym})</td>
                    <td className="px-4 py-3.5 font-mono-tabular text-on-surface whitespace-nowrap">{t.lots_count} Lot{Number(t.lots_count)>1?'s':''} ({Number(t.lots_count) * Number(t.tokens_per_lot||0)} {sym})</td>
                    <td className="px-4 py-3.5 font-mono-tabular text-on-surface whitespace-nowrap">${formatUsd(r?.lot_price || 0)}</td>
                    <td className="px-4 py-3.5 font-mono-tabular whitespace-nowrap">
                      {isLoss ? <span className="text-[#F0B90B] font-medium">+${formatUsd(payout || Number(t.principal_paid||0))}</span>
                      : <span className="text-on-surface">${formatUsd(paid)}</span>}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular whitespace-nowrap">
                      {isWin ? <span className={`font-semibold ${pnlColor(pnlAmt)}`}>{pnlAmt>=0?'+':''}{formatUsd(pnlAmt)} P&amp;L</span>
                      : isLoss ? <span className="text-[#3FE397] font-medium">Credited</span>
                      : <span className="text-[#F0B90B] font-medium">Draw {formatShortDate(r?.draw_date||'')}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export const PresaleView: React.FC<PresaleViewProps> = ({ user, markets = [], onRefresh, onNavigate }) => {
  const [rounds, setRounds] = useState<PresaleRound[]>([]);
  const [tickets, setTickets] = useState<PresaleTicket[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [tab, setTab] = useState<TabKey>('DASHBOARD');
  const [detailRound, setDetailRound] = useState<PresaleRound | null>(null);
  const [watchlistIds, setWatchlistIds] = useState<Record<string, boolean>>({});
  const [applyRequest, setApplyRequest] = useState<{ round: PresaleRound; initialLots?: number } | null>(null);

  const loadPresale = async () => {
    const res = await apiFetch<{ rounds: PresaleRound[]; tickets: PresaleTicket[] }>('/api/presale/rounds');
    setRounds(res.rounds);
    setTickets(res.tickets);
  };

  useEffect(() => {
    loadPresale().catch(() => {});
  }, []);

  const handleBuyLots = async (
    round: PresaleRound,
    lotsCount: number,
    idempotencyKey?: string
  ): Promise<ConfirmReceipt | null> => {
    setNotice(null);
    setBusyId(round.id);
    const lots = Math.max(1, Math.floor(lotsCount));
    const lotSize = lotSizeOf(round);
    const feePerLot = Number(round.network_fee || 0);
    try {
      const res = await apiFetch<{ ticket?: PresaleTicket; tickets?: PresaleTicket[] }>('/api/presale/buy', {
        method: 'POST',
        body: JSON.stringify({ round_id: round.id, lots_count: lots, idempotency_key: idempotencyKey || undefined }),
      });
      setNotice({
        type: 'ok',
        text: `Applied for ${lots} lot${lots === 1 ? '' : 's'} of ${round.token_symbol} ($${formatUsd(lots * lotSize * round.lot_price)} lot value + $${formatUsd(lots * feePerLot)} network fee).`,
      });
      await Promise.all([loadPresale(), onRefresh()]);
      return {
        ticketId: res?.ticket?.id,
        createdAt: res?.ticket?.created_at,
      };
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
      return null;
    } finally {
      setBusyId(null);
    }
  };

  const isUpcomingRound = (status: string) => status.toUpperCase() === 'UPCOMING';
  const isOpenRound = (status: string) => status.toUpperCase() === 'OPEN';

  const activeRounds = useMemo(() => rounds.filter((r) => isOpenRound(r.status)), [rounds]);
  const upcomingRounds = useMemo(
    () => rounds.filter((r) => isUpcomingRound(r.status) || (!isOpenRound(r.status) && !isEndedStatus(r.status))),
    [rounds]
  );
  const endedRounds = useMemo(() => rounds.filter((r) => isEndedStatus(r.status)), [rounds]);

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
  const roiPct = useMemo(() => {
    const settled = tickets.filter((t) => t.result === 'WIN' || t.result === 'LOSS');
    const principal = settled.reduce((s, t) => s + Number(t.principal_paid || 0), 0);
    const returned = settled.reduce((s, t) => s + Number(t.payout_amount || 0), 0);
    if (principal <= 0) return null;
    return ((returned - principal) / principal) * 100;
  }, [tickets]);
  const totalRaised = useMemo(
    () => rounds.reduce((s, r) => s + Number(r.sold_lots || 0) * perLotPriceOf(r), 0),
    [rounds]
  );

  const kycVerified = (user.kyc_status || '').toUpperCase() === 'VERIFIED';

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'DASHBOARD', label: 'Overview' },
    { key: 'ACTIVE', label: 'Live Offerings', count: activeRounds.length },
    { key: 'UPCOMING', label: 'Upcoming', count: upcomingRounds.length },
    { key: 'LOTS', label: 'Draw & Results', count: totalLotsHeld },
    { key: 'ENDED', label: 'Past Listings', count: endedRounds.length },
  ];

  const headerMeta: Record<TabKey, { crumb: string; title: React.ReactNode; desc: string }> = {
    DASHBOARD: {
      crumb: 'Overview',
      title: <>IPO Financial <span className="text-primary">Overview</span></>,
      desc: 'Complete summary of your IPO buys, sells, profit & loss, draw dates, allocations, and refunds.',
    },
    ACTIVE: {
      crumb: 'Live Offerings',
      title: <>Live <span className="text-primary">Offerings</span></>,
      desc: 'Subscribe to open IPO offerings directly with your USDT Main Balance.',
    },
    UPCOMING: {
      crumb: 'Upcoming',
      title: <>Upcoming <span className="text-primary">IPOs</span></>,
      desc: 'Preview verified offerings preparing to launch and set alerts before subscriptions open.',
    },
    LOTS: {
      crumb: 'Draw & Results',
      title: <>IPO Allocation <span className="text-primary">Draw</span></>,
      desc: 'Check lottery draw results, winning ticket numbers, and instant USDT refunds for unallocated lots.',
    },
    ENDED: {
      crumb: 'Past Listings',
      title: <>Past IPO <span className="text-primary">Listings</span></>,
      desc: 'Track historical launch performance, post-listing ROI, and trade listed shares on Spot.',
    },
    CALENDAR: {
      crumb: 'Calendar',
      title: <>IPO <span className="text-primary">Calendar</span></>,
      desc: 'Key subscription, draw and listing dates for every IPO.',
    },
    BIDS: {
      crumb: 'My Bids',
      title: <>My <span className="text-primary">Bids</span></>,
      desc: 'All your IPO applications and their live status.',
    },
  };
  const head = headerMeta[tab];

  const emptyFor = (key: TabKey): string =>
    key === 'ACTIVE'
      ? 'No live IPO offerings right now. New lot offerings will appear here once launched.'
      : key === 'UPCOMING'
        ? 'No upcoming IPOs scheduled right now.'
        : 'No ended IPOs yet.';

  const renderRoundList = (list: PresaleRound[], emptyKey: TabKey) =>
    list.length === 0 ? (
      <EmptyCard text={emptyFor(emptyKey)} />
    ) : (
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {list.map((r) => (
          <IpoCard
            key={r.id}
            round={r}
            onApply={(round) => setApplyRequest({ round })}
            mySummary={mySummaryByRound.get(r.id) || null}
          />
        ))}
      </div>
    );

  return (
<div className="w-full pb-10 space-y-4 sm:space-y-5">
      {/* ── Page banner ── */}
      <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-r from-[#1a1507] via-[#0d0d0d] to-[#0d0d0d] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="absolute -right-16 -top-16 h-40 w-40 rounded-full bg-[#F0B90B]/10 blur-3xl" />
        <div className="relative flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0B90B]/15 text-[#F0B90B]">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-bold text-on-surface">IPO Presale</div>
            <div className="text-[11px] text-on-surface-variant">Lot-based lottery allocations · instant refunds for unallocated lots</div>
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
          <span className="rounded-full bg-[#3FE397]/15 px-2.5 py-1 font-bold text-[#3FE397]">{activeRounds.length} Live</span>
          <span className="rounded-full bg-[#F0B90B]/15 px-2.5 py-1 font-bold text-[#F0B90B]">{upcomingRounds.length} Upcoming</span>
          <span className="rounded-full bg-white/[0.05] px-2.5 py-1 text-on-surface-variant">{endedRounds.length} Past</span>
        </div>
      </div>

      {/* ── Page header: breadcrumb · title · tabs · KPI cards ── */}
      <div className="space-y-3">
        {/* Row 1: breadcrumb */}
        <div className="flex items-center gap-1.5 text-[11px] text-on-surface-variant">
          <svg xmlns="http://www.w3.org/2000/svg" className="inline-block w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          <span>Investment</span>
          <span className="text-on-surface-variant/50">›</span>
          <span>IPO Shares</span>
          <span className="text-on-surface-variant/50">›</span>
          <span className="text-primary font-semibold">{head.crumb}</span>
        </div>

        {/* Row 2: title + tabs (same row on lg) */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div>
            <h1 className="text-[26px] leading-[32px] font-bold tracking-tight text-on-surface">{head.title}</h1>
            <p className="text-[12px] text-on-surface-variant mt-0.5">{head.desc}</p>
          </div>

          {/* Tab switcher */}
          <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#0d0d0d] border border-white/[0.08] overflow-x-auto no-scrollbar shrink-0 max-w-full">
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`shrink-0 px-3.5 py-2 rounded-xl text-[12px] font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
                    active
                      ? 'bg-gradient-to-b from-[#FFD87F] to-[#F0B90B] text-[#1a1200] shadow-[0_8px_20px_-12px_rgba(240,185,11,0.9)]'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-white/[0.04]'
                  }`}
                >
                  {t.label}
                  {typeof t.count === 'number' && (
                    <span className={`inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                      active ? 'bg-[#1a1200]/15 text-[#1a1200]' : 'bg-[#262626] text-on-surface-variant'
                    }`}>
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Row 3: 4 KPI cards — only shown on DASHBOARD tab */}
        {tab === 'DASHBOARD' && (() => {
          const wi = tickets.filter((t) => t.result === 'WIN');
          const li = tickets.filter((t) => t.result === 'LOSS');
          const pi = tickets.filter((t) => t.result === 'PENDING');
          const invested  = tickets.reduce((s, t) => s + Number(t.principal_paid||0) + Number(t.fee_paid||0), 0);
          const allocated = wi.reduce((s, t) => s + Number(t.payout_amount||0), 0);
          const refunded  = li.reduce((s, t) => s + Number(t.payout_amount||t.principal_paid||0), 0);
          const locked    = pi.reduce((s, t) => s + Number(t.principal_paid||0), 0);
          const netPnl    = allocated + refunded - invested;
          const holdPct   = invested > 0 ? ((allocated - invested) / invested) * 100 : null;
          const pnlPos    = netPnl >= 0;
          return (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {/* Total Invested */}
              <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#171717] to-[#0d0d0d] p-4 flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F0B90B]/15 text-[#F0B90B]">
                  <ShoppingBag className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-on-surface-variant">Total Invested</div>
                  <div className="mt-0.5 text-[19px] leading-[24px] font-bold font-mono-tabular text-on-surface">
                    ${formatUsd(invested)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-on-surface-variant">
                    across {tickets.length} subscription{tickets.length === 1 ? '' : 's'}
                  </div>
                </div>
              </div>
              {/* Holdings Value */}
              <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#101b15] to-[#0d0d0d] p-4 flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3FE397]/15 text-[#3FE397]">
                  <Wallet className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-on-surface-variant">Holdings Value</div>
                  <div className="mt-0.5 text-[19px] leading-[24px] font-bold font-mono-tabular text-on-surface">
                    ${formatUsd(allocated)}
                    {holdPct !== null && (
                      <span className={`ml-1.5 text-[12px] font-semibold ${holdPct >= 0 ? 'text-[#3FE397]' : 'text-[#F6465D]'}`}>
                        ({holdPct >= 0 ? '+' : ''}{holdPct.toFixed(1)}%)
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-on-surface-variant">Allocated share value</div>
                </div>
              </div>
              {/* Net P&L */}
              <div className={`relative overflow-hidden rounded-2xl border p-4 flex items-start gap-3 ${pnlPos ? 'border-[#3FE397]/20 bg-gradient-to-br from-[#0f1a15] to-[#0d0d0d]' : 'border-[#F6465D]/20 bg-gradient-to-br from-[#1b1113] to-[#0d0d0d]'}`}>
                <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${pnlPos ? 'bg-[#3FE397]/15 text-[#3FE397]' : 'bg-[#F6465D]/15 text-[#F6465D]'}`}>
                  {pnlPos ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-on-surface-variant">Net Profit / Loss</div>
                  <div className={`mt-0.5 text-[19px] leading-[24px] font-bold font-mono-tabular ${pnlPos ? 'text-[#3FE397]' : 'text-[#F6465D]'}`}>
                    {pnlPos ? '+' : ''}{formatUsd(netPnl)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-on-surface-variant">Realized + open positions</div>
                </div>
              </div>
              {/* Refund / Pending */}
              <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#171717] to-[#0d0d0d] p-4 flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1d1f26] text-[#F0B90B]">
                  <RefreshCcw className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-on-surface-variant">Refunded / Pending</div>
                  <div className="mt-0.5 text-[19px] leading-[24px] font-bold font-mono-tabular text-on-surface">
                    {refunded > 0 ? `$${formatUsd(refunded)}` : '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-on-surface-variant">
                    {refunded > 0 ? 'Refunded' : 'No refunds'}
                    {locked > 0 && ` · $${formatUsd(locked)} locked`}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}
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

      {/* ================= OVERVIEW / DASHBOARD ================= */}
      {tab === 'DASHBOARD' && (() => {
        const roundById = new Map(rounds.map((r) => [r.id, r]));
        const wonTickets   = tickets.filter((t) => t.result === 'WIN');
        const lostTickets  = tickets.filter((t) => t.result === 'LOSS');
        const pendingTickets = tickets.filter((t) => t.result === 'PENDING');

        const totalInvested  = tickets.reduce((s, t) => s + Number(t.principal_paid || 0) + Number(t.fee_paid || 0), 0);
        const totalAllocated = wonTickets.reduce((s, t) => s + Number(t.payout_amount || 0), 0);
        const totalRefunded  = lostTickets.reduce((s, t) => s + Number(t.payout_amount || t.principal_paid || 0), 0);
        const totalLocked    = pendingTickets.reduce((s, t) => s + Number(t.principal_paid || 0), 0);
        const netPnl         = totalAllocated + totalRefunded - totalInvested;
        const holdingsValue  = totalAllocated;

        const nextPending = [...pendingTickets].sort((a, b) => {
          const ra = roundById.get(a.round_id), rb = roundById.get(b.round_id);
          return Date.parse(ra?.draw_date || '') - Date.parse(rb?.draw_date || '');
        })[0] || null;
        const nextPendingRound = nextPending ? (roundById.get(nextPending.round_id) ?? null) : null;
        const daysUntilDraw = nextPendingRound
          ? Math.max(0, Math.ceil((Date.parse(nextPendingRound.draw_date) - Date.now()) / 86400000))
          : null;

        return <IpoDashboard
          tickets={tickets}
          rounds={rounds}
          roundById={roundById}
          wonTickets={wonTickets}
          lostTickets={lostTickets}
          pendingTickets={pendingTickets}
          totalInvested={totalInvested}
          totalAllocated={totalAllocated}
          totalRefunded={totalRefunded}
          totalLocked={totalLocked}
          netPnl={netPnl}
          holdingsValue={holdingsValue}
          nextPending={nextPending}
          nextPendingRound={nextPendingRound}
          daysUntilDraw={daysUntilDraw}
          onViewBids={() => setTab('BIDS')}
          onViewUpcoming={() => setTab('UPCOMING')}
          onViewActive={() => setTab('ACTIVE')}
          onApply={(r, lots) => setApplyRequest({ round: r, initialLots: lots })}
          balance={Number(user.main_balance || 0)}
          kycVerified={kycVerified}
        />;
      })()}

      {/* ================= CALENDAR tab removed ================= */}

      {/* ================= MY BIDS ================= */}
      {tab === 'BIDS' && (
        <MyBidsView
          tickets={tickets}
          rounds={rounds}
          onViewAllotment={() => setTab('LOTS')}
          onSelectRound={(r) => setDetailRound(r)}
          onBrowseActive={() => setTab('ACTIVE')}
        />
      )}

      {/* ================= ACTIVE / LIVE OFFERINGS ================= */}
      {tab === 'ACTIVE' && (
        <>
          <div className="lg:hidden">
            <MobileIpoList
              rounds={[...activeRounds, ...upcomingRounds, ...endedRounds]}
              initialFilter="open"
              onApply={(r) => setApplyRequest({ round: r })}
            />
          </div>
          <div className="hidden lg:block">
            <IpoSharesBoard
              rounds={[...activeRounds, ...upcomingRounds, ...endedRounds]}
              tickets={tickets}
              balance={Number(user.main_balance || 0)}
              onApply={(r, lots) => setApplyRequest({ round: r, initialLots: lots })}
              onSelectRound={(r) => setDetailRound(r)}
              onViewBids={() => setTab('BIDS')}
            />
          </div>
        </>
      )}

      {/* ================= UPCOMING ================= */}
      {tab === 'UPCOMING' && (
        <>
          <div className="lg:hidden">
            <MobileIpoList
              rounds={[...activeRounds, ...upcomingRounds, ...endedRounds]}
              initialFilter="upcoming"
              onApply={(r) => setApplyRequest({ round: r })}
            />
          </div>
          <div className="hidden lg:block">
            <DesktopUpcomingIpos upcomingRounds={upcomingRounds} onBrowseLive={() => setTab('ACTIVE')} />
          </div>
        </>
      )}
      {/* ================= ENDED ================= */}
      {tab === 'ENDED' && (
        <>
          <div className="lg:hidden space-y-4">
            {endedRounds.length === 0 ? (
              <EmptyCard text={emptyFor('ENDED')} />
            ) : (
              <TrackRecordTable rounds={endedRounds} summaryByRound={mySummaryByRound} />
            )}
          </div>
          <div className="hidden lg:block">
            <DesktopPastIpoListings
              endedRounds={endedRounds}
              markets={markets}
              onTrade={() => onNavigate?.('spot')}
            />
          </div>
        </>
      )}

      {/* ================= MY LOTS / ALLOCATION ================= */}
      {tab === 'LOTS' && (
        <>
          <div className="lg:hidden">
            <AllocationStatusView
              tickets={tickets}
              rounds={rounds}
              accountId={user.uid || user.id}
              onSelectRound={(r) => setDetailRound(r)}
              onBrowseActive={() => setTab('ACTIVE')}
              onRefresh={async () => {
                await loadPresale().catch(() => {});
                await onRefresh().catch(() => {});
              }}
            />
          </div>
          <div className="hidden lg:block">
            <DesktopIpoAllocationDraw tickets={tickets} rounds={rounds} onViewAll={(t) => setTab(t)} />
          </div>
        </>
      )}

      {/* IPO Detail modal */}
      {detailRound && (
        <IpoDetailModal
          round={detailRound}
          saved={Boolean(watchlistIds[detailRound.id])}
          onToggleSave={() =>
            setWatchlistIds((prev) => ({ ...prev, [detailRound.id]: !prev[detailRound.id] }))
          }
          onClose={() => setDetailRound(null)}
          onApply={(round, lots) => {
            setDetailRound(null);
            setApplyRequest({ round, initialLots: lots });
          }}
        />
      )}

      {/* Lot application modal */}
      {applyRequest && (
        <LotApplyModal
          round={applyRequest.round}
          initialLots={applyRequest.initialLots}
          balance={Number(user.main_balance || 0)}
          accountId={user.uid || user.id}
          busy={busyId === applyRequest.round.id}
          onClose={() => setApplyRequest(null)}
          onTrackAllotment={() => {
            setApplyRequest(null);
            setTab('LOTS');
          }}
          onBackToOverview={() => {
            setApplyRequest(null);
            setTab('DASHBOARD');
          }}
          onConfirm={handleBuyLots}
        />
      )}
    </div>
  );
};
