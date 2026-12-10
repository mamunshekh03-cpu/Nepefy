import React, { useEffect, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type { PresaleRound, PresaleTicket, UserProfile } from '../types';
import { CryptoIcon } from './CryptoIcon';

interface PresaleViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
}

export const PresaleView: React.FC<PresaleViewProps> = ({ user, onRefresh }) => {
  const [rounds, setRounds] = useState<PresaleRound[]>([]);
  const [tickets, setTickets] = useState<PresaleTicket[]>([]);
  const [lotCounts, setLotCounts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [mobTab, setMobTab] = useState<'ACTIVE' | 'ENDED'>('ACTIVE');
  const [showMobTickets, setShowMobTickets] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const loadPresale = async () => {
    const res = await apiFetch<{ rounds: PresaleRound[]; tickets: PresaleTicket[] }>('/api/presale/rounds');
    setRounds(res.rounds);
    setTickets(res.tickets);
  };

  useEffect(() => {
    loadPresale().catch(() => {});
  }, []);

  const handleBuyLots = async (round: PresaleRound) => {
    setNotice(null);
    setBusyId(round.id);
    const lots = Math.max(1, Math.floor(Number(lotCounts[round.id] || 1)));
    const lotSize = Math.max(1, Number(round.tokens_per_lot || round.lot_size || 1));
    const feePerLot = Number(round.network_fee || 0);
    try {
      await apiFetch('/api/presale/buy', {
        method: 'POST',
        body: JSON.stringify({ round_id: round.id, lots_count: lots }),
      });
      setNotice({
        type: 'ok',
        text: `Purchased ${lots} ticket(s) of ${round.token_symbol} ($${formatUsd(lots * lotSize * round.lot_price)} principal + $${formatUsd(lots * feePerLot)} network fee).`,
      });
      await Promise.all([loadPresale(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  const isEndedRound = (status: string) => ['SETTLED', 'COMPLETED', 'ENDED', 'CLOSED'].includes(status.toUpperCase());
  const mobFilteredRounds = rounds.filter((r) => (mobTab === 'ENDED' ? isEndedRound(r.status) : !isEndedRound(r.status)));
  const totalRaisedUsd = rounds.reduce(
    (sum, r) => sum + Number(r.sold_lots || 0) * Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1)) * Number(r.lot_price || 0),
    0
  );
  const liveOfferingsCount = rounds.filter((r) => r.status.toUpperCase() === 'OPEN').length;
  const activeRoundsCount = rounds.filter((r) => !isEndedRound(r.status)).length;
  const endedRoundsCount = rounds.filter((r) => isEndedRound(r.status)).length;

  return (
    <div className="space-y-6">
      {/* ============================ MOBILE LAUNCHPAD (< 1024px) ============================ */}
      <div className="lg:hidden flex flex-col w-full pb-10 space-y-5">
        {/* Top Banner / Platform Summary Card */}
        <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0d0d0d] p-4 shadow-[0_10px_26px_-22px_rgba(0,0,0,0.95)]">
          <div className="flex items-start justify-between gap-2 relative z-10">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#F0B90B]/15 text-[#F0B90B]">
                  <span className="material-symbols-outlined text-[16px]">rocket_launch</span>
                </span>
                <span className="text-[11px] leading-[14px] uppercase tracking-[0.14em] text-[#F0B90B] font-bold">
                  IPO Platform
                </span>
              </div>
              <h1 className="text-[24px] leading-[30px] font-bold tracking-tight text-on-surface">
                IPO
              </h1>
              <p className="text-[12px] leading-[16px] text-on-surface-variant">
                Early access to vetted token offerings. Non-winning lots refund principal automatically.
              </p>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <button
                type="button"
                aria-label="My Subscriptions"
                onClick={() => setShowMobTickets((v) => !v)}
                className={`w-9 h-9 rounded-lg border border-white/[0.06] flex items-center justify-center transition-colors ${
                  showMobTickets ? 'bg-[#ffd87f] text-[#3f2e00]' : 'bg-[#171717] text-on-surface hover:text-primary'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]">inventory_2</span>
              </button>
              <button
                type="button"
                aria-label="Rules and FAQ"
                onClick={() => document.getElementById('mob-launchpad-guide')?.scrollIntoView({ behavior: 'smooth' })}
                className="w-9 h-9 rounded-lg border border-white/[0.06] bg-[#171717] flex items-center justify-center text-on-surface hover:text-primary transition-colors"
              >
                <span className="material-symbols-outlined text-[20px]">help_center</span>
              </button>
            </div>
          </div>

          {/* Aggregate Stats Row */}
          <div className="grid grid-cols-3 gap-2 pt-4 relative z-10">
            <div className="bg-[#171717] border border-white/[0.05] rounded-xl p-3 flex flex-col justify-between">
              <span className="text-[11px] leading-[14px] text-on-surface-variant">Total Subscribed</span>
              <span className="text-[15px] leading-[20px] text-on-surface mt-1 font-bold font-mono-tabular">
                ${formatUsd(totalRaisedUsd, 0)}
              </span>
              <span className="text-[10px] text-on-surface-variant">USDT Value</span>
            </div>
            <div className="bg-[#171717] border border-white/[0.05] rounded-xl p-3 flex flex-col justify-between">
              <span className="text-[11px] leading-[14px] text-on-surface-variant">Live Offerings</span>
              <span className="text-[15px] leading-[20px] text-on-surface mt-1 font-bold font-mono-tabular">
                {liveOfferingsCount}
              </span>
              <span className="text-[10px] text-secondary font-medium">Open now</span>
            </div>
            <div className="bg-[#171717] border border-white/[0.05] rounded-xl p-3 flex flex-col justify-between">
              <span className="text-[11px] leading-[14px] text-on-surface-variant">My Tickets</span>
              <span className="text-[15px] leading-[20px] text-secondary mt-1 font-bold font-mono-tabular">
                {tickets.length}
              </span>
              <span className="text-[10px] text-secondary font-medium">Lots Active</span>
            </div>
          </div>
        </div>

        {/* Error popup (project-wide): wrong message উপরে banner নয়, popup box-এ */}
        <ErrorPopupModal
          open={notice?.type === 'err'}
          message={notice?.text || ''}
          onClose={() => setNotice(null)}
        />
        {notice && notice.type === 'ok' && (
          <div
            className={`border text-xs px-4 py-3 rounded-xl flex items-center justify-between gap-2 ${
              notice.type === 'ok'
                ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
                : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b]'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="font-semibold shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* Collapsible My Subscriptions List */}
        {showMobTickets && (
          <div className="bg-surface-low rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">My IPO Tickets ({tickets.length})</h3>
              <button
                type="button"
                onClick={() => setShowMobTickets(false)}
                className="text-xs text-primary font-medium"
              >
                Close
              </button>
            </div>
            {tickets.length === 0 ? (
              <p className="text-xs text-on-surface-variant py-2">No IPO lot subscriptions yet.</p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {tickets.map((t) => (
                  <div key={t.id} className="bg-[#171717] border border-white/[0.05] rounded-xl p-3 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-on-surface truncate">
                        {t.token_symbol}{' '}
                        <span className="text-on-surface-variant font-normal">
                          {t.lots_count} lot{t.lots_count === 1 ? '' : 's'}
                        </span>
                      </div>
                      {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                        <div className="mt-0.5 truncate font-mono-tabular text-[10px] text-[#F0B90B]">
                          #{t.ticket_numbers.join(' · #')}
                        </div>
                      )}
                      <div className="text-[11px] text-on-surface-variant">{formatDateTime(t.created_at)}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          t.result === 'WIN'
                            ? 'bg-[#3FE397]/15 text-[#3FE397]'
                            : t.result === 'LOSS'
                              ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                              : 'bg-[#262626] text-on-surface-variant'
                        }`}
                      >
                        {t.result === 'LOSS' ? 'Refunded' : t.result === 'PENDING' ? 'Pending' : t.result}
                      </span>
                      <div className="mt-1 font-bold text-primary font-mono-tabular">${formatUsd(t.principal_paid)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Filter Switcher */}
        <div className="flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#0d0d0d] p-1">
          <button
            type="button"
            onClick={() => setMobTab('ACTIVE')}
            className={`flex-1 py-2 rounded-full text-[13px] leading-[18px] text-center transition-colors ${
              mobTab === 'ACTIVE'
                ? 'bg-[#ffd87f] text-[#3f2e00] font-bold'
                : 'text-on-surface-variant hover:text-on-surface font-medium'
            }`}
          >
            Active &amp; Upcoming ({activeRoundsCount})
          </button>
          <button
            type="button"
            onClick={() => setMobTab('ENDED')}
            className={`flex-1 py-2 rounded-full text-[13px] leading-[18px] text-center transition-colors ${
              mobTab === 'ENDED'
                ? 'bg-[#ffd87f] text-[#3f2e00] font-bold'
                : 'text-on-surface-variant hover:text-on-surface font-medium'
            }`}
          >
            Ended ({endedRoundsCount})
          </button>
        </div>

        {/* Launchpad Offering Cards */}
        {mobFilteredRounds.length === 0 ? (
          <div className="bg-surface-low rounded-xl p-8 text-center text-sm text-on-surface-variant">
            {mobTab === 'ACTIVE'
              ? 'No active IPO rounds right now. New token offerings will appear here once launched.'
              : 'No ended IPO rounds yet.'}
          </div>
        ) : (
          mobFilteredRounds.map((r) => {
            const lots = Math.max(1, Math.floor(Number(lotCounts[r.id] || 1)));
            const lotSize = Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
            const perLotPrice = lotSize * r.lot_price;
            const feePerLot = Number(r.network_fee || 0);
            const principal = lots * perLotPrice;
            const totalCost = principal + lots * feePerLot;
            const remaining = Math.max(0, r.total_lots - r.sold_lots);
            const ended = isEndedRound(r.status);
            const statusUpper = r.status.toUpperCase();
            const soldPct = r.total_lots > 0 ? Math.round((r.sold_lots / r.total_lots) * 100) : 0;

            const drawMs = Date.parse(r.draw_date);
            const diffSec = Number.isFinite(drawMs) ? Math.max(0, Math.floor((drawMs - nowMs) / 1000)) : 0;
            const dDays = Math.floor(diffSec / 86400);
            const dHours = Math.floor((diffSec % 86400) / 3600);
            const dMins = Math.floor((diffSec % 3600) / 60);
            const dSecs = diffSec % 60;

            const myRoundCommitted = tickets
              .filter((t) => t.round_id === r.id)
              .reduce((sum, t) => sum + Number(t.principal_paid || 0), 0);

            return (
              <div
                key={`mob-round-${r.id}`}
                className="flex flex-col bg-[#0d0d0d] border border-white/[0.07] rounded-2xl p-4 relative overflow-hidden space-y-3.5"
              >

                {/* Token header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <CryptoIcon symbol={r.token_symbol} size="lg" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h2 className="text-[17px] leading-[22px] font-bold text-on-surface truncate">
                          {r.token_name}
                        </h2>
                        <span className="px-1.5 py-0.5 rounded bg-surface-highest text-primary text-[11px] font-bold shrink-0">
                          {r.token_symbol}
                        </span>
                      </div>
                      <p className="text-[12px] leading-[16px] text-on-surface-variant truncate">
                        {lotSize} {r.token_symbol} per lot • Win payout ${formatUsd(r.projected_win_payout)} / lot
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${
                      ended
                        ? 'bg-[#262626] text-on-surface-variant'
                        : statusUpper === 'UPCOMING'
                          ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                          : 'bg-[#3FE397]/15 text-[#3FE397]'
                    }`}
                  >
                    {!ended && statusUpper !== 'UPCOMING' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#3FE397] animate-pulse" />
                    )}
                    {ended ? 'Ended' : statusUpper === 'UPCOMING' ? 'Upcoming' : 'Live'}
                  </span>
                </div>

                {/* Subscription progress */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between text-[11px]">
                    <span className="text-on-surface-variant">Subscription Progress</span>
                    <span className="font-mono-tabular text-on-surface-variant">
                      {r.sold_lots} / {r.total_lots} lots ·{' '}
                      <span className="font-semibold text-on-surface">{soldPct}%</span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#262626]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#F0B90B] to-[#3FE397] transition-all"
                      style={{ width: `${soldPct}%` }}
                    />
                  </div>
                  {r.winning_number && (
                    <div className="mt-2 inline-flex items-center gap-2 rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/10 px-2.5 py-1 text-[11px] font-mono-tabular text-[#F0B90B]">
                      Winning Draw · #{r.winning_number}
                    </div>
                  )}
                </div>

                {/* Countdown Timer Boxes */}
                {!ended && (
                  <div className="bg-[#111111] border border-white/[0.05] rounded-xl p-3 flex flex-col space-y-1.5">
                    <div className="flex items-center justify-between text-on-surface-variant text-[11px]">
                      <span className="flex items-center gap-1">
                        <span className="material-symbols-outlined text-[16px]">timer</span>
                        Time Remaining
                      </span>
                      <span className="text-primary font-medium">{formatDateTime(r.draw_date)}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 pt-1">
                      {[
                        { val: dDays, label: 'Days', accent: false },
                        { val: dHours, label: 'Hours', accent: false },
                        { val: dMins, label: 'Mins', accent: false },
                        { val: dSecs, label: 'Secs', accent: true },
                      ].map((box) => (
                        <div key={box.label} className="bg-[#171717] rounded-lg py-2 flex flex-col items-center">
                          <span
                            className={`text-[16px] leading-[22px] font-bold font-mono-tabular ${
                              box.accent ? 'text-secondary' : 'text-on-surface'
                            }`}
                          >
                            {String(box.val).padStart(2, '0')}
                          </span>
                          <span className="text-[11px] text-on-surface-variant">{box.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Financial specs */}
                <div className="grid grid-cols-2 gap-2.5 bg-[#111111] border border-white/[0.05] p-3 rounded-xl">
                  <div>
                    <span className="text-[11px] text-on-surface-variant">Sale Price</span>
                    <p className="text-[13px] text-on-surface font-semibold mt-0.5 font-mono-tabular">
                      1 {r.token_symbol} = {formatUsd(r.lot_price)} USDT
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-on-surface-variant">Per Lot</span>
                    <p className="text-[13px] text-on-surface font-semibold mt-0.5 font-mono-tabular">
                      {lotSize} {r.token_symbol} · ${formatUsd(perLotPrice)}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-on-surface-variant">Network Fee</span>
                    <p className="text-[13px] text-on-surface font-semibold mt-0.5 font-mono-tabular">
                      {formatUsd(feePerLot)} USDT / lot
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] text-on-surface-variant">Draw Date</span>
                    <p className="text-[13px] text-on-surface font-semibold mt-0.5 font-mono-tabular truncate">
                      {formatDateTime(r.draw_date)}
                    </p>
                  </div>
                </div>

                {/* User Position & Commitment Action Box */}
                {!ended && (
                  <div className="bg-[#111111] border border-white/[0.05] rounded-xl p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[11px] text-on-surface-variant">Your Committed</span>
                        <div className="text-[15px] text-on-surface font-bold font-mono-tabular">
                          {formatUsd(myRoundCommitted)}{' '}
                          <span className="text-[11px] text-primary font-semibold">USDT</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[11px] text-on-surface-variant">Available Balance</span>
                        <div className="text-[15px] text-on-surface font-semibold font-mono-tabular">
                          {formatUsd(user.main_balance)}{' '}
                          <span className="text-[11px] text-on-surface-variant">USDT</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-surface-low rounded-lg p-2">
                      <span className="text-xs text-on-surface-variant font-medium">Ticket Lots</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setLotCounts((prev) => ({
                              ...prev,
                              [r.id]: String(Math.max(1, lots - 1)),
                            }))
                          }
                          className="w-8 h-8 rounded bg-surface-high text-on-surface font-bold flex items-center justify-center"
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={1}
                          max={remaining || 1}
                          value={lotCounts[r.id] ?? '1'}
                          onChange={(e) => setLotCounts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          className="w-12 text-center bg-transparent text-on-surface font-bold text-sm font-mono-tabular focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setLotCounts((prev) => ({
                              ...prev,
                              [r.id]: String(Math.min(remaining || 1, lots + 1)),
                            }))
                          }
                          className="w-8 h-8 rounded bg-surface-high text-on-surface font-bold flex items-center justify-center"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === r.id || remaining <= 0 || totalCost > user.main_balance}
                      onClick={() => handleBuyLots(r)}
                      className="w-full h-12 bg-primary-container text-on-primary-container hover:brightness-105 active:scale-[0.99] transition-all rounded-lg text-[14px] font-bold flex items-center justify-center gap-1.5 shadow-md disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[20px]">rocket_launch</span>
                      <span>
                        {busyId === r.id
                          ? 'Committing...'
                          : totalCost > user.main_balance
                            ? 'Insufficient Balance'
                            : `Commit ${formatUsd(totalCost)} USDT`}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 text-on-surface-variant">
                      <span className="material-symbols-outlined text-[16px] text-primary">info</span>
                      <span className="text-[11px]">
                        Includes ${formatUsd(lots * feePerLot)} network fee · Non-winning lots refund to Claimable
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* How It Works (Simple 3-Step Guide) */}
        <div id="mob-launchpad-guide" className="rounded-2xl border border-white/[0.07] bg-[#0d0d0d] p-4 space-y-3">
          <div className="flex items-center gap-1.5">
            <span className="material-symbols-outlined text-primary text-[20px]">lightbulb</span>
            <h3 className="text-[16px] leading-[22px] text-on-surface font-semibold">How to Participate</h3>
          </div>
          <div className="grid grid-cols-1 gap-2">
            {[
              {
                num: '1',
                title: 'Hold USDT in Main Wallet',
                desc: 'Ensure sufficient USDT balance in your Main Wallet before committing to an IPO round.',
              },
              {
                num: '2',
                title: 'Commit Token Lots',
                desc: 'Select your desired number of ticket lots during the active subscription window.',
              },
              {
                num: '3',
                title: 'Receive Allocation or Refund',
                desc: 'Winning lots credit new tokens directly; non-winning lots automatically refund principal to Claimable Wallet.',
              },
            ].map((step) => (
              <div key={step.num} className="bg-[#171717] border border-white/[0.05] p-3 rounded-xl flex items-start gap-3">
                <div className="w-6 h-6 rounded-full bg-primary/20 text-primary flex items-center justify-center text-[11px] font-bold shrink-0">
                  {step.num}
                </div>
                <div>
                  <h4 className="text-[12px] text-on-surface font-semibold">{step.title}</h4>
                  <p className="text-[12px] text-on-surface-variant">{step.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Security Assurance & Disclaimer */}
        <div className="rounded-2xl border border-white/[0.05] bg-[#0d0d0d] p-4 space-y-1 text-center">
          <div className="flex items-center justify-center gap-1.5 text-primary text-[12px] font-semibold">
            <span className="material-symbols-outlined text-[18px]">verified_user</span>
            <span>IPO Vetted Guarantee</span>
          </div>
          <p className="text-[12px] text-on-surface-variant leading-relaxed">
            Transparent token distribution with automatic principal refund for non-winning lots. Crypto asset
            subscriptions carry market risk.
          </p>
        </div>
      </div>

      {/* ============================ DESKTOP (>= 1024px) ============================ */}
      <div className="hidden lg:block space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#262626]">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#F0B90B]/15 text-[#F0B90B]">
              <span className="material-symbols-outlined text-[19px]">rocket_launch</span>
            </span>
            <h1 className="text-[22px] font-bold tracking-tight text-[#E2E2EA]">IPO</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3FE397]/10 px-2.5 py-1 text-[11px] font-semibold text-[#3FE397]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#3FE397] animate-pulse" />
              {liveOfferingsCount} Live
            </span>
          </div>
          <p className="text-xs text-[#9B8F79] mt-1.5">
            Subscribe to pre-listing token lots with a fixed per-ticket network fee. Non-winning lots automatically refund principal to Claimable Wallet.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono-tabular text-[#9B8F79] shrink-0">
          <span>
            Active Lots: <strong className="text-[#E2E2EA]">{liveOfferingsCount}</strong>
          </span>
          <span>
            My Tickets: <strong className="text-[#F0B90B]">{tickets.length}</strong>
          </span>
          <span>
            Main Balance: <strong className="text-[#E2E2EA]">${formatUsd(user.main_balance)}</strong>
          </span>
        </div>
      </div>

      {/* Error popup (project-wide): wrong message উপরে banner নয়, popup box-এ */}
      <ErrorPopupModal
        open={notice?.type === 'err'}
        message={notice?.text || ''}
        onClose={() => setNotice(null)}
      />
      {notice && notice.type === 'ok' && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg ${
            notice.type === 'ok'
              ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
              : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 7/5 Split: Left Token Lot Offerings | Right My IPO Draw Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-5">
          {rounds.length === 0 ? (
            <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] p-10 text-center text-sm text-[#9B8F79]">
              No active IPO rounds right now. New token lot offerings will appear here once launched.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5">
              {rounds.map((r) => {
                const lots = Math.max(1, Math.floor(Number(lotCounts[r.id] || 1)));
                const lotSize = Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
                const perLotPrice = lotSize * r.lot_price;
                const feePerLot = Number(r.network_fee || 0);
                const principal = lots * perLotPrice;
                const totalCost = principal + lots * feePerLot;
                const remaining = r.total_lots - r.sold_lots;

                return (
                  <div key={r.id} className="border border-[#262626] rounded-xl bg-[#0a0a0a] p-5 flex flex-col justify-between space-y-4">
                    <div>
                      <div className="flex items-start justify-between border-b border-[#262626] pb-4">
                        <div className="flex items-center gap-3">
                          <CryptoIcon symbol={r.token_symbol} size="lg" />
                          <div>
                            <div className="text-xs font-medium text-[#F0B90B]">IPO Lot Offering · {r.status}</div>
                            <h2 className="mt-0.5 text-lg font-bold text-[#E2E2EA]">
                              {r.token_symbol} — {r.token_name}
                            </h2>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-[#9B8F79]">Price / Share</div>
                          <div className="text-lg font-bold font-mono-tabular text-[#E2E2EA]">${formatUsd(r.lot_price)}</div>
                          <div className="text-xs text-[#9B8F79]">
                            {lotSize} {r.token_symbol} / lot = ${formatUsd(perLotPrice)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#9B8F79]">
                          <span>Subscription Progress</span>
                          <span className="font-mono-tabular">
                            {r.sold_lots} / {r.total_lots} lots ·{' '}
                            <span className="font-semibold text-[#E2E2EA]">
                              {r.total_lots > 0 ? Math.round((r.sold_lots / r.total_lots) * 100) : 0}%
                            </span>
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-[#262626]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#F0B90B] to-[#3FE397]"
                            style={{
                              width: `${r.total_lots > 0 ? Math.round((r.sold_lots / r.total_lots) * 100) : 0}%`,
                            }}
                          />
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-4 text-xs">
                        <div>
                          <div className="text-[#9B8F79]">Win Allocation</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#E2E2EA]">
                            {r.tokens_per_lot} {r.token_symbol}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#9B8F79]">Win Cash Payout</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#3FE397]">
                            ${formatUsd(r.projected_win_payout)} / lot
                          </div>
                        </div>
                        <div>
                          <div className="text-[#9B8F79]">Lots Remaining</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#E2E2EA]">
                            {remaining} / {r.total_lots}
                          </div>
                        </div>
                      </div>

                      {r.winning_number && (
                        <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/10 px-2.5 py-1 text-xs font-mono-tabular text-[#F0B90B]">
                          Winning Draw · #{r.winning_number}
                        </div>
                      )}
                    </div>

                    <div className="bg-[#171717] border border-[#262626] rounded-lg p-4 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <label className="text-xs font-medium text-[#D3C5AC]">Number of Lots</label>
                        <input
                          type="number"
                          min="1"
                          max={Math.max(1, remaining)}
                          value={lotCounts[r.id] ?? '1'}
                          onChange={(e) => setLotCounts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          className="w-28 h-9 px-3 text-sm font-mono-tabular bg-[#0d0d0d] border border-[#262626] focus:border-[#F0B90B] focus:outline-none text-[#E2E2EA] rounded-lg text-right"
                        />
                      </div>
                      <div className="text-xs space-y-1 border-t border-[#262626] pt-2.5">
                        <div className="flex justify-between text-[#9B8F79]">
                          <span>Principal ({lots} × ${formatUsd(perLotPrice)})</span>
                          <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(principal)}</span>
                        </div>
                        <div className="flex justify-between text-[#9B8F79]">
                          <span>Network Fee (${formatUsd(feePerLot)} × {lots}, non-refundable)</span>
                          <span className="font-mono-tabular text-[#D3C5AC]">${formatUsd(lots * feePerLot)}</span>
                        </div>
                        <div className="flex justify-between font-semibold text-[#E2E2EA] pt-1">
                          <span>Total Deduction (Main Balance)</span>
                          <span className="font-mono-tabular text-[#F0B90B]">${formatUsd(totalCost)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === r.id || r.status !== 'OPEN' || remaining <= 0}
                        onClick={() => handleBuyLots(r)}
                        className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:bg-[#262626] disabled:text-[#9B8F79] text-[#000000] text-xs font-bold rounded-lg transition-colors"
                      >
                        {busyId === r.id ? 'Processing Lot Purchase...' : `Purchase ${lots} Lot(s) for $${formatUsd(totalCost)}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right 5 Cols: User's Presale Tickets */}
        <section className="lg:col-span-5 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#E2E2EA]">My IPO Draw Tickets</h2>
            <span className="text-xs font-mono-tabular text-[#9B8F79]">{tickets.length} total</span>
          </div>
          {/* Mobile Card List (< 768px) */}
          <div className="md:hidden divide-y divide-[#1f1f1f]">
            {tickets.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-[#9B8F79]">
                No IPO lots purchased yet.
              </div>
            ) : (
              tickets.map((t) => (
                <div key={`mob-${t.id}`} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-[#E2E2EA]">
                        {t.token_symbol} <span className="font-mono-tabular text-[#9B8F79] font-normal">({t.lots_count}x)</span>
                      </div>
                      {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                        <div className="text-xs font-mono-tabular text-[#F0B90B] mt-0.5">
                          #{t.ticket_numbers.join(' · #')}
                        </div>
                      )}
                      <div className="text-xs font-mono-tabular text-[#9B8F79] mt-0.5">{formatDateTime(t.created_at)}</div>
                    </div>
                    <div className="text-right font-mono-tabular shrink-0">
                      <span
                        className={`text-xs font-bold ${
                          t.result === 'WIN'
                            ? 'text-[#3FE397]'
                            : t.result === 'LOSS'
                            ? 'text-[#F0B90B]'
                            : 'text-[#D3C5AC]'
                        }`}
                      >
                        {t.result === 'LOSS' ? 'Refunded' : t.result}
                      </span>
                      <div className="text-sm font-bold text-[#E2E2EA] mt-0.5">
                        {t.result === 'PENDING' ? 'Pending' : `+$${formatUsd(t.payout_amount)}`}
                      </div>
                      <div className="text-xs text-[#9B8F79]">
                        Paid ${formatUsd(t.principal_paid)} · Fee ${formatUsd(t.fee_paid)}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                  <th className="py-2.5 px-3">Ticket / Token</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3">Result</th>
                  <th className="py-2.5 px-3 text-right">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#262626] text-xs">
                {tickets.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-[#9B8F79]">
                      No IPO lots purchased yet.
                    </td>
                  </tr>
                ) : (
                  tickets.map((t) => (
                    <tr key={t.id} className="hover:bg-[#171717]">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#E2E2EA]">
                          {t.token_symbol} <span className="font-mono-tabular text-[#9B8F79]">({t.lots_count}x)</span>
                        </div>
                        {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                          <div className="text-xs font-mono-tabular text-[#F0B90B]">
                            #{t.ticket_numbers.join(' · #')}
                          </div>
                        )}
                        <div className="text-xs font-mono-tabular text-[#9B8F79]">{formatDateTime(t.created_at)}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular whitespace-nowrap">
                        <div className="text-[#E2E2EA]">${formatUsd(t.principal_paid)}</div>
                        <div className="text-xs text-[#9B8F79]">Fee ${formatUsd(t.fee_paid)}</div>
                      </td>
                      <td className="py-3 px-3 font-semibold whitespace-nowrap">
                        <span
                          className={
                            t.result === 'WIN'
                              ? 'text-[#3FE397]'
                              : t.result === 'LOSS'
                              ? 'text-[#F0B90B]'
                              : 'text-[#D3C5AC]'
                          }
                        >
                          {t.result === 'LOSS' ? 'Refunded' : t.result}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                        {t.result === 'PENDING' ? 'Pending' : `+$${formatUsd(t.payout_amount)}`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      </div>
    </div>
  );
};
