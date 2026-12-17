import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type { PresaleRound, PresaleTicket, UserProfile } from '../types';
import { CryptoIcon } from './CryptoIcon';

interface PresaleViewProps {
  user: UserProfile;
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
  const ended = isEndedStatus(r.status);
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

      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#F0B90B]/20 bg-gradient-to-r from-[#F0B90B]/[0.10] via-[#F0B90B]/[0.04] to-transparent px-3.5 py-3">
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex w-9 h-9 rounded-full bg-[#F0B90B]/15 border border-[#F0B90B]/25 items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[19px] text-[#F0B90B]">savings</span>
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
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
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
                <span className="material-symbols-outlined text-[28px]">check_circle</span>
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
                    <span className="material-symbols-outlined text-[13px]">content_copy</span>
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
                  <span className="material-symbols-outlined mt-0.5 shrink-0 text-[18px] text-[#3FE397]">check_circle</span>
                  <div>
                    <div className="font-semibold text-on-surface">Exchange Bid Registered</div>
                    <div className="text-[11px] text-on-surface-variant">Confirmed on exchange order book</div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined mt-0.5 shrink-0 text-[18px] text-[#3FE397]">lock</span>
                  <div>
                    <div className="font-semibold text-on-surface">USDT Escrowed for Bid</div>
                    <div className="text-[11px] text-on-surface-variant font-mono-tabular">
                      {formatUsd(totalCost)} USDT held until allotment
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="material-symbols-outlined mt-0.5 shrink-0 text-[18px] text-[#F0B90B]">schedule</span>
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
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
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
              <span className="material-symbols-outlined mt-px shrink-0 text-[14px] leading-none">error</span>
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
            <span className="material-symbols-outlined text-[20px]">check_circle</span>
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
            <span className="material-symbols-outlined text-[20px]">close</span>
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
              <span className="material-symbols-outlined text-[18px]">account_balance_wallet</span>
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
              <span className="material-symbols-outlined text-[16px]">remove</span>
            </button>
            <span className="min-w-[2ch] text-center text-[14px] font-bold text-on-surface font-mono-tabular">{lots}</span>
            <button
              type="button"
              aria-label="Increase lots"
              disabled={lots >= maxAllowed}
              onClick={() => applyLots(lots + 1)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626] disabled:opacity-30"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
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
            <span className="material-symbols-outlined mt-px shrink-0 text-[14px] leading-none">error</span>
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
          <span className="material-symbols-outlined text-[20px]">how_to_vote</span>
          {busy ? 'Submitting…' : `Subscribe ${formatUsd(totalCost)} USDT`}
        </button>
        <p className="mt-2.5 flex items-start justify-center gap-1.5 text-center text-[11px] text-on-surface-variant">
          <span className="material-symbols-outlined mt-px shrink-0 text-[14px] text-primary">info</span>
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
                    <span className="material-symbols-outlined text-[15px] w-[15px] text-center shrink-0 overflow-hidden">
                      {done ? 'check_circle' : s.icon}
                    </span>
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
              <span className="material-symbols-outlined text-[12px]">{kycVerified ? 'verified_user' : 'pending'}</span>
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
            <span className="material-symbols-outlined text-[18px]">lock</span>
            {upcoming ? `Opens ${formatShortDate(r.draw_date)}` : ended ? 'Offering Ended' : 'Apply with USDT'}
          </button>
          <div className="flex items-start gap-2 text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px] text-[#F0B90B] shrink-0">info</span>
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
        <span className="material-symbols-outlined text-[17px] text-[#F0B90B]">notifications_active</span>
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
            <span className="material-symbols-outlined text-[12px]">verified_user</span>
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
          <span className="material-symbols-outlined text-[16px] text-[#F0B90B] shrink-0">info</span>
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
      <span className="material-symbols-outlined text-[14px]">schedule</span>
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

const DesktopIpoSharesBoard: React.FC<{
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
      {/* Hero heading */}
      <section className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[12px] text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px]">home</span>
            <span>Investment</span>
            <span>&gt;</span>
            <span className="text-[#F0B90B]">IPO Shares</span>
          </div>
          <h1 className="text-[30px] leading-[38px] font-bold tracking-tight text-on-surface">
            IPO <span className="text-[#F0B90B]">Shares</span>
          </h1>
          <p className="text-[13px] leading-[18px] text-on-surface-variant">
            {openRounds.length} active offering{openRounds.length === 1 ? ' is' : 's are'} live. Pick any card below to
            inspect details and subscribe without scrolling.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] px-4 py-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F0B90B] text-[#1a1200]">
            <span className="material-symbols-outlined text-[22px]">rocket_launch</span>
          </span>
          <div>
            <div className="text-[10px] uppercase tracking-[0.12em] text-on-surface-variant">Live Launchpad</div>
            <div className="text-[15px] leading-[20px] font-bold text-[#F0B90B]">
              {openRounds.length} Offering{openRounds.length === 1 ? '' : 's'} Open Now
            </div>
          </div>
        </div>
      </section>

      {/* Offering selector cards */}
      <section aria-label="Select an IPO offering" className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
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
              className={`flex flex-col gap-3 rounded-xl p-4 text-left transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F0B90B] ${
                isSel
                  ? 'border-2 border-[#F0B90B] bg-[#171717]'
                  : 'border border-[#262626] bg-[#0d0d0d] hover:border-[#4A4D55]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CryptoIcon symbol={r.token_symbol} size="md" />
                  <div className="min-w-0">
                    <h2 className="truncate text-[14px] leading-[19px] font-bold text-on-surface">{r.token_name}</h2>
                    <span className="text-[10px] leading-[13px] text-on-surface-variant">
                      {r.token_symbol} • Token Launch
                    </span>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    isSel
                      ? 'bg-[#F0B90B] text-[#1a1200]'
                      : rPct >= 80
                        ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                        : 'bg-[#3FE397]/15 text-[#3FE397]'
                  }`}
                >
                  {isSel ? 'Selected' : `${rPct.toFixed(0)}% Filled`}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-2 font-mono-tabular">
                <div>
                  <div className="text-[10px] leading-[13px] text-on-surface-variant">Share Price</div>
                  <div className="text-[13px] font-semibold text-on-surface">${formatUsd(r.lot_price)}</div>
                </div>
                <div>
                  <div className="text-[10px] leading-[13px] text-on-surface-variant">1 Lot ({formatUsd(lotSizeOf(r), 0)})</div>
                  <div className="text-[13px] font-semibold text-[#F0B90B]">${formatUsd(rPerLot)}</div>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] leading-[13px]">
                  <span className="text-[#3FE397]">{rPct.toFixed(0)}% Filled</span>
                  <span className="text-on-surface-variant">Ends {formatShortDate(r.end_at || r.draw_date)}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]">
                  <div className="h-full rounded-full bg-[#F0B90B]" style={{ width: `${Math.max(2, rPct)}%` }} />
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* KPI row for the selected offering */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="flex items-center gap-3.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
              <span className="material-symbols-outlined text-[20px]">{k.icon}</span>
            </span>
            <div className="min-w-0">
              <span className="block text-[10px] leading-[13px] text-on-surface-variant">{k.label}</span>
              <div className="truncate text-[18px] leading-[24px] font-bold text-on-surface font-mono-tabular">
                {k.value}{' '}
                {k.unit && <span className="text-[10px] font-medium text-on-surface-variant">{k.unit}</span>}
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* Overview + Subscribe */}
      <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: offering overview */}
        <div className="flex flex-col gap-5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 lg:col-span-7">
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

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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
                    <span className="text-on-surface-variant">{row.label}</span>
                    <span className={`font-medium ${row.accent ? 'text-[#3FE397]' : 'text-on-surface'}`}>{row.value}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[#262626] bg-[#111111] p-4">
              <div className="text-[12px] font-bold text-on-surface">Launch Timeline</div>
              <div className="space-y-2 text-[11px]">
                {timeline.map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2">
                    <span className={`flex items-center gap-2 ${row.tone}`}>
                      <span className={`h-2 w-2 rounded-full ${row.dot}`} />
                      {row.label}
                    </span>
                    <span className="text-on-surface-variant font-mono-tabular">{formatShortDate(row.date)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: subscribe form */}
        <div className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 lg:col-span-5">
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
                <span className="material-symbols-outlined text-[20px]">remove</span>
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
                <span className="material-symbols-outlined text-[20px]">add</span>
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
              <span className="material-symbols-outlined mt-px shrink-0 text-[14px] leading-none">error</span>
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
            <span className="material-symbols-outlined text-[20px]">check_circle</span>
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

const IpoOverviewDashboard: React.FC<{
  activeRounds: PresaleRound[];
  upcomingRounds: PresaleRound[];
  endedRounds: PresaleRound[];
  tickets: PresaleTicket[];
  totalRaised: number;
  featuredRound: PresaleRound | null;
  onApply: (r: PresaleRound, lots?: number) => void;
  onSelectRound: (r: PresaleRound) => void;
  onViewAll: (tab: TabKey) => void;
}> = ({
  activeRounds,
  upcomingRounds,
  endedRounds,
  tickets,
  totalRaised,
  featuredRound,
  onApply,
  onSelectRound,
  onViewAll,
}) => {
  const [filter, setFilter] = useState<'all' | 'open' | 'upcoming' | 'listed'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [alertIds, setAlertIds] = useState<Record<string, boolean>>({});
  const [quickRoundId, setQuickRoundId] = useState<string | null>(null);
  const [quickLots, setQuickLots] = useState(1);

  const toggleAlert = (id: string) => {
    setAlertIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const gainMetrics = (r: PresaleRound) => {
    const lotCost = perLotPriceOf(r);
    const payout = Number(r.projected_win_payout || 0);
    const gainUsd = payout - lotCost;
    const gainPct = lotCost > 0 ? (gainUsd / lotCost) * 100 : 0;
    return { lotCost, payout, gainUsd, gainPct };
  };

  const avgEstGainPct = useMemo(() => {
    if (activeRounds.length === 0) return null;
    const sum = activeRounds.reduce((acc, r) => acc + gainMetrics(r).gainPct, 0);
    return sum / activeRounds.length;
  }, [activeRounds]);

  const closingInfo = useMemo(() => {
    const now = Date.now();
    const within24h = activeRounds.filter((r) => {
      const t = Date.parse(r.draw_date);
      return Number.isFinite(t) && t >= now && t - now <= 86400000;
    });
    const soonest = [...activeRounds]
      .filter((r) => Number.isFinite(Date.parse(r.draw_date)))
      .sort((a, b) => Date.parse(a.draw_date) - Date.parse(b.draw_date))[0];
    return {
      count: within24h.length,
      nextLabel: soonest ? formatShortDate(soonest.draw_date) : '—',
    };
  }, [activeRounds]);

  const totalCount = activeRounds.length + upcomingRounds.length + endedRounds.length;
  const chips: { key: 'all' | 'open' | 'upcoming' | 'listed'; label: string }[] = [
    { key: 'all', label: `All (${totalCount})` },
    { key: 'open', label: `Open (${activeRounds.length})` },
    { key: 'upcoming', label: `Upcoming (${upcomingRounds.length})` },
    { key: 'listed', label: `Listed (${endedRounds.length})` },
  ];

  const q = searchQuery.trim().toLowerCase();
  const matchesQuery = (r: PresaleRound) =>
    !q || `${r.token_name || ''} ${r.token_symbol || ''}`.toLowerCase().includes(q);

  const openForBidding = (
    filter === 'open'
      ? activeRounds
      : activeRounds.filter((r) => !featuredRound || r.id !== featuredRound.id)
  ).filter(matchesQuery);

  const filteredUpcoming = upcomingRounds.filter(matchesQuery);
  const filteredEnded = endedRounds.filter(matchesQuery);
  const showFeatured =
    (filter === 'all' || filter === 'open') && featuredRound !== null && matchesQuery(featuredRound);
  const showOpenList = (filter === 'all' || filter === 'open') && openForBidding.length > 0;
  const showUpcoming = (filter === 'all' || filter === 'upcoming') && filteredUpcoming.length > 0;
  const showListed = (filter === 'all' || filter === 'listed') && filteredEnded.length > 0;

  const quickRound =
    activeRounds.find((r) => r.id === quickRoundId) || featuredRound || activeRounds[0] || null;
  const quickMinLots = quickRound ? Math.max(1, Math.floor(Number(quickRound.min_lots || 1)) || 1) : 1;
  const quickMaxLots = quickRound ? Math.max(quickMinLots, maxLotsFor(quickRound) || quickMinLots) : 1;
  const quickSafeLots = Math.min(quickMaxLots, Math.max(quickMinLots, quickLots));
  const quickPayable = quickRound
    ? quickSafeLots * (perLotPriceOf(quickRound) + Number(quickRound.network_fee || 0))
    : 0;

  const pendingBids = tickets.filter((t) => t.result === 'PENDING');
  const escrowedTotal = pendingBids.reduce((s, t) => s + Number(t.principal_paid || 0), 0);
  const comparisonRows = [...activeRounds, ...upcomingRounds].filter(matchesQuery).slice(0, 6);

  return (
    <div className="space-y-4">
      {/* Desktop Top Market Pulse + Filter + Search */}
      <div className="hidden lg:flex items-center justify-between gap-3 flex-wrap">
        <section aria-label="IPO Market Pulse" className="grid grid-cols-4 gap-2.5">
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3 py-2">
            <span className="text-[11px] text-on-surface-variant">Open Issues</span>
            <span className="text-[16px] font-bold text-on-surface font-mono-tabular">{activeRounds.length}</span>
            <span className="text-[11px] font-semibold text-[#3FE397] font-mono-tabular">+{upcomingRounds.length} soon</span>
          </div>
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3 py-2">
            <span className="text-[11px] text-on-surface-variant">Avg. Est. Gain</span>
            <span className="text-[16px] font-bold text-[#3FE397] font-mono-tabular">
              {avgEstGainPct !== null ? `${avgEstGainPct >= 0 ? '+' : ''}${avgEstGainPct.toFixed(1)}%` : '—'}
            </span>
          </div>
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3 py-2">
            <span className="text-[11px] text-on-surface-variant">Closing Today</span>
            <span className="text-[16px] font-bold text-[#ff3b3b] font-mono-tabular">{closingInfo.count}</span>
            <span className="text-[11px] text-on-surface-variant font-mono-tabular">{closingInfo.nextLabel}</span>
          </div>
          <div className="flex items-baseline gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3 py-2">
            <span className="text-[11px] text-on-surface-variant">Total Volume</span>
            <span className="text-[16px] font-bold text-on-surface font-mono-tabular">${formatUsd(totalRaised, 0)}</span>
          </div>
        </section>

        <div className="flex items-center gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3 py-1.5 w-64">
          <span className="material-symbols-outlined text-[17px] text-on-surface-variant">search</span>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter IPOs by company..."
            aria-label="Filter IPOs by company"
            className="w-full bg-transparent text-[12px] text-on-surface placeholder:text-on-surface-variant focus:outline-none"
          />
        </div>
      </div>

      {/* Mobile Top 3-card Summary Strip */}
      <section aria-label="IPO market summary" className="grid grid-cols-3 gap-2 lg:hidden">
        <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Open Issues</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[18px] leading-[22px] font-bold text-on-surface font-mono-tabular">
              {activeRounds.length}
            </span>
            <span className="truncate text-[10px] font-semibold text-[#3FE397] font-mono-tabular">
              +{upcomingRounds.length} soon
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Avg. Est. Gain</span>
          <div className="flex items-baseline justify-between gap-1">
            <span
              className={`truncate text-[18px] leading-[22px] font-bold font-mono-tabular ${
                avgEstGainPct !== null && avgEstGainPct >= 0 ? 'text-[#3FE397]' : 'text-on-surface'
              }`}
            >
              {avgEstGainPct !== null ? `${avgEstGainPct >= 0 ? '+' : ''}${avgEstGainPct.toFixed(1)}%` : '—'}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3">
          <span className="truncate text-[10px] leading-[13px] text-on-surface-variant">Closing Today</span>
          <div className="flex items-baseline justify-between gap-1">
            <span className="text-[18px] leading-[22px] font-bold text-[#ff3b3b] font-mono-tabular">
              {closingInfo.count}
            </span>
            <span className="truncate text-[10px] text-on-surface-variant font-mono-tabular">
              {closingInfo.nextLabel}
            </span>
          </div>
        </div>
      </section>

      {/* Filter Pills */}
      <div
        className="flex items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="group"
        aria-label="IPO status filter"
      >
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

      {/* Main Responsive 12-Column Grid on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-4">

      {/* Featured Closing Today */}
      {showFeatured && featuredRound && (() => {
        const { lotCost, gainUsd, gainPct } = gainMetrics(featuredRound);
        const lotSize = lotSizeOf(featuredRound);
        const minLots = Math.max(1, Math.floor(Number(featuredRound.min_lots || 1)) || 1);
        const totalLots = Math.max(1, Number(featuredRound.total_lots || 1));
        const soldLots = Math.max(0, Number(featuredRound.sold_lots || 0));
        const remainingLots = Math.max(0, totalLots - soldLots);
        const subPct = Math.min(100, (soldLots / totalLots) * 100);

        return (
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Featured Closing Today</h2>
              <span className="text-[11px] font-medium text-on-surface-variant">High Demand</span>
            </div>

            <article
              onClick={() => onSelectRound(featuredRound)}
              className="cursor-pointer space-y-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 transition-colors hover:border-[#F0B90B]/40"
            >
              <header className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CryptoIcon symbol={featuredRound.token_symbol} size="md" />
                  <div className="min-w-0">
                    <h3 className="truncate text-[14px] leading-[19px] font-bold text-on-surface">
                      {featuredRound.token_name || featuredRound.token_symbol}
                    </h3>
                    <p className="truncate text-[11px] leading-[15px] text-on-surface-variant">
                      {featuredRound.token_symbol} · Draw {formatShortDate(featuredRound.draw_date)}
                    </p>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center rounded bg-[#ff3b3b]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#ff3b3b]">
                  CLOSES {formatShortDate(featuredRound.draw_date)}
                </span>
              </header>

              <div className="grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2.5 font-mono-tabular">
                <div className="min-w-0">
                  <p className="text-[10px] leading-[13px] text-on-surface-variant">Lot Price</p>
                  <p className="truncate text-[12px] font-semibold text-on-surface">${formatUsd(lotCost)}</p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] leading-[13px] text-on-surface-variant">Est. Gain</p>
                  <p className="truncate text-[12px] font-semibold text-[#3FE397]">
                    {gainUsd >= 0 ? '+' : '-'}${formatUsd(Math.abs(gainUsd))} ({gainPct.toFixed(0)}%)
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] leading-[13px] text-on-surface-variant">Lot Size</p>
                  <p className="truncate text-[12px] font-semibold text-on-surface">
                    {lotSize} {featuredRound.token_symbol}
                  </p>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[#111111] p-3">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-on-surface-variant">Total Subscription</span>
                  <span className="font-semibold text-[#3FE397] font-mono-tabular">
                    {subPct.toFixed(1)}% Subscribed
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]">
                  <div
                    className="h-full rounded-full bg-[#3FE397] transition-all duration-300"
                    style={{ width: `${subPct}%` }}
                  />
                </div>
                <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-[10px] font-mono-tabular">
                  <div className="rounded border border-white/[0.05] bg-[#171717] px-2 py-1 text-center">
                    <span className="text-on-surface-variant">Sold </span>
                    <strong className="text-on-surface">{soldLots}</strong>
                  </div>
                  <div className="rounded border border-white/[0.05] bg-[#171717] px-2 py-1 text-center">
                    <span className="text-on-surface-variant">Left </span>
                    <strong className="text-on-surface">{remainingLots}</strong>
                  </div>
                  <div className="rounded border border-white/[0.05] bg-[#171717] px-2 py-1 text-center">
                    <span className="text-on-surface-variant">Total </span>
                    <strong className="text-on-surface">{totalLots}</strong>
                  </div>
                </div>
              </div>

              <footer className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-[10px] leading-[13px] text-on-surface-variant">Min. Investment</span>
                  <span className="block truncate text-[12px] font-semibold text-on-surface font-mono-tabular">
                    ${formatUsd(lotCost * minLots)} ({minLots} Lot{minLots === 1 ? '' : 's'})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectRound(featuredRound);
                    }}
                    className="hidden sm:inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] px-3.5 text-[12px] font-semibold text-on-surface transition-colors hover:bg-[#262626]"
                  >
                    View Details
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onApply(featuredRound);
                    }}
                    className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-[#F0B90B] px-4 text-[12px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
                  >
                    Apply Now
                  </button>
                </div>
              </footer>
            </article>
          </section>
        );
      })()}

      {/* Open for Bidding */}
      {showOpenList && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Open for Bidding</h2>
            <button
              type="button"
              onClick={() => onViewAll('ACTIVE')}
              className="text-[11px] font-semibold text-[#F0B90B] hover:underline"
            >
              {openForBidding.length} Active · View All
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {openForBidding.map((r) => {
              const { lotCost, gainUsd } = gainMetrics(r);
              const lotSize = lotSizeOf(r);
              const totalLots = Math.max(1, Number(r.total_lots || 1));
              const soldLots = Math.max(0, Number(r.sold_lots || 0));
              const subPct = Math.min(100, (soldLots / totalLots) * 100);
              const minLots = Math.max(1, Math.floor(Number(r.min_lots || 1)) || 1);

              return (
                <article
                  key={r.id}
                  onClick={() => onSelectRound(r)}
                  className="cursor-pointer space-y-2.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5 transition-colors hover:border-[#F0B90B]/40"
                >
                  <header className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">
                        {r.token_name || r.token_symbol}
                      </h3>
                      <p className="truncate text-[10px] leading-[14px] text-on-surface-variant">
                        {r.token_symbol} · Closes {formatShortDate(r.draw_date)}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-[#3FE397] font-mono-tabular">
                      {gainUsd >= 0 ? '+' : '-'}${formatUsd(Math.abs(gainUsd))} Est.
                    </span>
                  </header>

                  <div className="grid grid-cols-3 gap-2 border-y border-white/[0.06] py-2 font-mono-tabular">
                    <div className="min-w-0">
                      <p className="text-[10px] leading-[13px] text-on-surface-variant">Lot Price</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">${formatUsd(lotCost)}</p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] leading-[13px] text-on-surface-variant">Lot Size</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">
                        {lotSize} {r.token_symbol}
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="text-[10px] leading-[13px] text-on-surface-variant">Sub.</p>
                      <p className="truncate text-[11px] font-semibold text-on-surface">{subPct.toFixed(0)}%</p>
                    </div>
                  </div>

                  <footer className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-on-surface-variant font-mono-tabular">
                      Min ${formatUsd(lotCost * minLots)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onApply(r);
                      }}
                      className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-[#F0B90B] px-3.5 text-[11px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
                    >
                      Apply Now
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Upcoming Pipeline */}
      {showUpcoming && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Upcoming Pipeline</h2>
            <button
              type="button"
              onClick={() => onViewAll('UPCOMING')}
              className="text-[11px] font-semibold text-[#F0B90B] hover:underline"
            >
              Next Offerings
            </button>
          </div>
          <div className="flex gap-2.5 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:grid lg:grid-cols-3 lg:overflow-visible">
            {filteredUpcoming.map((r) => {
              const { lotCost, gainPct } = gainMetrics(r);
              const lotSize = lotSizeOf(r);
              const isAlertOn = Boolean(alertIds[r.id]);

              return (
                <article
                  key={r.id}
                  onClick={() => onSelectRound(r)}
                  className="min-w-[235px] lg:min-w-0 shrink-0 cursor-pointer space-y-2.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5 transition-colors hover:border-[#F0B90B]/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex rounded bg-[#171717] border border-[#262626] px-2 py-0.5 text-[10px] font-semibold text-on-surface font-mono-tabular">
                      {formatShortDate(r.draw_date)}
                    </span>
                    <span className="text-[11px] font-semibold text-[#3FE397] font-mono-tabular">
                      {gainPct >= 0 ? '+' : ''}
                      {gainPct.toFixed(1)}% Est.
                    </span>
                  </div>
                  <div className="min-w-0">
                    <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">
                      {r.token_name || r.token_symbol}
                    </h3>
                    <p className="truncate text-[11px] leading-[15px] text-on-surface-variant font-mono-tabular">
                      ${formatUsd(lotCost)} / lot · {lotSize} {r.token_symbol}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleAlert(r.id);
                    }}
                    className={`inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                      isAlertOn
                        ? 'border-[#F0B90B]/50 bg-[#F0B90B]/15 text-[#F0B90B]'
                        : 'border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[15px]">
                      {isAlertOn ? 'notifications_active' : 'notifications'}
                    </span>
                    {isAlertOn ? 'Alert Set' : 'Set Alert'}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Desktop Active & Upcoming Comparison Table */}
      {comparisonRows.length > 0 && (
        <section className="hidden lg:block space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Active &amp; Upcoming Comparison</h2>
            <span className="text-[11px] text-on-surface-variant">All Amounts in USDT</span>
          </div>
          <div className="overflow-hidden rounded-xl border border-[#262626] bg-[#0d0d0d]">
            <table className="w-full border-collapse text-left">
              <thead className="border-b border-[#262626] bg-[#111111]">
                <tr className="text-[11px] font-semibold text-on-surface-variant">
                  <th className="px-3.5 py-2.5">Company</th>
                  <th className="px-3.5 py-2.5">Lot Price</th>
                  <th className="px-3.5 py-2.5">Lot Size</th>
                  <th className="px-3.5 py-2.5">Est. Gain</th>
                  <th className="px-3.5 py-2.5">Sub.</th>
                  <th className="px-3.5 py-2.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-[12px]">
                {comparisonRows.map((r) => {
                  const { lotCost, gainPct } = gainMetrics(r);
                  const lotSize = lotSizeOf(r);
                  const totalLots = Math.max(1, Number(r.total_lots || 1));
                  const soldLots = Math.max(0, Number(r.sold_lots || 0));
                  const subPct = Math.min(100, (soldLots / totalLots) * 100);
                  const isOpen = String(r.status || '').toUpperCase() === 'OPEN';
                  return (
                    <tr
                      key={r.id}
                      onClick={() => onSelectRound(r)}
                      className="cursor-pointer transition-colors hover:bg-[#171717]"
                    >
                      <td className="px-3.5 py-2.5 font-semibold text-on-surface">
                        {r.token_name || r.token_symbol}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-tabular text-on-surface">${formatUsd(lotCost)}</td>
                      <td className="px-3.5 py-2.5 font-mono-tabular text-on-surface">
                        {lotSize} {r.token_symbol}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-tabular text-[#3FE397]">
                        {gainPct >= 0 ? '+' : ''}
                        {gainPct.toFixed(1)}%
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-tabular text-[#F0B90B]">
                        {isOpen ? `${subPct.toFixed(1)}%` : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-[11px] font-semibold text-on-surface-variant">
                        {isOpen ? `Closes ${formatShortDate(r.draw_date)}` : `Opens ${formatShortDate(r.draw_date)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Mobile Recently Listed */}
      {showListed && (
        <section className="space-y-2.5 lg:hidden">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] leading-[19px] font-bold text-on-surface">Recently Listed</h2>
            <button
              type="button"
              onClick={() => onViewAll('ENDED')}
              className="text-[11px] font-semibold text-[#F0B90B] hover:underline"
            >
              Payout vs Issue
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {filteredEnded.slice(0, filter === 'listed' ? filteredEnded.length : 4).map((r) => {
              const { lotCost, payout, gainPct } = gainMetrics(r);
              return (
                <div
                  key={r.id}
                  onClick={() => onSelectRound(r)}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-3 transition-colors hover:border-[#F0B90B]/40"
                >
                  <div className="min-w-0">
                    <h3 className="truncate text-[13px] leading-[18px] font-bold text-on-surface">
                      {r.token_name || r.token_symbol}
                    </h3>
                    <p className="truncate text-[10px] leading-[14px] text-on-surface-variant font-mono-tabular">
                      Ended {formatShortDate(r.draw_date)} · Issue ${formatUsd(lotCost)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono-tabular">
                    <div className="text-[12px] leading-[16px] font-semibold text-on-surface">
                      ${formatUsd(payout)}
                    </div>
                    <div
                      className={`text-[11px] leading-[15px] font-semibold ${
                        gainPct >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                      }`}
                    >
                      {gainPct >= 0 ? '+' : ''}
                      {gainPct.toFixed(1)}%
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {!showFeatured && !showOpenList && !showUpcoming && !showListed && (
        <EmptyCard text="No IPO offerings match this filter right now." />
      )}
        </div>

        {/* Desktop Right 4 Columns: Quick Bid Terminal + Activity + Recently Listed */}
        <aside className="hidden lg:flex lg:col-span-4 flex-col gap-4">
          {quickRound && (
            <section className="space-y-3 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-[#F0B90B]">Quick IPO Bid</span>
                  <h3 className="truncate text-[14px] font-bold text-on-surface">
                    {quickRound.token_name || quickRound.token_symbol}
                  </h3>
                </div>
                <span className="shrink-0 text-[12px] font-semibold text-on-surface font-mono-tabular">
                  ${formatUsd(perLotPriceOf(quickRound))} / lot
                </span>
              </div>

              {activeRounds.length > 1 && (
                <select
                  value={quickRound.id}
                  onChange={(e) => {
                    setQuickRoundId(e.target.value);
                    setQuickLots(1);
                  }}
                  aria-label="Select open IPO"
                  className="w-full rounded-lg border border-[#262626] bg-[#171717] px-2.5 py-1.5 text-[12px] text-on-surface focus:outline-none"
                >
                  {activeRounds.map((ar) => (
                    <option key={ar.id} value={ar.id}>
                      {ar.token_name || ar.token_symbol} ({ar.token_symbol})
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center justify-between rounded-lg border border-[#262626] bg-[#111111] px-3 py-2">
                <span className="text-[11px] text-on-surface-variant">
                  Lots (1 Lot = {lotSizeOf(quickRound)} {quickRound.token_symbol})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQuickLots((n) => Math.max(quickMinLots, n - 1))}
                    aria-label="Decrease lots"
                    className="flex h-7 w-7 items-center justify-center rounded border border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626]"
                  >
                    -
                  </button>
                  <span className="w-6 text-center text-[13px] font-bold text-on-surface font-mono-tabular">
                    {quickSafeLots}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuickLots((n) => Math.min(quickMaxLots, n + 1))}
                    aria-label="Increase lots"
                    className="flex h-7 w-7 items-center justify-center rounded border border-[#262626] bg-[#171717] text-on-surface hover:bg-[#262626]"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between border-y border-white/[0.06] py-2.5">
                <span className="text-[12px] text-on-surface-variant">Total Payable (USDT)</span>
                <span className="text-[15px] font-bold text-on-surface font-mono-tabular">
                  ${formatUsd(quickPayable)} USDT
                </span>
              </div>

              <button
                type="button"
                onClick={() => onApply(quickRound, quickSafeLots)}
                className="h-10 w-full rounded-lg bg-[#F0B90B] text-[13px] font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
              >
                Place Bid
              </button>
            </section>
          )}

          <section className="space-y-2.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-bold text-on-surface">Your IPO Activity</h3>
              <button
                type="button"
                onClick={() => onViewAll('LOTS')}
                className="text-[11px] font-semibold text-[#F0B90B] hover:underline"
              >
                Allotment
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg border border-white/[0.06] bg-[#111111] p-2.5">
                <p className="text-[10px] text-on-surface-variant">Escrowed</p>
                <p className="truncate text-[13px] font-semibold text-on-surface font-mono-tabular">
                  ${formatUsd(escrowedTotal)}
                </p>
              </div>
              <div className="rounded-lg border border-white/[0.06] bg-[#111111] p-2.5">
                <p className="text-[10px] text-on-surface-variant">Active Bids</p>
                <p className="truncate text-[13px] font-semibold text-[#F0B90B] font-mono-tabular">
                  {pendingBids.length} Pending
                </p>
              </div>
            </div>
          </section>

          {filteredEnded.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-on-surface">Recently Listed</h3>
                <span className="text-[11px] text-on-surface-variant">Payout vs Issue</span>
              </div>
              <div className="space-y-2">
                {filteredEnded.slice(0, 4).map((r) => {
                  const { lotCost, payout, gainPct } = gainMetrics(r);
                  return (
                    <div
                      key={r.id}
                      onClick={() => onSelectRound(r)}
                      className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2.5 transition-colors hover:border-[#F0B90B]/40"
                    >
                      <div className="min-w-0">
                        <h4 className="truncate text-[13px] font-bold text-on-surface">
                          {r.token_name || r.token_symbol}
                        </h4>
                        <p className="truncate text-[10px] text-on-surface-variant font-mono-tabular">
                          {formatShortDate(r.draw_date)} · Issue ${formatUsd(lotCost)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono-tabular">
                        <div className="text-[12px] font-semibold text-on-surface">${formatUsd(payout)}</div>
                        <div
                          className={`text-[11px] font-semibold ${
                            gainPct >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                          }`}
                        >
                          {gainPct >= 0 ? '+' : ''}
                          {gainPct.toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </aside>
      </div>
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
            <span className="material-symbols-outlined text-[18px]">candlestick_chart</span>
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
            <span className="material-symbols-outlined text-[18px]">search</span>
          </button>
          <button
            type="button"
            aria-label="IPO alerts"
            className="relative flex h-8 w-8 items-center justify-center rounded-md border border-[#262626] bg-[#0d0d0d] text-on-surface-variant transition-colors hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[18px]">notifications</span>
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
          <span className="material-symbols-outlined absolute left-3 text-[18px] text-on-surface-variant">search</span>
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
            <span className="material-symbols-outlined text-[16px]">close</span>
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
                    <span className="material-symbols-outlined text-[13px]">notifications</span>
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
            <span className="material-symbols-outlined text-[17px] text-on-surface-variant">search</span>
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
            <span className={`material-symbols-outlined text-[15px] ${refreshing ? 'animate-spin' : ''}`}>sync</span>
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
          <span className="material-symbols-outlined text-[18px] text-[#F0B90B]">badge</span>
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
            <span className="material-symbols-outlined text-[16px]">search</span>
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-[#262626] bg-[#171717] px-3 text-[11px] font-semibold text-[#F0B90B] transition-colors hover:bg-[#262626] disabled:opacity-50"
          >
            <span className={`material-symbols-outlined text-[15px] ${refreshing ? 'animate-spin' : ''}`}>sync</span>
            {refreshing ? 'Syncing' : 'Refresh'}
          </button>
        </div>
      </section>

      {searchOpen && (
        <div className="flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-2">
          <span className="material-symbols-outlined text-[17px] text-on-surface-variant">search</span>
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
              <span className="material-symbols-outlined text-[16px]">close</span>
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
                <span className="material-symbols-outlined text-[18px]">close</span>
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
          <span className="material-symbols-outlined text-[17px]">search</span>
        </button>
      </div>

      {searchOpen && (
        <div className="flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-2">
          <span className="material-symbols-outlined text-[17px] text-on-surface-variant">search</span>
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
              <span className="material-symbols-outlined text-[16px]">close</span>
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
                      <span className="material-symbols-outlined text-[14px]">
                        {isAlertOn ? 'notifications_active' : 'notifications'}
                      </span>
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
          <span className="material-symbols-outlined text-[17px]">search</span>
        </button>
      </div>

      {searchOpen && (
        <div className="flex items-center gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-2">
          <span className="material-symbols-outlined text-[17px] text-on-surface-variant">search</span>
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
              <span className="material-symbols-outlined text-[16px]">close</span>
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
                <span className="material-symbols-outlined text-[18px]">close</span>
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
              <span className="material-symbols-outlined text-[18px]">arrow_back</span>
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
            <span className="material-symbols-outlined text-[18px]">{saved ? 'bookmark' : 'bookmark_border'}</span>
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

export const PresaleView: React.FC<PresaleViewProps> = ({ user, onRefresh, onNavigate }) => {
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
    { key: 'CALENDAR', label: 'Calendar' },
    { key: 'BIDS', label: 'My Bids', count: tickets.filter((t) => t.result === 'PENDING').length },
    { key: 'ACTIVE', label: 'Active', count: activeRounds.length },
    { key: 'UPCOMING', label: 'Upcoming', count: upcomingRounds.length },
    { key: 'ENDED', label: 'Past Track Record', count: endedRounds.length },
    { key: 'LOTS', label: 'My Lots', count: totalLotsHeld },
  ];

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
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-gradient-to-br from-[#FFD87F] to-[#F0B90B] text-[#1a1200] shrink-0">
            <span className="material-symbols-outlined text-[24px]">rocket_launch</span>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[21px] leading-[26px] font-bold tracking-tight text-on-surface">Launchpad &amp; IPO</h1>
              <span className="hidden min-[430px]:inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#171717] px-2 py-0.5 text-[10px] font-semibold text-on-surface-variant">
                <span className="material-symbols-outlined text-[12px]">language</span>
                Global
              </span>
            </div>
            <p className="text-[12px] leading-[16px] text-on-surface-variant">Lot-based token offerings · subscription, allocation &amp; distribution</p>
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

      {/* Hero summary */}
      <section className="hidden lg:flex rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4 sm:p-6 flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-[#111111] px-2.5 py-1">
            <span className="material-symbols-outlined text-[15px] text-[#F0B90B]">rocket_launch</span>
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#F0B90B]">Token Launch Platform</span>
          </span>
          <h2 className="text-[20px] sm:text-[23px] leading-[29px] font-bold text-on-surface">IPO Subscription</h2>
          <p className="text-[13px] leading-[18px] text-on-surface-variant">
            Early access to vetted token offerings with transparent lot allocation, automatic refunds for non-winning lots and no manual claim.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2.5 shrink-0 w-full lg:w-auto">
          <StatTile label="Total Raised" value={`$${formatUsd(totalRaised, 0)}`} hint="Across all IPOs" />
          <StatTile
            label="Completed IPOs"
            value={String(endedRounds.length)}
            hint={`${activeRounds.length} live · ${upcomingRounds.length} upcoming`}
          />
          <StatTile
            label="Your ROI"
            value={roiPct !== null ? `${roiPct >= 0 ? '+' : ''}${roiPct.toFixed(1)}%` : '—'}
            hint={`Invested $${formatUsd(totalCommitted)} · ${winLots} win lots`}
            accent={roiPct !== null && roiPct >= 0}
          />
        </div>
      </section>

      {/* Tabs */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#0d0d0d] border border-white/[0.07] overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tabs.map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`shrink-0 px-3 sm:px-4 h-9 rounded-lg text-[12px] font-semibold transition-colors flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#1d1f26] text-[#F0B90B] border border-[#F0B90B]/30'
                    : 'text-on-surface-variant hover:text-on-surface border border-transparent'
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
              </button>
            );
          })}
        </div>
        <span className="text-[11px] leading-[15px] font-semibold uppercase tracking-[0.1em] text-on-surface-variant">
          Draws settle automatically · No manual claim
        </span>
      </div>

      {/* ================= OVERVIEW ================= */}
      {tab === 'DASHBOARD' && (
        <IpoOverviewDashboard
          activeRounds={activeRounds}
          upcomingRounds={upcomingRounds}
          endedRounds={endedRounds}
          tickets={tickets}
          totalRaised={totalRaised}
          featuredRound={featuredRound}
          onApply={(r, lots) => setApplyRequest({ round: r, initialLots: lots })}
          onSelectRound={(r) => setDetailRound(r)}
          onViewAll={(t) => setTab(t)}
        />
      )}

      {/* ================= CALENDAR ================= */}
      {tab === 'CALENDAR' && (
        <IpoCalendarView rounds={rounds} onSelectRound={(r) => setDetailRound(r)} />
      )}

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

      {/* ================= ACTIVE ================= */}
      {tab === 'ACTIVE' && (
        <>
          <div className="lg:hidden">
            <MobileIpoList
              rounds={[...activeRounds, ...upcomingRounds, ...endedRounds]}
              initialFilter="open"
              onApply={(r) => setApplyRequest({ round: r })}
            />
          </div>
          <div className="hidden lg:block space-y-3">

            <DesktopIpoSharesBoard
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
          <div className="hidden lg:block space-y-3">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[#F0B90B] text-[19px]">schedule</span>
              <h2 className="text-[15px] leading-[20px] font-bold text-on-surface">Upcoming IPOs</h2>
              <span className="text-[12px] text-on-surface-variant font-mono-tabular">({upcomingRounds.length})</span>
            </div>
            {upcomingRounds.length === 0 ? (
              <EmptyCard text={emptyFor('UPCOMING')} />
            ) : (
              <div className="space-y-2.5">
                {upcomingRounds.map((r) => (
                  <UpcomingOfferingRow key={r.id} round={r} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {/* ================= ENDED ================= */}
      {tab === 'ENDED' && (
        <div className="space-y-4">
          {endedRounds.length === 0 ? (
            <EmptyCard text={emptyFor('ENDED')} />
          ) : (
            <TrackRecordTable rounds={endedRounds} summaryByRound={mySummaryByRound} />
          )}
        </div>
      )}

      {/* ================= MY LOTS / ALLOCATION ================= */}
      {tab === 'LOTS' && (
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
