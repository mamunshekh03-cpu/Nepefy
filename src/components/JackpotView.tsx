import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Megaphone,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket,
  Trophy,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type { JackpotOverviewData, UserProfile } from '../types';
import { MButton, MCard, MInfoRow, MSectionHeader, MStatusPill } from './mobile/MobileUI';

interface JackpotViewProps {
  user: UserProfile;
  onRefreshUser: () => Promise<void>;
}

interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
}

function getCountdownParts(targetIso?: string | null): CountdownParts {
  if (!targetIso) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: false };
  }
  const diffMs = Math.max(0, Date.parse(targetIso) - Date.now());
  if (diffMs <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds, expired: false };
}

function getCycleElapsedPct(createdAt?: string | null, drawAt?: string | null): number {
  if (!createdAt || !drawAt) return 0;
  const start = Date.parse(createdAt);
  const end = Date.parse(drawAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  const pct = ((Date.now() - start) / (end - start)) * 100;
  return Math.max(0, Math.min(100, Number(pct.toFixed(1))));
}

function shortenHash(hash?: string | null): string {
  if (!hash) return '—';
  if (hash.length <= 18) return hash;
  return `${hash.slice(0, 10)}...${hash.slice(-6)}`;
}

export const JackpotView: React.FC<JackpotViewProps> = ({ user, onRefreshUser }) => {
  const [jackpot, setJackpot] = useState<JackpotOverviewData | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [ticketCount, setTicketCount] = useState('5');
  const [submitting, setSubmitting] = useState(false);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [stageTab, setStageTab] = useState<'MY_TICKETS' | 'LIVE_FEED' | 'LEADERBOARD' | 'WINNERS' | 'RULES'>(
    'MY_TICKETS'
  );
  const [myTicketFilter, setMyTicketFilter] = useState<'ALL' | 'ACTIVE' | 'WON' | 'LOST'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const expirySyncTriggeredRef = useRef<string | null>(null);
  const ticketInputRef = useRef<HTMLInputElement | null>(null);

  const [countdown, setCountdown] = useState<CountdownParts>({
    days: 0,
    hours: 0,
    minutes: 0,
    seconds: 0,
    expired: false,
  });

  const loadAll = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const jpRes = await apiFetch<JackpotOverviewData>('/api/jackpot/overview');
      setJackpot(jpRes);
      setCountdown(getCountdownParts(jpRes.activeDraw?.draw_at));
      setLoadError(null);
    } catch (err: any) {
      setLoadError(err?.message || 'Unable to load quarterly jackpot pool data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const target = jackpot?.activeDraw?.draw_at;
    if (!target) return;
    setCountdown(getCountdownParts(target));
    const timer = setInterval(() => {
      setCountdown(getCountdownParts(target));
    }, 1000);
    return () => clearInterval(timer);
  }, [jackpot?.activeDraw?.draw_at]);

  // Auto-sync round settlement once countdown reaches 00:00:00:00
  useEffect(() => {
    const drawId = jackpot?.activeDraw?.id;
    if (!drawId || !countdown.expired) return;
    if (expirySyncTriggeredRef.current === drawId) return;
    expirySyncTriggeredRef.current = drawId;
    const t = setTimeout(() => {
      Promise.all([loadAll(), onRefreshUser()]).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [countdown.expired, jackpot?.activeDraw?.id, loadAll, onRefreshUser]);

  const activeDraw = jackpot?.activeDraw ?? null;
  const ticketPrice = Math.max(0.01, Number(activeDraw?.ticket_price ?? 1));
  const availableMainBalance = Math.max(0, Number(user.main_balance || 0));
  const maxAffordableTickets = Math.min(100, Math.floor(availableMainBalance / ticketPrice));

  const parsedCount = Math.max(0, Math.min(100, Math.floor(Number(ticketCount) || 0)));
  const totalCost = Number((parsedCount * ticketPrice).toFixed(2));
  const poolContribution = Number((totalCost * 0.8).toFixed(2));
  const treasuryFee = Number((totalCost * 0.2).toFixed(2));

  const myActiveTicketCount = jackpot?.myActiveTicketCount ?? 0;
  const totalActiveTickets = jackpot?.totalActiveTickets ?? 0;
  const myTicketsAfter = myActiveTicketCount + parsedCount;
  const totalTicketsAfter = totalActiveTickets + parsedCount;

  const currentOddsPct = jackpot?.myWinChancePct ?? 0;
  const projectedOddsPct =
    totalTicketsAfter > 0 ? Number(((myTicketsAfter / totalTicketsAfter) * 100).toFixed(2)) : 0;
  const oddsDeltaPct = Number(Math.max(0, projectedOddsPct - currentOddsPct).toFixed(2));

  const totalPool = Number(activeDraw?.prize_pool ?? 0);
  const ticketContributionUsd = Number(
    jackpot?.ticketContributionUsd ?? Number(((activeDraw?.ticket_revenue_usd ?? 0) * 0.8).toFixed(2))
  );
  const basePoolUsd = Number(jackpot?.basePoolUsd ?? Math.max(0, totalPool - ticketContributionUsd));
  const seedSharePct = totalPool > 0 ? Math.min(100, Math.max(0, (basePoolUsd / totalPool) * 100)) : 100;
  const boostSharePct =
    totalPool > 0 ? Math.max(0, Math.min(100 - seedSharePct, (ticketContributionUsd / totalPool) * 100)) : 0;
  const cycleElapsedPct = getCycleElapsedPct(activeDraw?.created_at, activeDraw?.draw_at);

  const normalizedQuery = searchQuery.trim().toLowerCase().replace(/^#/, '');

  const filteredMyTickets = useMemo(() => {
    const rows = jackpot?.myTickets || [];
    return rows.filter((t) => {
      if (myTicketFilter !== 'ALL' && t.status !== myTicketFilter) return false;
      if (!normalizedQuery) return true;
      const matchId = t.id.toLowerCase().includes(normalizedQuery);
      const matchQuarter = (t.quarter_label || '').toLowerCase().includes(normalizedQuery);
      const matchNumbers = (t.ticket_numbers || []).some((n) => n.toLowerCase().includes(normalizedQuery));
      return matchId || matchQuarter || matchNumbers;
    });
  }, [jackpot?.myTickets, myTicketFilter, normalizedQuery]);

  const filteredRecentParticipants = useMemo(() => {
    const rows = jackpot?.recentParticipants || [];
    if (!normalizedQuery) return rows;
    return rows.filter((p) => {
      const matchName = p.user_name.toLowerCase().includes(normalizedQuery);
      const matchUid = (p.uid || '').toLowerCase().includes(normalizedQuery);
      const matchNumbers = (p.ticket_numbers || []).some((n) => n.toLowerCase().includes(normalizedQuery));
      return matchName || matchUid || matchNumbers;
    });
  }, [jackpot?.recentParticipants, normalizedQuery]);

  const filteredLeaderboard = useMemo(() => {
    const rows = jackpot?.leaderboard || [];
    if (!normalizedQuery) return rows;
    return rows.filter(
      (entry) =>
        entry.user_name.toLowerCase().includes(normalizedQuery) ||
        entry.uid.toLowerCase().includes(normalizedQuery)
    );
  }, [jackpot?.leaderboard, normalizedQuery]);

  const filteredWinners = useMemo(() => {
    const rows = jackpot?.history || [];
    if (!normalizedQuery) return rows;
    return rows.filter(
      (d) =>
        d.quarter_label.toLowerCase().includes(normalizedQuery) ||
        (d.title || '').toLowerCase().includes(normalizedQuery) ||
        (d.winner_name || '').toLowerCase().includes(normalizedQuery) ||
        (d.winning_ticket_number || '').toLowerCase().includes(normalizedQuery)
    );
  }, [jackpot?.history, normalizedQuery]);

  const handleStepQuantity = (delta: number) => {
    const next = Math.max(1, Math.min(100, (parsedCount || 1) + delta));
    setTicketCount(String(next));
  };

  const handleCopyText = async (key: string, value?: string | null) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // ignore clipboard permission error
    }
  };

  const handleBuyTickets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDraw || parsedCount < 1 || submitting) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ generated_numbers?: string[] }>('/api/jackpot/buy', {
        method: 'POST',
        body: JSON.stringify({ ticket_count: parsedCount }),
      });
      await Promise.all([loadAll(), onRefreshUser()]);
      const numsText =
        res.generated_numbers && res.generated_numbers.length > 0
          ? ` Assigned Numbers: ${res.generated_numbers.map((n) => `#${n}`).join(', ')}.`
          : '';
      setStageTab('MY_TICKETS');
      setBanner({
        type: 'success',
        text: `Confirmed ${parsedCount} Jackpot ticket${parsedCount === 1 ? '' : 's'} for ${activeDraw.quarter_label}.${numsText} +$${formatUsd(poolContribution)} added directly to the prize pool.`,
      });
    } catch (err: any) {
      setBanner({
        type: 'error',
        text: err.message || 'Unable to complete ticket purchase.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const focusMintDesk = (suggestedQty = 5) => {
    setTicketCount(String(suggestedQty));
    ticketInputRef.current?.focus();
    ticketInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // SVG Donut math for Pool Capital Breakdown (Seed vs Ticket Boost 80%)
  const donutRadius = 34;
  const donutCirc = 2 * Math.PI * donutRadius;
  const seedDash = (seedSharePct / 100) * donutCirc;
  const boostDash = (boostSharePct / 100) * donutCirc;

  if (loading && !jackpot) {
    return (
      <div className="space-y-5">
        <div className="h-12 border-b border-[#33353B] flex items-center justify-between">
          <div className="h-5 w-56 bg-[#191B21] rounded" />
          <div className="h-8 w-28 bg-[#191B21] rounded-lg" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-4 h-[520px] border border-[#33353B] rounded-xl bg-[#191B21]" />
          <div className="xl:col-span-8 space-y-6">
            <div className="h-72 border border-[#33353B] rounded-xl bg-[#191B21]" />
            <div className="h-80 border border-[#33353B] rounded-xl bg-[#191B21]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* ============================ MOBILE (< 1024px) ============================ */}
      <div className="lg:hidden space-y-4">
        {/* Mobile header */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[22px] font-bold text-[#f8fafc]">Jackpot &amp; Rewards</h1>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#64748b]">
              <span className="font-semibold text-[#d3c5ac]">{activeDraw?.quarter_label || 'Quarterly Round'}</span>
              <span aria-hidden="true">·</span>
              <span>CSPRNG Prize Pool</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => loadAll(true)}
            disabled={refreshing}
            aria-label="Refresh jackpot data"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#1f232d] bg-[#1d1f26] text-[#f8fafc] active:opacity-80 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Live winner ticker */}
        <div className="flex items-center gap-2 rounded-xl bg-[#1d1f26] px-3 py-2">
          <Megaphone className="h-4 w-4 shrink-0 text-[#ffd87f]" />
          <p className="min-w-0 flex-1 truncate text-[11px] text-[#94a3b8]">
            {jackpot?.recentParticipants && jackpot.recentParticipants.length > 0
              ? jackpot.recentParticipants
                  .slice(0, 4)
                  .map((p) => `${p.user_name} · ${p.ticket_count} ${p.ticket_count === 1 ? 'ticket' : 'tickets'}`)
                  .join('   •   ')
              : `${jackpot?.uniqueParticipantsCount ?? 0} participant${
                  (jackpot?.uniqueParticipantsCount ?? 0) === 1 ? '' : 's'
                } entered ${activeDraw?.quarter_label ?? 'this round'}`}
          </p>
        </div>

        {/* Load error */}
        {loadError && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#f6465d]/30 bg-[#f6465d]/10 px-4 py-3 text-xs text-[#f6465d]">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </span>
            <button
              type="button"
              onClick={() => loadAll(true)}
              className="shrink-0 rounded-md border border-[#f6465d]/40 bg-[#282a30] px-3 py-1 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {/* Action error banner */}
        {banner?.type === 'error' && (
          <div className="flex items-start gap-2 rounded-xl border border-[#f6465d]/30 bg-[#f6465d]/10 px-3 py-2.5 text-[11px] text-[#f6465d]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="flex-1 leading-relaxed">{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="shrink-0 font-semibold">
              Dismiss
            </button>
          </div>
        )}

        {/* Prize hero */}
        <div className="rounded-2xl border border-[#f0b90b]/35 bg-gradient-to-b from-[#2b2210] to-[#181a20] p-4">
          <div className="flex items-center justify-between gap-2">
            <MStatusPill
              label={!activeDraw ? 'Round Pending' : countdown.expired ? 'Round Settling' : `${activeDraw.quarter_label} LIVE`}
              tone="gold"
              icon={<Trophy className="h-3 w-3" />}
            />
            <MStatusPill label="Provably Fair" tone="green" icon={<ShieldCheck className="h-3 w-3" />} />
          </div>

          <div className="mt-3 text-center">
            <div className="text-[12px] text-[#d3c5ac]">Guaranteed Prize Pool</div>
            <div className="text-[32px] font-bold leading-tight font-mono-tabular text-[#ffd87f]">
              ${formatUsd(totalPool)}
            </div>
            <div className="text-[11px] text-[#94a3b8]">USDT · Auto payout at countdown zero</div>
          </div>

          <div className="mt-3 grid grid-cols-4 gap-2">
            {[
              { label: 'Days', value: countdown.days },
              { label: 'Hours', value: countdown.hours },
              { label: 'Mins', value: countdown.minutes },
              { label: 'Secs', value: countdown.seconds },
            ].map((unit) => (
              <div key={unit.label} className="rounded-lg bg-[#181a20] py-2 text-center">
                <div className="text-lg font-bold font-mono-tabular text-[#f8fafc]">
                  {String(unit.value).padStart(2, '0')}
                </div>
                <div className="text-[9px] font-bold uppercase text-[#64748b]">{unit.label}</div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between rounded-lg bg-[#181a20] px-3 py-2 text-xs">
            <span className="text-[#94a3b8]">
              Your Entries: <span className="font-bold text-[#f8fafc]">{myActiveTicketCount} Tickets</span>
            </span>
            <span className="font-bold text-[#3fe397]">Win {currentOddsPct.toFixed(2)}%</span>
          </div>

          <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-lg bg-[#181a20] px-2.5 py-2">
              <div className="text-[#64748b]">Base Seed {seedSharePct.toFixed(0)}%</div>
              <div className="font-mono-tabular font-bold text-[#ffd87f]">${formatUsd(basePoolUsd)}</div>
            </div>
            <div className="rounded-lg bg-[#181a20] px-2.5 py-2">
              <div className="text-[#64748b]">Ticket Boost {boostSharePct.toFixed(0)}%</div>
              <div className="font-mono-tabular font-bold text-[#3fe397]">+${formatUsd(ticketContributionUsd)}</div>
            </div>
          </div>
        </div>

        {/* Success state (TicketSuccess styling) */}
        {banner?.type === 'success' && (
          <>
            <MCard highlighted className="space-y-3 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#3fe397] text-[#0b0e11]">
                <Check className="h-7 w-7" />
              </div>
              <MStatusPill label="Confirmed on Chain" tone="green" icon={<ShieldCheck className="h-3 w-3" />} />
              <div className="text-lg font-bold text-[#f8fafc]">Payment Successful!</div>
              <p className="text-[13px] text-[#94a3b8]">
                Your {parsedCount} Jackpot ticket{parsedCount === 1 ? '' : 's'} are locked and active for{' '}
                {activeDraw?.quarter_label ?? 'this round'}.
              </p>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#181a20] px-3 py-2 text-xs font-semibold text-[#f8fafc]">
                <Wallet className="h-4 w-4 text-[#ffd87f]" />
                Debited from Main Balance: ${formatUsd(totalCost)} USDT
              </div>
            </MCard>

            <div className="rounded-2xl border border-[#1f232d] bg-[#1d1f26] p-4">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[15px] font-bold text-[#f8fafc]">Allocated Tickets ({parsedCount})</span>
                {jackpot?.myTickets?.[0]?.ticket_numbers && jackpot.myTickets[0].ticket_numbers.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        'mob-success',
                        (jackpot?.myTickets?.[0]?.ticket_numbers ?? []).map((n) => `#${n}`).join(', ')
                      )
                    }
                    className="inline-flex min-h-[44px] items-center gap-1 text-[12px] font-bold text-[#f0b90b]"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copiedKey === 'mob-success' ? 'Copied' : 'Copy All'}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(jackpot?.myTickets?.[0]?.ticket_numbers ?? []).slice(0, 8).map((num) => (
                  <span
                    key={num}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#1f232d] bg-[#181a20] px-2 py-1 text-[11px] font-bold font-mono-tabular text-[#f8fafc]"
                  >
                    <Ticket className="h-3 w-3 text-[#3fe397]" />
                    #{num}
                  </span>
                ))}
              </div>
              <div className="mt-3 border-t border-[#1f232d] pt-1">
                <MInfoRow label="Receipt / Order ID" value={shortenHash(jackpot?.myTickets?.[0]?.id)} />
                <MInfoRow label="Timestamp" value={formatDateTime(jackpot?.myTickets?.[0]?.created_at)} />
                <MInfoRow label="Package" value={`${parsedCount} × $${formatUsd(ticketPrice)}`} />
                <MInfoRow label="Net Deducted" value={`${formatUsd(totalCost)} USDT`} valueColor="#ffd87f" />
                <MInfoRow label="VRF Seed Hash" value={shortenHash(activeDraw?.draw_hash)} />
              </div>
            </div>
          </>
        )}

        {/* Get lucky tickets */}
        <MCard highlighted>
          <form onSubmit={handleBuyTickets} className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-[#3fe397]" />
                <span className="text-[15px] font-bold text-[#f8fafc]">Get Lucky Tickets</span>
              </div>
              <span className="text-[11px] text-[#94a3b8]">Main: ${formatUsd(availableMainBalance)}</span>
            </div>
            <p className="text-[11px] text-[#64748b]">
              1 Ticket = ${formatUsd(ticketPrice)} USDT · Instant on-chain allocation
            </p>

            <div className="grid grid-cols-3 gap-2">
              {[1, 5, 10, 25, 50, 100].map((preset) => {
                const active = parsedCount === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTicketCount(String(preset))}
                    className={`min-h-[64px] rounded-xl border px-2 py-2 text-center transition-colors ${
                      active ? 'border-[#f0b90b] bg-[#f0b90b]/15' : 'border-[#1f232d] bg-[#181a20]'
                    }`}
                  >
                    <div className={`text-[15px] font-bold ${active ? 'text-[#ffd87f]' : 'text-[#f8fafc]'}`}>
                      {preset} Tkts
                    </div>
                    <div
                      className={`mt-0.5 text-[11px] font-mono-tabular ${active ? 'text-[#3fe397]' : 'text-[#94a3b8]'}`}
                    >
                      ${formatUsd(preset * ticketPrice)}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[13px] text-[#94a3b8]">Quantity</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleStepQuantity(-1)}
                  disabled={parsedCount <= 1}
                  aria-label="Decrease ticket quantity"
                  className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#1f232d] bg-[#282a30] text-[#f8fafc] active:opacity-80 disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-[28px] text-center text-[15px] font-bold font-mono-tabular text-[#f8fafc]">
                  {parsedCount}
                </span>
                <button
                  type="button"
                  onClick={() => handleStepQuantity(1)}
                  disabled={parsedCount >= 100}
                  aria-label="Increase ticket quantity"
                  className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#1f232d] bg-[#282a30] text-[#f8fafc] active:opacity-80 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-[#1f232d] pt-3">
              <div>
                <div className="text-[13px] text-[#94a3b8]">Total Payable</div>
                <div className="text-[11px] font-mono-tabular text-[#64748b]">
                  Win {currentOddsPct.toFixed(2)}% →{' '}
                  <span className="text-[#3fe397]">{projectedOddsPct.toFixed(2)}%</span>
                </div>
              </div>
              <span className="text-[18px] font-bold font-mono-tabular text-[#ffd87f]">${formatUsd(totalCost)}</span>
            </div>

            {maxAffordableTickets > 0 && parsedCount !== maxAffordableTickets && (
              <button
                type="button"
                onClick={() => setTicketCount(String(maxAffordableTickets))}
                className="flex min-h-[44px] w-full items-center justify-center rounded-lg border border-[#1f232d] bg-[#181a20] text-[11px] font-semibold text-[#94a3b8]"
              >
                Max affordable: {maxAffordableTickets} tickets
              </button>
            )}

            <MButton
              type="submit"
              variant="gold"
              className="w-full"
              disabled={!activeDraw || parsedCount < 1 || totalCost > availableMainBalance || submitting}
              icon={<Ticket className="h-4 w-4" />}
              label={
                submitting
                  ? 'Minting Tickets...'
                  : !activeDraw
                  ? 'Round Settling — Please Wait'
                  : totalCost > availableMainBalance
                  ? `Insufficient Balance (Need $${formatUsd(totalCost)})`
                  : `Buy ${parsedCount} Ticket${parsedCount === 1 ? '' : 's'} · $${formatUsd(totalCost)}`
              }
            />
          </form>
        </MCard>

        {/* Ticket history */}
        <div className="space-y-2">
          <MSectionHeader title="My Tickets" subtitle={`${jackpot?.myTickets.length ?? 0} purchased this cycle`} />
          <div className="grid grid-cols-4 gap-1.5">
            {(['ALL', 'ACTIVE', 'WON', 'LOST'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setMyTicketFilter(st)}
                className={`min-h-[44px] rounded-lg border text-[11px] font-semibold transition-colors ${
                  myTicketFilter === st
                    ? 'border-[#f0b90b] bg-[#f0b90b]/15 text-[#f0b90b]'
                    : 'border-[#1f232d] bg-[#181a20] text-[#94a3b8]'
                }`}
              >
                {st === 'ALL' ? 'All' : st === 'LOST' ? 'Closed' : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
          </div>

          <div className="overflow-hidden rounded-2xl border border-[#1f232d] bg-[#1d1f26]">
            {filteredMyTickets.length === 0 ? (
              <div className="space-y-3 px-4 py-8 text-center">
                <p className="text-xs text-[#94a3b8]">
                  {normalizedQuery || myTicketFilter !== 'ALL'
                    ? 'No tickets match your current filter.'
                    : 'You have not minted any tickets for this quarterly draw yet.'}
                </p>
                {normalizedQuery || myTicketFilter !== 'ALL' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setMyTicketFilter('ALL');
                    }}
                    className="min-h-[44px] rounded-lg border border-[#1f232d] bg-[#282a30] px-4 text-xs font-semibold text-[#f8fafc]"
                  >
                    Clear Filters
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setTicketCount('5')}
                    className="min-h-[44px] rounded-lg bg-[#f0b90b] px-4 text-xs font-bold text-[#0b0e11]"
                  >
                    Mint First Ticket
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#1f232d]">
                {filteredMyTickets.map((t) => {
                  const nums = t.ticket_numbers || [];
                  return (
                    <div key={`mob-hist-${t.id}`} className="space-y-2 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold font-mono-tabular text-[#f8fafc]">{t.id}</div>
                          <div className="mt-0.5 truncate text-[11px] font-mono-tabular text-[#64748b]">
                            {t.quarter_label} · {formatDateTime(t.created_at)}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          {t.status === 'WON' ? (
                            <MStatusPill label={`WON +$${formatUsd(t.prize_won)}`} tone="green" />
                          ) : t.status === 'LOST' ? (
                            <MStatusPill label="Closed" tone="neutral" />
                          ) : (
                            <MStatusPill label="Active" tone="gold" />
                          )}
                          <div className="text-[11px] font-mono-tabular text-[#d3c5ac]">
                            {t.ticket_count}x · ${formatUsd(t.cost_usd)}
                          </div>
                        </div>
                      </div>
                      {nums.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {nums.slice(0, 8).map((num) => {
                            const isWinNum = t.status === 'WON' && t.winning_ticket_number === num;
                            return (
                              <span
                                key={num}
                                className={`inline-flex items-center rounded-lg border px-2 py-1 text-[11px] font-bold font-mono-tabular ${
                                  isWinNum
                                    ? 'border-[#f0b90b]/35 bg-[#f0b90b]/15 text-[#ffd87f]'
                                    : 'border-[#1f232d] bg-[#181a20] text-[#f8fafc]'
                                }`}
                              >
                                #{num}
                              </span>
                            );
                          })}
                          {nums.length > 8 && (
                            <button
                              type="button"
                              onClick={() => handleCopyText(`mobhist-${t.id}`, nums.map((n) => `#${n}`).join(', '))}
                              className="text-[11px] font-semibold text-[#f0b90b]"
                            >
                              {copiedKey === `mobhist-${t.id}` ? 'Copied all' : `+${nums.length - 8} more (Copy)`}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Provably fair */}
        <MCard className="space-y-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#3fe397]" />
            <span className="text-[13px] font-bold text-[#f8fafc]">Provably Fair · On-chain RNG</span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#94a3b8]">
            Every winner is selected by a cryptographically secure RNG and settled with an immutable SHA-256 receipt.
          </p>
          <button
            type="button"
            onClick={() => handleCopyText('mob-seed', activeDraw?.draw_hash ?? jackpot?.history?.[0]?.draw_hash)}
            className="flex min-h-[44px] items-center justify-between rounded-lg bg-[#181a20] px-3 text-left"
          >
            <span className="truncate text-[11px] font-semibold font-mono-tabular text-[#f8fafc]">
              Seed: {shortenHash(activeDraw?.draw_hash ?? jackpot?.history?.[0]?.draw_hash)}
            </span>
            {copiedKey === 'mob-seed' ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-[#f0b90b]" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0 text-[#f0b90b]" />
            )}
          </button>
        </MCard>
      </div>

      {/* ============================ DESKTOP (>= 1024px) ============================ */}
      <div className="hidden lg:block space-y-5">
      {/* Slim Top Terminal Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#33353B]">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#E2E2EA] text-balance">
            Quarterly Grand Jackpot
          </h1>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#9B8F79]">
            <span className="font-semibold text-[#D3C5AC]">{activeDraw?.quarter_label || 'Quarterly Round'}</span>
            <span aria-hidden="true">·</span>
            <span>90-Day CSPRNG Prize Pool</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              Settlement: {activeDraw ? formatDateTime(activeDraw.draw_at) : 'TBA'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-xs text-[#9B8F79] font-mono-tabular">
            <Calendar className="w-3.5 h-3.5 text-[#F0B90B]" />
            {cycleElapsedPct.toFixed(1)}% elapsed
          </span>
          <button
            type="button"
            onClick={() => loadAll(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#33353B] bg-[#191B21] hover:bg-[#282A30] text-xs font-medium text-[#D3C5AC] hover:text-[#E2E2EA] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#9B8F79] ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {/* Error Recovery Surface */}
      {loadError && (
        <div className="px-4 py-3 rounded-xl border border-[#F6465D]/30 bg-[#F6465D]/10 text-xs text-[#F6465D] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => loadAll(true)}
            className="px-3 py-1 rounded-md bg-[#282A30] border border-[#F6465D]/40 text-[#F6465D] font-semibold hover:bg-[#33353B] transition-colors shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Action Confirmation / Error Banner */}
      {banner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#3FE397]'
              : 'bg-[#F6465D]/10 border-[#F6465D]/30 text-[#F6465D]'
          }`}
        >
          <span className="flex items-center gap-2 leading-relaxed">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#3FE397] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#F6465D] shrink-0" />
            )}
            <span>{banner.text}</span>
          </span>
          <button type="button" onClick={() => setBanner(null)} className="font-semibold hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Split Terminal Layout: Left 4-Col Sticky Order Desk | Right 8-Col Main Stage (Vault + KPIs + Tabbed Ledger) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* RIGHT 8 COLUMNS ON DESKTOP: MAIN STAGE */}
        <div className="xl:col-span-8 xl:order-2 space-y-6 min-w-0">
          {/* Vault Overview Card */}
          <section className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#33353B]">
              {/* Left 7/12: Prize Pool Hero & Donut Capital Breakdown */}
              <div className="md:col-span-7 p-6 flex flex-col justify-between gap-5">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#9B8F79]">
                    <Trophy className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
                    <span className="font-semibold text-[#E2E2EA]">{activeDraw?.title || 'Quarterly Grand Jackpot'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{jackpot?.uniqueParticipantsCount ?? 0} participants</span>
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="text-3xl sm:text-4xl font-bold font-mono-tabular tracking-tight text-[#E2E2EA]">
                      ${formatUsd(totalPool)}
                    </span>
                    <span className="text-xs font-semibold text-[#9B8F79]">USDT Prize Pool</span>
                  </div>
                </div>

                {/* SVG Radial Donut Gauge + Capital Split */}
                <div className="flex items-center gap-5 pt-4 border-t border-[#33353B]">
                  <div className="relative w-[88px] h-[88px] shrink-0">
                    <svg viewBox="0 0 88 88" className="w-full h-full -rotate-90">
                      <circle cx="44" cy="44" r={donutRadius} fill="none" stroke="#282A30" strokeWidth="9" />
                      {seedSharePct > 0 && (
                        <circle
                          cx="44"
                          cy="44"
                          r={donutRadius}
                          fill="none"
                          stroke="#F0B90B"
                          strokeWidth="9"
                          strokeDasharray={`${seedDash} ${donutCirc}`}
                          strokeDashoffset="0"
                        />
                      )}
                      {boostSharePct > 0 && (
                        <circle
                          cx="44"
                          cy="44"
                          r={donutRadius}
                          fill="none"
                          stroke="#3FE397"
                          strokeWidth="9"
                          strokeDasharray={`${boostDash} ${donutCirc}`}
                          strokeDashoffset={-seedDash}
                        />
                      )}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                      <span className="text-xs font-bold font-mono-tabular text-[#E2E2EA]">
                        {boostSharePct.toFixed(0)}%
                      </span>
                      <span className="text-xs font-medium text-[#9B8F79]">Boost</span>
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Guaranteed Base Seed ({seedSharePct.toFixed(1)}%)</span>
                      <span className="font-mono-tabular font-bold text-[#F0B90B]">${formatUsd(basePoolUsd)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9B8F79]">Ticket Sales Boost 80% ({boostSharePct.toFixed(1)}%)</span>
                      <span className="font-mono-tabular font-bold text-[#3FE397]">
                        +${formatUsd(ticketContributionUsd)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#33353B] text-xs text-[#9B8F79]">
                      <span>Total Tickets Minted</span>
                      <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                        {totalActiveTickets} {totalActiveTickets === 1 ? 'ticket' : 'tickets'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right 5/12: 2x2 Settlement Clock Matrix */}
              <div className="md:col-span-5 p-6 bg-[#1D1F26] flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#E2E2EA] inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
                    {countdown.expired ? 'Round Settling' : 'Draw Countdown'}
                  </span>
                  <span className="font-mono-tabular text-[#9B8F79]">{cycleElapsedPct.toFixed(1)}%</span>
                </div>

                <div className="grid grid-cols-2 border border-[#33353B] rounded-lg bg-[#191B21] divide-x divide-y divide-[#33353B] overflow-hidden">
                  {[
                    { label: 'Days', value: countdown.days },
                    { label: 'Hours', value: countdown.hours },
                    { label: 'Minutes', value: countdown.minutes },
                    { label: 'Seconds', value: countdown.seconds },
                  ].map((unit) => (
                    <div key={unit.label} className="py-2.5 px-3 text-center">
                      <div className="text-xl font-bold font-mono-tabular text-[#E2E2EA]">
                        {String(unit.value).padStart(2, '0')}
                      </div>
                      <div className="text-xs font-medium text-[#9B8F79]">{unit.label}</div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 w-full bg-[#282A30] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#F0B90B] transition-all duration-500"
                      style={{ width: `${cycleElapsedPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#9B8F79]">
                    <span>Auto Payout</span>
                    <span className="font-semibold text-[#3FE397]">Claimable Wallet</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom 4-Column Hairline KPI Footer */}
            <div className="border-t border-[#33353B] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#33353B] bg-[#1D1F26]">
              <div className="p-4">
                <div className="text-xs font-medium text-[#9B8F79]">My Active Tickets</div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-[#E2E2EA]">{myActiveTicketCount}</div>
                <div className="text-xs text-[#9B8F79] font-mono-tabular">
                  {myActiveTicketCount > 0 ? `$${formatUsd(myActiveTicketCount * ticketPrice)} committed` : 'No active tickets'}
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs font-medium text-[#9B8F79]">Win Probability</div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-[#F0B90B]">
                  {currentOddsPct.toFixed(2)}%
                </div>
                <div className="text-xs text-[#9B8F79] font-mono-tabular">
                  {myActiveTicketCount} / {totalActiveTickets} tickets
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs font-medium text-[#9B8F79]">Round Tickets Sold</div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-[#E2E2EA]">{totalActiveTickets}</div>
                <div className="text-xs text-[#9B8F79] font-mono-tabular">
                  {jackpot?.uniqueParticipantsCount ?? 0} participant{(jackpot?.uniqueParticipantsCount ?? 0) === 1 ? '' : 's'}
                </div>
              </div>
              <div className="p-4">
                <div className="text-xs font-medium text-[#9B8F79]">All-Time Awarded</div>
                <div className="mt-1 text-lg font-bold font-mono-tabular text-[#3FE397]">
                  ${formatUsd(jackpot?.totalPrizesWonAllTime ?? 0)}
                </div>
                <div className="text-xs text-[#9B8F79] font-mono-tabular">
                  {jackpot?.history.length ?? 0} settled rounds
                </div>
              </div>
            </div>
          </section>

          {/* Main Stage Tabbed Workbench */}
          <section className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
            {/* Row 1: Full-Width Tab Navigation Bar */}
            <div className="px-5 pt-3 border-b border-[#33353B] flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
              {(
                [
                  ['MY_TICKETS', `My Tickets (${jackpot?.myTickets.length ?? 0})`],
                  ['LIVE_FEED', `Live Feed (${jackpot?.recentParticipants.length ?? 0})`],
                  ['LEADERBOARD', `Leaderboard (${jackpot?.leaderboard?.length ?? 0})`],
                  ['WINNERS', `Past Winners (${jackpot?.history.length ?? 0})`],
                  ['RULES', 'Rules & Math'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStageTab(key)}
                  className={`pb-3 border-b-2 font-medium transition-colors whitespace-nowrap shrink-0 ${
                    stageTab === key
                      ? 'border-[#F0B90B] text-[#E2E2EA] font-semibold'
                      : 'border-transparent text-[#9B8F79] hover:text-[#E2E2EA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Row 2: Dedicated Filter & Search Utility Sub-Bar */}
            {stageTab !== 'RULES' && (
              <div className="px-5 py-2.5 bg-[#1D1F26] border-b border-[#33353B] flex flex-wrap items-center justify-between gap-3">
                {stageTab === 'MY_TICKETS' ? (
                  <div className="flex items-center gap-1 p-0.5 bg-[#282A30] rounded-lg">
                    {(['ALL', 'ACTIVE', 'WON', 'LOST'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setMyTicketFilter(st)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          myTicketFilter === st
                            ? 'bg-[#F0B90B] text-[#111319] font-bold'
                            : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                        }`}
                      >
                        {st === 'ALL' ? 'All' : st === 'LOST' ? 'Closed' : st.charAt(0) + st.slice(1).toLowerCase()}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="text-xs font-medium text-[#9B8F79]">
                    {stageTab === 'LIVE_FEED'
                      ? `Showing ${filteredRecentParticipants.length} active round entries`
                      : stageTab === 'LEADERBOARD'
                      ? `Showing ${filteredLeaderboard.length} ranked participants`
                      : `Showing ${filteredWinners.length} settled quarterly draws`}
                  </span>
                )}

                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#9B8F79] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      stageTab === 'MY_TICKETS'
                        ? 'Search ticket ID or #number...'
                        : stageTab === 'LIVE_FEED'
                        ? 'Search participant, UID, or #number...'
                        : stageTab === 'LEADERBOARD'
                        ? 'Search participant or UID...'
                        : 'Search quarter, winner, or #number...'
                    }
                    className="w-full h-11 lg:h-8 pl-8 pr-2.5 text-xs bg-[#282A30] border border-[#33353B] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
              </div>
            )}

            {/* TAB: MY TICKETS */}
            {stageTab === 'MY_TICKETS' && (
              <>
                <div className="md:hidden divide-y divide-[#2B3139]">
                  {filteredMyTickets.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs space-y-3">
                      <div className="text-[#9B8F79]">
                        {normalizedQuery || myTicketFilter !== 'ALL'
                          ? 'No jackpot tickets match your current filter.'
                          : 'You have not minted any tickets for this quarterly draw yet.'}
                      </div>
                      {normalizedQuery || myTicketFilter !== 'ALL' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setMyTicketFilter('ALL');
                          }}
                          className="px-3 py-2 rounded-lg border border-[#33353B] bg-[#282A30] text-xs font-semibold text-[#E2E2EA]"
                        >
                          Clear Filters
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => focusMintDesk(5)}
                          className="px-4 py-2 rounded-lg bg-[#00C77E] text-white text-xs font-semibold"
                        >
                          Mint First Ticket
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredMyTickets.map((t) => {
                      const nums = t.ticket_numbers || [];
                      return (
                        <div key={`mob-tkt-${t.id}`} className="p-4 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-mono-tabular font-semibold text-[#E2E2EA] truncate">
                                {t.id} · {t.quarter_label}
                              </div>
                              <div className="text-xs font-mono-tabular text-[#9B8F79]">{formatDateTime(t.created_at)}</div>
                            </div>
                            <div className="text-right font-mono-tabular shrink-0">
                              {t.status === 'WON' ? (
                                <span className="text-xs font-bold text-[#3FE397]">WON +${formatUsd(t.prize_won)}</span>
                              ) : t.status === 'LOST' ? (
                                <span className="text-xs font-semibold text-[#9B8F79]">Closed</span>
                              ) : (
                                <span className="text-xs font-semibold text-[#F0B90B]">Active</span>
                              )}
                              <div className="text-xs text-[#D3C5AC]">
                                {t.ticket_count}x · ${formatUsd(t.cost_usd)}
                              </div>
                            </div>
                          </div>
                          {nums.length > 0 && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-xs bg-[#1D1F26] rounded-lg p-2.5">
                              {nums.slice(0, 6).map((num) => (
                                <span
                                  key={num}
                                  className={t.status === 'WON' && t.winning_ticket_number === num ? 'font-bold text-[#3FE397]' : 'text-[#D3C5AC]'}
                                >
                                  #{num}
                                </span>
                              ))}
                              {nums.length > 6 && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(`tkt-${t.id}`, nums.map((n) => `#${n}`).join(', '))}
                                  className="text-[#F0B90B] font-medium"
                                >
                                  {copiedKey === `tkt-${t.id}` ? 'Copied all' : `+${nums.length - 6} more (Copy)`}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                      <th className="py-2.5 px-5">Ticket ID · Assigned Numbers</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Cost</th>
                      <th className="py-2.5 px-5 text-right">Status / Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#33353B] text-xs">
                    {filteredMyTickets.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-12 px-5 text-center">
                          <div className="text-[#9B8F79]">
                            {normalizedQuery || myTicketFilter !== 'ALL'
                              ? 'No jackpot tickets match your current filter.'
                              : 'You have not minted any tickets for this quarterly draw yet.'}
                          </div>
                          <div className="mt-3">
                            {normalizedQuery || myTicketFilter !== 'ALL' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSearchQuery('');
                                  setMyTicketFilter('ALL');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-[#33353B] bg-[#282A30] text-xs font-semibold text-[#E2E2EA] hover:bg-[#33353B] transition-colors"
                              >
                                Clear Filters
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => focusMintDesk(5)}
                                className="px-3.5 py-1.5 rounded-lg bg-[#00C77E] hover:bg-[#00A96B] text-white text-xs font-semibold transition-colors"
                              >
                                Mint First Ticket
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ) : (
                      filteredMyTickets.map((t) => {
                        const nums = t.ticket_numbers || [];
                        return (
                          <tr key={t.id} className="hover:bg-[#282A30]/70 transition-colors">
                            <td className="py-3 px-5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono-tabular font-semibold text-[#E2E2EA]">{t.id}</span>
                                <span className="text-[#4A4D55]" aria-hidden="true">·</span>
                                <span className="text-[#9B8F79]">{t.quarter_label}</span>
                                <span className="text-[#4A4D55]" aria-hidden="true">·</span>
                                <span className="font-mono-tabular text-[#9B8F79]">{formatDateTime(t.created_at)}</span>
                              </div>
                              {nums.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tabular text-xs">
                                  {nums.slice(0, 8).map((num) => {
                                    const isWinNum = t.status === 'WON' && t.winning_ticket_number === num;
                                    return (
                                      <span
                                        key={num}
                                        className={
                                          isWinNum
                                            ? 'font-bold text-[#3FE397] underline decoration-[#3FE397] underline-offset-2'
                                            : 'text-[#D3C5AC]'
                                        }
                                      >
                                        #{num}
                                      </span>
                                    );
                                  })}
                                  {nums.length > 8 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCopyText(`tkt-${t.id}`, nums.map((n) => `#${n}`).join(', '))
                                      }
                                      className="text-[#F0B90B] hover:underline font-medium"
                                      title="Copy all ticket numbers"
                                    >
                                      {copiedKey === `tkt-${t.id}` ? 'Copied all' : `+${nums.length - 8} more (Copy all)`}
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                              {t.ticket_count}x
                            </td>
                            <td className="py-3 px-4 text-right font-mono-tabular text-[#D3C5AC] whitespace-nowrap">
                              ${formatUsd(t.cost_usd)}
                            </td>
                            <td className="py-3 px-5 text-right font-mono-tabular font-semibold whitespace-nowrap">
                              {t.status === 'WON' ? (
                                <div>
                                  <div className="text-[#3FE397]">WON +${formatUsd(t.prize_won)}</div>
                                  {t.winning_ticket_number && (
                                    <div className="text-xs font-normal text-[#3FE397]">
                                      Ticket #{t.winning_ticket_number}
                                    </div>
                                  )}
                                </div>
                              ) : t.status === 'LOST' ? (
                                <span className="text-[#9B8F79]">Closed</span>
                              ) : (
                                <span className="text-[#F0B90B]">Active</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
                </div>
              </>
            )}

            {/* TAB: LIVE ROUND FEED */}
            {stageTab === 'LIVE_FEED' && (
              <>
                <div className="md:hidden divide-y divide-[#2B3139]">
                  {filteredRecentParticipants.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                      {normalizedQuery
                        ? 'No live entries match your search.'
                        : 'No tickets purchased yet for this quarterly cycle.'}
                    </div>
                  ) : (
                    filteredRecentParticipants.map((p) => (
                      <div key={`mob-feed-${p.id}`} className={`p-4 space-y-1.5 ${p.is_me ? 'bg-[#F0B90B]/8' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#E2E2EA] truncate">{p.user_name}</div>
                            {p.uid && <div className="text-xs font-mono-tabular text-[#9B8F79]">{p.uid}</div>}
                          </div>
                          <div className="text-right font-mono-tabular shrink-0">
                            <div className="text-xs font-bold text-[#F0B90B]">
                              {p.ticket_count}x · ${formatUsd(p.cost_usd)}
                            </div>
                            <div className="text-xs text-[#9B8F79]">{formatDateTime(p.created_at)}</div>
                          </div>
                        </div>
                        {p.ticket_numbers && p.ticket_numbers.length > 0 && (
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs font-mono-tabular text-[#D3C5AC]">
                            {p.ticket_numbers.slice(0, 5).map((num) => (
                              <span key={num}>#{num}</span>
                            ))}
                            {p.ticket_numbers.length > 5 && (
                              <span className="text-[#9B8F79]">+{p.ticket_numbers.length - 5} more</span>
                            )}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                      <th className="py-2.5 px-5">Participant</th>
                      <th className="py-2.5 px-4">Ticket Numbers</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-5 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#33353B] text-xs">
                    {filteredRecentParticipants.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 px-5 text-center text-[#9B8F79]">
                          {normalizedQuery
                            ? 'No live entries match your search.'
                            : 'No tickets purchased yet for this quarterly cycle.'}
                        </td>
                      </tr>
                    ) : (
                      filteredRecentParticipants.map((p) => (
                        <tr key={p.id} className={p.is_me ? 'bg-[#F0B90B]/8 hover:bg-[#F0B90B]/12' : 'hover:bg-[#282A30]/70'}>
                          <td className="py-3 px-5">
                            <div className="font-medium text-[#E2E2EA]">{p.user_name}</div>
                            {p.uid && <div className="text-xs font-mono-tabular text-[#9B8F79]">{p.uid}</div>}
                          </td>
                          <td className="py-3 px-4">
                            {p.ticket_numbers && p.ticket_numbers.length > 0 ? (
                              <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-xs font-mono-tabular text-[#D3C5AC]">
                                {p.ticket_numbers.slice(0, 5).map((num) => (
                                  <span key={num}>#{num}</span>
                                ))}
                                {p.ticket_numbers.length > 5 && (
                                  <span className="text-[#9B8F79]">+{p.ticket_numbers.length - 5} more</span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[#9B8F79]">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#F0B90B] whitespace-nowrap">
                            {p.ticket_count}x
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular text-[#E2E2EA] whitespace-nowrap">
                            ${formatUsd(p.cost_usd)}
                          </td>
                          <td className="py-3 px-5 text-right font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                            {formatDateTime(p.created_at)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>
              </>
            )}

            {/* TAB: LEADERBOARD */}
            {stageTab === 'LEADERBOARD' && (
              <>
                <div className="md:hidden divide-y divide-[#2B3139]">
                  {filteredLeaderboard.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                      {normalizedQuery
                        ? 'No leaderboard participants match your search.'
                        : 'No active round leaderboard entries yet.'}
                    </div>
                  ) : (
                    filteredLeaderboard.map((entry) => (
                      <div key={`mob-lb-${entry.rank}-${entry.uid}`} className={`p-4 flex items-center justify-between gap-3 ${entry.is_me ? 'bg-[#F0B90B]/8' : ''}`}>
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="font-mono-tabular font-bold text-sm text-[#F0B90B] shrink-0">#{entry.rank}</span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#E2E2EA] truncate">{entry.user_name}</div>
                            <div className="text-xs font-mono-tabular text-[#9B8F79]">{entry.uid}</div>
                          </div>
                        </div>
                        <div className="text-right font-mono-tabular shrink-0">
                          <div className="text-xs font-bold text-[#F0B90B]">
                            {entry.ticket_count} tkt · ${formatUsd(entry.cost_usd)}
                          </div>
                          <div className="text-xs text-[#E2E2EA]">{entry.entry_share_pct.toFixed(2)}% pool</div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                      <th className="py-2.5 px-5 w-14">Rank</th>
                      <th className="py-2.5 px-4">Participant</th>
                      <th className="py-2.5 px-4 text-right">Tickets</th>
                      <th className="py-2.5 px-4 text-right">Spent</th>
                      <th className="py-2.5 px-5 text-right">Pool Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#33353B] text-xs">
                    {filteredLeaderboard.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-12 px-5 text-center text-[#9B8F79]">
                          {normalizedQuery
                            ? 'No leaderboard participants match your search.'
                            : 'No active round leaderboard entries yet.'}
                        </td>
                      </tr>
                    ) : (
                      filteredLeaderboard.map((entry) => (
                        <tr
                          key={`${entry.rank}-${entry.uid}`}
                          className={entry.is_me ? 'bg-[#F0B90B]/8 hover:bg-[#F0B90B]/12' : 'hover:bg-[#282A30]/70'}
                        >
                          <td className="py-3 px-5 font-mono-tabular font-bold text-[#F0B90B]">#{entry.rank}</td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#E2E2EA]">{entry.user_name}</div>
                            <div className="text-xs font-mono-tabular text-[#9B8F79]">{entry.uid}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#F0B90B]">
                            {entry.ticket_count}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular text-[#E2E2EA]">
                            ${formatUsd(entry.cost_usd)}
                          </td>
                          <td className="py-3 px-5 text-right">
                            <div className="inline-flex items-center justify-end gap-2.5 min-w-[130px]">
                              <div className="w-16 h-1.5 bg-[#282A30] rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#F0B90B]"
                                  style={{ width: `${Math.min(100, entry.entry_share_pct)}%` }}
                                />
                              </div>
                              <span className="font-mono-tabular font-semibold text-[#E2E2EA] w-12 text-right">
                                {entry.entry_share_pct.toFixed(2)}%
                              </span>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>
              </>
            )}

            {/* TAB: PAST WINNERS */}
            {stageTab === 'WINNERS' && (
              <>
                <div className="md:hidden divide-y divide-[#2B3139]">
                  {filteredWinners.length === 0 ? (
                    <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                      {normalizedQuery ? 'No past draw records match your search.' : 'No completed quarterly draws yet.'}
                    </div>
                  ) : (
                    filteredWinners.map((d) => (
                      <div key={`mob-win-${d.id}`} className="p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-xs font-bold text-[#E2E2EA]">{d.quarter_label}</div>
                            <div className="text-xs text-[#9B8F79]">{d.title || 'Quarterly Jackpot'}</div>
                          </div>
                          <div className="text-right font-mono-tabular">
                            <div className="text-sm font-bold text-[#3FE397]">${formatUsd(d.prize_pool)}</div>
                            <div className="text-xs text-[#9B8F79]">{d.tickets_sold ?? 0} tickets</div>
                          </div>
                        </div>
                        <div className="bg-[#1D1F26] rounded-lg p-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-[#E2E2EA] truncate">{d.winner_name || 'Verified Winner'}</div>
                            {d.winning_ticket_number && (
                              <div className="font-mono-tabular font-semibold text-[#3FE397]">
                                Ticket #{d.winning_ticket_number}
                              </div>
                            )}
                          </div>
                          <div className="text-right font-mono-tabular text-[#9B8F79] shrink-0">
                            {formatDateTime(d.draw_at)}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                      <th className="py-2.5 px-5">Quarter · Round</th>
                      <th className="py-2.5 px-4 text-right">Tickets</th>
                      <th className="py-2.5 px-4 text-right">Final Pool</th>
                      <th className="py-2.5 px-4">Verified Winner</th>
                      <th className="py-2.5 px-4">SHA-256 Proof</th>
                      <th className="py-2.5 px-5 text-right">Settled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#33353B] text-xs">
                    {filteredWinners.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 px-5 text-center text-[#9B8F79]">
                          {normalizedQuery
                            ? 'No past draw records match your search.'
                            : 'No completed quarterly draws yet.'}
                        </td>
                      </tr>
                    ) : (
                      filteredWinners.map((d) => (
                        <tr key={d.id} className="hover:bg-[#282A30]/70">
                          <td className="py-3 px-5">
                            <div className="font-semibold text-[#E2E2EA]">{d.quarter_label}</div>
                            <div className="text-xs text-[#9B8F79]">{d.title || 'Quarterly Jackpot'}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular text-[#D3C5AC]">
                            {d.tickets_sold ?? 0}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-bold text-[#3FE397] whitespace-nowrap">
                            ${formatUsd(d.prize_pool)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#E2E2EA]">{d.winner_name || 'Verified Winner'}</div>
                            <div className="font-mono-tabular text-[#9B8F79]">{d.winner_email || '—'}</div>
                            {d.winning_ticket_number && (
                              <div className="mt-0.5 text-xs font-mono-tabular font-semibold text-[#3FE397]">
                                Winning Ticket #{d.winning_ticket_number}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {d.draw_hash ? (
                              <button
                                type="button"
                                onClick={() => handleCopyText(`hash-${d.id}`, d.draw_hash)}
                                title={d.draw_hash}
                                className="inline-flex items-center gap-1.5 font-mono-tabular text-[#D3C5AC] hover:text-[#F0B90B] transition-colors"
                              >
                                <span>{shortenHash(d.draw_hash)}</span>
                                {copiedKey === `hash-${d.id}` ? (
                                  <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                                )}
                              </button>
                            ) : (
                              <span className="font-mono-tabular text-[#9B8F79]">—</span>
                            )}
                          </td>
                          <td className="py-3 px-5 text-right font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                            {formatDateTime(d.draw_at)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                </div>
              </>
            )}

            {/* TAB: RULES & LIVE FORMULAS */}
            {stageTab === 'RULES' && (
              <div className="divide-y divide-[#33353B]">
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#33353B]">
                  <div className="divide-y divide-[#33353B]">
                    <div className="p-5 space-y-1.5">
                      <div className="text-xs font-semibold text-[#F0B90B]">01. Pool Funding Architecture (80 / 20)</div>
                      <h3 className="text-sm font-semibold text-[#E2E2EA]">Guaranteed Base Seed + Ticket Growth</h3>
                      <p className="text-xs text-[#9B8F79] leading-relaxed">
                        Every quarterly round opens with a guaranteed USDT seed pool. 80% of every ticket purchase is
                        credited directly to the prize pool while 20% funds treasury and security reserves.
                      </p>
                    </div>
                    <div className="p-5 space-y-1.5">
                      <div className="text-xs font-semibold text-[#F0B90B]">02. Direct Ticket Weighting</div>
                      <h3 className="text-sm font-semibold text-[#E2E2EA]">1 Purchased Ticket = 1 Draw Entry</h3>
                      <p className="text-xs text-[#9B8F79] leading-relaxed">
                        Every ticket you purchase assigns a unique 6-digit number and equals exactly 1 weighted entry
                        in the draw pool. Only purchased tickets count toward draw odds and settlement.
                      </p>
                    </div>
                  </div>
                  <div className="divide-y divide-[#33353B]">
                    <div className="p-5 space-y-1.5">
                      <div className="text-xs font-semibold text-[#F0B90B]">03. Automated 90-Day Settlement</div>
                      <h3 className="text-sm font-semibold text-[#E2E2EA]">Zero-Delay Claimable Wallet Payout</h3>
                      <p className="text-xs text-[#9B8F79] leading-relaxed">
                        At cycle maturity, a server-side cryptographically secure RNG selects one winning ticket, credits
                        100% of the prize pool directly to the winner&apos;s Claimable Wallet, and opens the next quarter.
                      </p>
                    </div>
                    <div className="p-5 space-y-1.5">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F0B90B]">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>04. SHA-256 Audit Verification</span>
                      </div>
                      <h3 className="text-sm font-semibold text-[#E2E2EA]">Deterministic Settlement Receipt</h3>
                      <p className="text-xs text-[#9B8F79] leading-relaxed">
                        Completed draws store an immutable SHA-256 hash derived from Round ID, Winner ID, Winning Ticket
                        Number, Final Pool Value, Execution Timestamp, and Total Pool Size.
                      </p>
                    </div>
                  </div>
                </div>

                <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#1D1F26] text-xs">
                  <div>
                    <div className="text-[#9B8F79] font-medium">Live Prize Pool Formula</div>
                    <div className="mt-1 font-mono-tabular font-semibold text-[#E2E2EA]">
                      ${formatUsd(basePoolUsd)} + (Sales × 80%) = ${formatUsd(totalPool)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#9B8F79] font-medium">Your Win Probability Formula</div>
                    <div className="mt-1 font-mono-tabular font-semibold text-[#F0B90B]">
                      {myActiveTicketCount} ÷ {totalActiveTickets || 0} = {currentOddsPct.toFixed(2)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[#9B8F79] font-medium">Current Selection Split</div>
                    <div className="mt-1 font-mono-tabular font-semibold text-[#E2E2EA]">
                      80% Pool (${formatUsd(poolContribution)}) · 20% Reserve (${formatUsd(treasuryFee)})
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* LEFT 4 COLUMNS ON DESKTOP: STICKY TRADING-STYLE TICKET ORDER SIDEBAR */}
        <aside className="xl:col-span-4 xl:order-1 xl:sticky xl:top-20">
          <form
            onSubmit={handleBuyTickets}
            className="border border-[#33353B] rounded-xl bg-[#191B21] p-5 space-y-5"
          >
            {/* Sidebar Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-[#33353B]">
              <div className="flex items-center gap-2">
                <Ticket className="w-4 h-4 text-[#3FE397]" />
                <h2 className="text-sm font-bold text-[#E2E2EA]">Ticket Order Desk</h2>
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[#D3C5AC]">
                ${formatUsd(ticketPrice)} / ticket
              </span>
            </div>

            {/* Available Main Balance + Max */}
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#9B8F79] font-medium">Available Balance</span>
              <div className="flex items-center gap-2">
                <span className="font-mono-tabular font-bold text-[#E2E2EA]">
                  ${formatUsd(availableMainBalance)} USDT
                </span>
                {maxAffordableTickets > 0 && (
                  <button
                    type="button"
                    onClick={() => setTicketCount(String(maxAffordableTickets))}
                    className="text-xs font-semibold text-[#F0B90B] hover:underline whitespace-nowrap"
                  >
                    Max
                  </button>
                )}
              </div>
            </div>

            {/* Quantity Presets + Stepper Input */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                {[1, 5, 10, 25, 50, 100].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTicketCount(String(preset))}
                    className={`h-8 text-xs font-mono-tabular font-semibold rounded-md border transition-colors whitespace-nowrap ${
                      parsedCount === preset
                        ? 'bg-[#F0B90B] border-[#F0B90B] text-[#111319]'
                        : 'bg-[#282A30] border-[#33353B] text-[#D3C5AC] hover:text-[#E2E2EA] hover:border-[#4A4D55]'
                    }`}
                  >
                    {preset}x
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleStepQuantity(-1)}
                  disabled={parsedCount <= 1}
                  aria-label="Decrease ticket quantity"
                  className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-[#33353B] bg-[#282A30] hover:bg-[#33353B] disabled:opacity-40 text-[#E2E2EA] shrink-0 transition-colors"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <div className="relative flex-1">
                  <input
                    id="jackpot-ticket-qty"
                    ref={ticketInputRef}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    required
                    aria-label="Ticket quantity"
                    value={ticketCount}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '');
                      if (!digits) {
                        setTicketCount('');
                        return;
                      }
                      const clamped = Math.min(100, Number(digits));
                      setTicketCount(String(clamped));
                    }}
                    onBlur={() => {
                      if (!ticketCount || Number(ticketCount) < 1) {
                        setTicketCount('1');
                      }
                    }}
                    className="w-full h-10 pl-3 pr-14 text-right text-sm font-mono-tabular font-bold border border-[#33353B] rounded-lg bg-[#282A30] text-[#E2E2EA] focus:outline-none focus:border-[#F0B90B]"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#9B8F79] pointer-events-none">
                    Tickets
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleStepQuantity(1)}
                  disabled={parsedCount >= 100}
                  aria-label="Increase ticket quantity"
                  className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-[#33353B] bg-[#282A30] hover:bg-[#33353B] disabled:opacity-40 text-[#E2E2EA] shrink-0 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Live Win Probability Simulator Meter */}
            <div className="p-3.5 rounded-lg bg-[#282A30] border border-[#33353B] space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#9B8F79] font-medium">Win Chance Impact</span>
                <span className="font-mono-tabular font-bold text-[#E2E2EA]">
                  {currentOddsPct.toFixed(2)}% →{' '}
                  <span className="text-[#3FE397]">{projectedOddsPct.toFixed(2)}%</span>
                </span>
              </div>
              <div className="h-2 w-full bg-[#1D1F26] rounded-full overflow-hidden flex">
                <div
                  className="bg-[#F0B90B] h-full transition-all duration-200"
                  style={{ width: `${Math.min(100, currentOddsPct)}%` }}
                />
                {oddsDeltaPct > 0 && (
                  <div
                    className="bg-[#3FE397] h-full transition-all duration-200"
                    style={{ width: `${Math.min(100 - Math.min(100, currentOddsPct), oddsDeltaPct)}%` }}
                  />
                )}
              </div>
              <div className="flex items-center justify-between text-xs text-[#9B8F79] font-mono-tabular">
                <span>After: {myTicketsAfter} / {totalTicketsAfter} tickets</span>
                {oddsDeltaPct > 0 && <span className="text-[#3FE397] font-semibold">+{oddsDeltaPct.toFixed(2)}%</span>}
              </div>
            </div>

            {/* Cost Breakdown Ledger */}
            <div className="divide-y divide-[#33353B] text-xs">
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9B8F79]">Order Total</span>
                <span className="font-mono-tabular font-bold text-[#E2E2EA]">${formatUsd(totalCost)} USDT</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9B8F79]">Prize Pool Boost (80%)</span>
                <span className="font-mono-tabular font-semibold text-[#3FE397]">+${formatUsd(poolContribution)}</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9B8F79]">Treasury Reserve (20%)</span>
                <span className="font-mono-tabular text-[#D3C5AC]">${formatUsd(treasuryFee)}</span>
              </div>
            </div>

            {/* Primary Execution CTA */}
            <button
              type="submit"
              disabled={!activeDraw || parsedCount < 1 || totalCost > availableMainBalance || submitting}
              className="w-full h-11 px-4 bg-[#00C77E] hover:bg-[#00A96B] disabled:bg-[#282A30] disabled:text-[#9B8F79] text-white text-sm font-bold rounded-lg transition-colors whitespace-nowrap"
            >
              {submitting
                ? 'Minting Tickets...'
                : !activeDraw
                ? 'Round Settling — Please Wait'
                : totalCost > availableMainBalance
                ? `Insufficient Balance (Need $${formatUsd(totalCost)})`
                : `Buy ${parsedCount} Ticket${parsedCount === 1 ? '' : 's'} · $${formatUsd(totalCost)}`}
            </button>

            {/* Footer Protocol Specs */}
            <div className="pt-3 border-t border-[#33353B] space-y-1.5 text-xs text-[#9B8F79]">
              <div className="flex items-center justify-between">
                <span>Number Assignment</span>
                <span className="font-mono-tabular font-semibold text-[#D3C5AC]">Unique 6-Digit RNG</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Settlement Verification</span>
                <span className="font-mono-tabular font-semibold text-[#D3C5AC]">CSPRNG · SHA-256</span>
              </div>
              <div className="flex items-center justify-between">
                <span>Payout Destination</span>
                <span className="font-semibold text-[#D3C5AC]">Claimable Wallet</span>
              </div>
            </div>
          </form>
        </aside>
      </div>
      </div>
    </div>
  );
};
