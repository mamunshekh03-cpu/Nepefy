import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';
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
import { LoadingBars } from './LoadingBars';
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
  const [showMobTickets, setShowMobTickets] = useState(false);
  const [purchaseReceipt, setPurchaseReceipt] = useState<{
    count: number;
    totalPaid: number;
    ticketNumbers: string[];
    quarterLabel: string;
    orderId: string;
    purchasedAt: string;
  } | null>(null);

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
  useHistoryOverlay(purchaseReceipt !== null, () => setPurchaseReceipt(null), 'jackpot-receipt');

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
  const treasuryFee = Number((totalCost - poolContribution).toFixed(2));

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
      setPurchaseReceipt({
        count: parsedCount,
        totalPaid: totalCost,
        ticketNumbers: Array.isArray(res.generated_numbers) ? res.generated_numbers : [],
        quarterLabel: activeDraw.quarter_label,
        orderId: `#ORD-${Date.now().toString().slice(-6)}-LTT`,
        purchasedAt: new Date().toISOString(),
      });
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
        <div className="h-12 border-b border-[#262626] flex items-center justify-between">
          <div className="h-5 w-56 bg-[#0a0a0a] rounded" />
          <div className="h-8 w-28 bg-[#0a0a0a] rounded-lg" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          <div className="xl:col-span-4 h-[520px] border border-[#262626] rounded-xl bg-[#0a0a0a]" />
          <div className="xl:col-span-8 space-y-6">
            <div className="h-72 border border-[#262626] rounded-xl bg-[#0a0a0a]" />
            <div className="h-80 border border-[#262626] rounded-xl bg-[#0a0a0a]" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* ============================ MOBILE (< 1024px) ============================ */}
      <div className="lg:hidden flex flex-col w-full text-on-surface pb-16">
        {/* Live Status & Provably Fair Trust Banner */}
        <div className="pt-1 flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 bg-surface-container px-3 py-1 rounded-full shadow-sm">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-secondary opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-secondary" />
            </span>
            <span className="text-[11px] leading-[14px] font-semibold tracking-wide text-secondary uppercase">
              {activeDraw?.quarter_label || 'Round'} LIVE
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center gap-1 bg-surface-high px-2.5 py-1 rounded-full">
              <span
                className="material-symbols-outlined text-[15px] text-primary"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                verified
              </span>
              <span className="text-[11px] leading-[14px] text-on-surface-variant font-medium">CSPRNG Provable</span>
            </div>
            <button
              type="button"
              onClick={() => loadAll(true)}
              disabled={refreshing}
              aria-label="Refresh jackpot data"
              className="-my-1.5 -mr-1 w-11 h-11 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-primary active:scale-95 transition-transform disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Global Winners / Participants Ticker */}
        <div className="mt-3 overflow-hidden bg-surface-lowest rounded-xl py-2 px-3 flex items-center gap-2 shadow-inner">
          <span
            className="material-symbols-outlined text-primary text-[18px] shrink-0"
            style={{ fontVariationSettings: "'FILL' 1" }}
          >
            campaign
          </span>
          <p className="min-w-0 flex-1 truncate text-[12px] leading-[16px] text-on-surface-variant">
            {jackpot?.recentParticipants && jackpot.recentParticipants.length > 0
              ? jackpot.recentParticipants
                  .slice(0, 4)
                  .map(
                    (part) =>
                      `${part.user_name} entered ${part.ticket_count} ${part.ticket_count === 1 ? 'ticket' : 'tickets'}`
                  )
                  .join('  •  ')
              : `${jackpot?.uniqueParticipantsCount ?? 0} participants joined ${activeDraw?.quarter_label ?? 'this round'}`}
          </p>
        </div>

        {/* Load Error or Banner */}
        {loadError && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 px-4 py-3 text-xs text-[#ff3b3b]">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{loadError}</span>
            </span>
            <button
              type="button"
              onClick={() => loadAll(true)}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-md border border-[#ff3b3b]/40 bg-[#171717] px-4 py-2 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {banner && (
          <div
            className={`mt-3 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              banner.type === 'success'
                ? 'border-[#3fe397]/30 bg-[#3fe397]/10 text-[#3fe397]'
                : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b]'
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="shrink-0 font-semibold hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Mega Jackpot Hero Card */}
        <div className="mt-4 relative rounded-xl overflow-hidden bg-gradient-to-b from-surface-high via-surface-container to-surface-low shadow-xl">
          <div className="absolute -top-16 -right-16 w-56 h-56 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute -bottom-16 -left-16 w-56 h-56 bg-secondary/10 rounded-full blur-3xl pointer-events-none" />

          <div className="relative p-4 flex flex-col items-center text-center">
            <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-primary/10 mb-2">
              <span
                className="material-symbols-outlined text-primary text-[16px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                stars
              </span>
              <span className="text-[11px] leading-[14px] font-bold text-primary uppercase tracking-wider">
                Guaranteed Grand Prize
              </span>
            </div>

            <div className="flex items-baseline justify-center gap-1 my-1">
              <span className="text-[32px] leading-[40px] font-bold text-primary tracking-[-0.02em] drop-shadow-[0_2px_12px_rgba(240,185,11,0.35)] font-mono-tabular">
                ${formatUsd(totalPool, 0)}
              </span>
              <span className="text-[16px] leading-[22px] font-semibold text-primary/80">USDT</span>
            </div>
            <p className="text-[12px] leading-[16px] text-on-surface-variant">
              Draw executes automatically upon countdown zero
            </p>

            {/* Countdown Flip Timer */}
            <div className="mt-4 flex items-center justify-center gap-2 w-full">
              {countdown.days > 0 && (
                <>
                  <div className="flex flex-col items-center bg-surface-lowest/90 px-2.5 py-2 rounded-lg min-w-[54px] shadow-sm">
                    <span className="text-[20px] leading-[28px] text-on-surface font-bold tracking-wider font-mono-tabular">
                      {String(countdown.days).padStart(2, '0')}
                    </span>
                    <span className="text-[10px] leading-[14px] text-on-surface-variant font-medium">DAYS</span>
                  </div>
                  <span className="text-[20px] text-primary font-bold -mt-3">:</span>
                </>
              )}
              <div className="flex flex-col items-center bg-surface-lowest/90 px-2.5 py-2 rounded-lg min-w-[54px] shadow-sm">
                <span className="text-[20px] leading-[28px] text-on-surface font-bold tracking-wider font-mono-tabular">
                  {String(countdown.hours).padStart(2, '0')}
                </span>
                <span className="text-[10px] leading-[14px] text-on-surface-variant font-medium">HOURS</span>
              </div>
              <span className="text-[20px] text-primary font-bold -mt-3">:</span>
              <div className="flex flex-col items-center bg-surface-lowest/90 px-2.5 py-2 rounded-lg min-w-[54px] shadow-sm">
                <span className="text-[20px] leading-[28px] text-on-surface font-bold tracking-wider font-mono-tabular">
                  {String(countdown.minutes).padStart(2, '0')}
                </span>
                <span className="text-[10px] leading-[14px] text-on-surface-variant font-medium">MINS</span>
              </div>
              <span className="text-[20px] text-primary font-bold -mt-3">:</span>
              <div className="flex flex-col items-center bg-surface-lowest/90 px-2.5 py-2 rounded-lg min-w-[54px] shadow-sm">
                <span className="text-[20px] leading-[28px] text-primary font-bold tracking-wider font-mono-tabular">
                  {String(countdown.seconds).padStart(2, '0')}
                </span>
                <span className="text-[10px] leading-[14px] text-on-surface-variant font-medium">SECS</span>
              </div>
            </div>

            {/* User Active Tickets Snapshot Pill */}
            <div className="w-full mt-4 bg-surface-lowest/70 rounded-xl p-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-left min-w-0">
                <div className="w-10 h-10 rounded-lg bg-primary-container/20 flex items-center justify-center text-primary shrink-0">
                  <span
                    className="material-symbols-outlined text-[22px]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                  >
                    confirmation_number
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[16px] leading-[22px] text-on-surface font-semibold">
                      {myActiveTicketCount} {myActiveTicketCount === 1 ? 'Ticket' : 'Tickets'}
                    </span>
                    <span className="text-[10px] leading-[14px] bg-secondary-container/20 text-secondary px-1.5 py-0.5 rounded font-semibold">
                      {myActiveTicketCount >= 10 ? 'High Tier' : 'Active'}
                    </span>
                  </div>
                  <p className="text-[12px] leading-[16px] text-on-surface-variant">
                    Win Probability:{' '}
                    <span className="text-secondary font-medium font-mono-tabular">
                      {currentOddsPct.toFixed(2)}%
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMobTickets((v) => !v)}
                className="inline-flex min-h-[44px] shrink-0 items-center bg-surface-high px-3 py-2 rounded-lg text-[12px] leading-[16px] text-primary font-semibold shadow-sm active:scale-95 transition-transform"
              >
                {showMobTickets ? 'Hide' : 'View All'}
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible My Tickets Drawer */}
        {showMobTickets && (
          <div className="mt-3 bg-surface-container rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[14px] font-semibold text-on-surface">
                My Tickets ({filteredMyTickets.length})
              </span>
              <span className="text-[11px] text-on-surface-variant">{activeDraw?.quarter_label}</span>
            </div>
            {filteredMyTickets.length === 0 ? (
              <p className="text-xs text-on-surface-variant py-2">
                No tickets yet. Purchase tickets below to enter this round.
              </p>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {filteredMyTickets.slice(0, 10).map((t) => (
                  <div
                    key={t.id}
                    className="bg-surface-low rounded-lg p-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-on-surface truncate">
                        {t.ticket_count} {t.ticket_count === 1 ? 'Ticket' : 'Tickets'} ·{' '}
                        <span className="text-primary font-mono-tabular">
                          {(t.ticket_numbers || []).slice(0, 3).map((n) => `#${n}`).join(', ')}
                          {(t.ticket_numbers || []).length > 3 ? '…' : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-on-surface-variant">{formatDateTime(t.created_at)}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                        t.status === 'WON'
                          ? 'bg-secondary/15 text-secondary'
                          : t.status === 'ACTIVE'
                            ? 'bg-primary/15 text-primary'
                            : 'bg-surface-high text-on-surface-variant'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Interactive Ticket Purchase Packs */}
        <form onSubmit={handleBuyTickets} id="mob-jackpot-buy" className="mt-6">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-[18px] leading-[24px] text-on-surface font-semibold">Get Lucky Tickets</h2>
              <p className="text-[12px] leading-[16px] text-on-surface-variant">
                1 Ticket = {formatUsd(ticketPrice)} USDT • Instant allocation
              </p>
            </div>
            <div className="text-right">
              <span className="text-[11px] leading-[14px] text-on-surface-variant block">Available Wallet</span>
              <span className="text-[14px] leading-[20px] font-semibold text-secondary font-mono-tabular">
                {formatUsd(availableMainBalance)} USDT
              </span>
            </div>
          </div>

          {/* Quick Purchase Cards */}
          <div className="grid grid-cols-3 gap-2 mb-3">
            {(
              [
                { label: 'Starter', count: 1, badge: null, badgeClass: '' },
                { label: 'Popular', count: 5, badge: 'POPULAR', badgeClass: 'bg-primary text-on-primary' },
                { label: 'High Roller', count: 25, badge: 'VIP PACK', badgeClass: 'bg-secondary text-on-secondary' },
              ] as const
            ).map((pack) => {
              const active = parsedCount === pack.count;
              return (
                <button
                  key={pack.label}
                  type="button"
                  onClick={() => setTicketCount(String(pack.count))}
                  className={`cursor-pointer p-3 rounded-xl flex flex-col items-center text-center relative transition-all active:scale-95 ${
                    active ? 'bg-surface-high ring-1 ring-primary shadow-md' : 'bg-surface-container'
                  }`}
                >
                  {pack.badge && (
                    <div
                      className={`absolute -top-2.5 text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-tight ${pack.badgeClass}`}
                    >
                      {pack.badge}
                    </div>
                  )}
                  <span className="text-[11px] leading-[14px] text-on-surface-variant">{pack.label}</span>
                  <div className="my-1">
                    <span
                      className={`text-[18px] leading-[24px] font-bold ${
                        active ? 'text-primary' : 'text-on-surface'
                      }`}
                    >
                      {pack.count}
                    </span>{' '}
                    <span className="text-[11px] text-on-surface-variant">
                      {pack.count === 1 ? 'Tkt' : 'Tkts'}
                    </span>
                  </div>
                  <span className="text-[12px] leading-[16px] text-primary font-semibold font-mono-tabular">
                    {formatUsd(pack.count * ticketPrice, 0)} USDT
                  </span>
                </button>
              );
            })}
          </div>

          {/* Custom Stepper Selector & Purchase CTA */}
          <div className="bg-surface-container p-3 rounded-xl shadow-sm">
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-[14px] leading-[20px] text-on-surface font-medium">Custom Quantity</span>
              <div className="flex items-center gap-1 bg-surface-lowest rounded-lg p-1">
                <button
                  type="button"
                  onClick={() => handleStepQuantity(-1)}
                  aria-label="Decrease ticket quantity"
                  className="w-11 h-11 rounded bg-surface-high flex items-center justify-center text-on-surface active:scale-90 transition-transform"
                >
                  <span className="material-symbols-outlined text-[18px]">remove</span>
                </button>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={ticketCount}
                  onChange={(e) => setTicketCount(e.target.value)}
                  className="h-11 w-14 text-center text-[16px] leading-[22px] font-bold bg-transparent text-primary focus:outline-none font-mono-tabular"
                />
                <button
                  type="button"
                  onClick={() => handleStepQuantity(1)}
                  aria-label="Increase ticket quantity"
                  className="w-11 h-11 rounded bg-surface-high flex items-center justify-center text-on-surface active:scale-90 transition-transform"
                >
                  <span className="material-symbols-outlined text-[18px]">add</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[12px] leading-[16px] text-on-surface-variant pt-1 pb-2">
              <span>Total Payable:</span>
              <span className="text-[16px] leading-[22px] font-bold text-on-surface font-mono-tabular">
                {formatUsd(totalCost)} USDT
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting || !activeDraw || parsedCount < 1 || totalCost > availableMainBalance}
              className="w-full h-12 bg-primary text-on-primary rounded-lg text-[14px] leading-[20px] font-bold flex items-center justify-center gap-1.5 shadow-md active:scale-[0.98] transition-transform disabled:opacity-50"
            >
              {submitting ? (
                <LoadingBars />
              ) : (
                <>
                  <span
                    className="material-symbols-outlined text-[20px]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                  >
                    bolt
                  </span>
                  <span>
                    {totalCost > availableMainBalance
                      ? 'Insufficient Main Balance'
                      : 'Confirm & Purchase Tickets'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Prize Pool Breakdown Tiers */}
        <div className="mt-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[18px] leading-[24px] text-on-surface font-semibold">Prize Distribution</h2>
            <span className="text-[11px] leading-[14px] text-primary font-medium">4 Award Tiers</span>
          </div>
          <div className="space-y-2">
            <div className="bg-surface-container p-3 rounded-xl flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center text-primary font-bold text-[16px]">
                  1st
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[15px] font-semibold text-on-surface">Tier 1 Mega Winner</span>
                    <span className="bg-primary/20 text-primary text-[10px] px-1.5 py-0.5 rounded font-semibold">
                      1 Lucky User
                    </span>
                  </div>
                  <p className="text-[12px] text-on-surface-variant">60% of Aggregate Pool</p>
                </div>
              </div>
              <div className="text-right font-mono-tabular">
                <span className="text-[16px] font-bold text-primary block">{formatUsd(totalPool * 0.6, 0)}</span>
                <span className="text-[11px] text-on-surface-variant">USDT</span>
              </div>
            </div>

            <div className="bg-surface-container p-3 rounded-xl flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-surface-high flex items-center justify-center text-on-surface font-bold text-[16px]">
                  2nd
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[15px] font-semibold text-on-surface">Tier 2 High Rollers</span>
                    <span className="bg-surface-highest text-on-surface-variant text-[10px] px-1.5 py-0.5 rounded font-medium">
                      5 Users
                    </span>
                  </div>
                  <p className="text-[12px] text-on-surface-variant">20% Pool Shared</p>
                </div>
              </div>
              <div className="text-right font-mono-tabular">
                <span className="text-[16px] font-bold text-on-surface block">{formatUsd(totalPool * 0.2, 0)}</span>
                <span className="text-[11px] text-on-surface-variant">USDT</span>
              </div>
            </div>

            <div className="bg-surface-container p-3 rounded-xl flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-surface-high flex items-center justify-center text-on-surface font-bold text-[16px]">
                  3rd
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[15px] font-semibold text-on-surface">Tier 3 Lucky 50</span>
                    <span className="bg-surface-highest text-on-surface-variant text-[10px] px-1.5 py-0.5 rounded font-medium">
                      50 Users
                    </span>
                  </div>
                  <p className="text-[12px] text-on-surface-variant">10% Pool Shared</p>
                </div>
              </div>
              <div className="text-right font-mono-tabular">
                <span className="text-[16px] font-bold text-on-surface block">{formatUsd(totalPool * 0.1, 0)}</span>
                <span className="text-[11px] text-on-surface-variant">USDT</span>
              </div>
            </div>

            <div className="bg-surface-container p-3 rounded-xl flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-secondary/15 flex items-center justify-center text-secondary font-bold">
                  <span
                    className="material-symbols-outlined text-[20px]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                  >
                    card_giftcard
                  </span>
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[15px] font-semibold text-on-surface">Community Pool</span>
                    <span className="bg-secondary/15 text-secondary text-[10px] px-1.5 py-0.5 rounded font-medium">
                      500 Users
                    </span>
                  </div>
                  <p className="text-[12px] text-on-surface-variant">10% Community Rewards</p>
                </div>
              </div>
              <div className="text-right font-mono-tabular">
                <span className="text-[16px] font-bold text-secondary block">{formatUsd(totalPool * 0.1, 0)}</span>
                <span className="text-[11px] text-on-surface-variant">USDT</span>
              </div>
            </div>
          </div>
        </div>

        {/* Provably Fair Verification Hub */}
        <div className="mt-6">
          <div className="bg-surface-low p-4 rounded-xl">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span
                  className="material-symbols-outlined text-secondary text-[22px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  security
                </span>
                <h3 className="text-[16px] leading-[22px] font-semibold text-on-surface">
                  CSPRNG Provably Fair
                </h3>
              </div>
              <span className="text-[11px] text-primary font-medium">Verified</span>
            </div>
            <p className="text-[12px] leading-[16px] text-on-surface-variant mb-3">
              Every winning seed is cryptographically generated and publicly verifiable at draw settlement.
            </p>
            <div className="bg-surface-lowest p-2.5 rounded-lg flex items-center justify-between gap-2">
              <div className="overflow-hidden min-w-0">
                <span className="text-[11px] text-on-surface-variant block">Current Seed Hash:</span>
                <span className="text-[12px] text-on-surface font-mono truncate block">
                  {shortenHash(activeDraw?.draw_hash ?? jackpot?.history?.[0]?.draw_hash)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopyText('mob-seed', activeDraw?.draw_hash ?? jackpot?.history?.[0]?.draw_hash)}
                className="p-2 rounded bg-surface-high text-on-surface-variant active:text-primary transition-colors shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {copiedKey === 'mob-seed' ? 'check' : 'content_copy'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Draw History / Hall of Fame */}
        <div className="mt-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[18px] leading-[24px] text-on-surface font-semibold">Draw Hall of Fame</h2>
            <span className="text-[11px] text-on-surface-variant">Past Rounds</span>
          </div>
          {!jackpot?.history || jackpot.history.length === 0 ? (
            <div className="bg-surface-container p-4 rounded-xl text-center text-xs text-on-surface-variant">
              No completed rounds yet.
            </div>
          ) : (
            <div className="space-y-2">
              {jackpot.history.slice(0, 5).map((d) => (
                <div key={d.id} className="bg-surface-container p-3 rounded-xl flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full bg-surface-high flex items-center justify-center text-primary font-bold text-[12px] shrink-0">
                      {d.quarter_label}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-[15px] font-semibold text-on-surface font-mono-tabular">
                          {formatUsd(d.prize_pool, 0)} USDT
                        </span>
                        <span
                          className="material-symbols-outlined text-secondary text-[16px]"
                          style={{ fontVariationSettings: "'FILL' 1" }}
                        >
                          check_circle
                        </span>
                      </div>
                      <span className="text-[12px] text-on-surface-variant truncate block">
                        Won by {d.winner_name || 'Verified Winner'} • Distributed
                      </span>
                    </div>
                  </div>
                  <span className="text-[11px] text-on-surface-variant shrink-0">
                    {new Date(d.draw_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quick Sticky Action Strip above Bottom Nav */}
        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 mt-5 -mx-3.5 px-3.5 py-2.5 bg-surface-lowest/95 backdrop-blur-xl border-t border-surface-high/60">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-[11px] text-on-surface-variant block">Your Active Entries</span>
              <div className="flex items-center gap-1">
                <span className="text-[15px] font-bold text-primary">
                  {myActiveTicketCount} {myActiveTicketCount === 1 ? 'Ticket' : 'Tickets'}
                </span>
                <span
                  className="material-symbols-outlined text-secondary text-[16px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  check_circle
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => document.getElementById('mob-jackpot-buy')?.scrollIntoView({ behavior: 'smooth' })}
              className="flex-1 max-w-[180px] h-10 bg-primary text-on-primary rounded-lg text-[14px] font-bold flex items-center justify-center gap-1.5 shadow-lg active:scale-95 transition-transform"
            >
              <span
                className="material-symbols-outlined text-[18px]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                bolt
              </span>
              <span>Buy Tickets</span>
            </button>
          </div>
        </div>
      </div>

      {/* MOBILE TICKET PURCHASE SUCCESS MODAL (< 1024px) */}
      {purchaseReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Payment Successful"
          className="lg:hidden fixed inset-0 z-50 bg-surface text-on-surface flex flex-col overflow-hidden"
        >
          <header className="shrink-0 min-h-14 px-4 flex items-center justify-between bg-surface/90 backdrop-blur-xl border-b border-surface-high/60 pt-[env(safe-area-inset-top)]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Go back"
                onClick={() => setPurchaseReceipt(null)}
                className="w-11 h-11 -ml-2 flex items-center justify-center rounded-lg text-on-surface hover:text-primary transition-colors"
              >
                <span className="material-symbols-outlined text-[24px]">arrow_back</span>
              </button>
              <h2 className="text-[18px] leading-[24px] font-semibold text-on-surface tracking-tight">
                Lottery &amp; Rewards
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close receipt"
              onClick={() => setPurchaseReceipt(null)}
              className="w-11 h-11 flex items-center justify-center rounded-lg text-on-surface-variant hover:text-on-surface transition-colors"
            >
              <span className="material-symbols-outlined text-[22px]">close</span>
            </button>
          </header>

          <div className="flex-1 overflow-y-auto px-4 pt-3 pb-[calc(6rem+env(safe-area-inset-bottom))] space-y-4 select-none">
            {/* Celebration Sparkles & Success Hero */}
            <div className="relative w-full rounded-xl bg-surface-low p-4 overflow-hidden shadow-lg flex flex-col items-center text-center">
              <div className="absolute -top-12 left-1/2 -translate-x-1/2 w-48 h-48 bg-secondary-container/15 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -bottom-10 right-10 w-36 h-36 bg-primary-container/10 rounded-full blur-2xl pointer-events-none" />

              <div className="relative flex items-center justify-center w-20 h-20 mb-3">
                <div className="absolute inset-0 rounded-full bg-secondary-container/20 animate-ping opacity-75" />
                <div className="relative w-16 h-16 rounded-full bg-secondary-container flex items-center justify-center shadow-[0_0_24px_rgba(0,199,126,0.35)]">
                  <span
                    className="material-symbols-outlined text-surface-lowest text-[36px]"
                    style={{ fontVariationSettings: "'FILL' 1, 'wght' 700" }}
                  >
                    check
                  </span>
                </div>
              </div>

              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-secondary-container/15 text-secondary text-[11px] leading-[14px] uppercase tracking-wider mb-1 font-semibold">
                <span className="material-symbols-outlined text-[14px]">verified</span>
                Confirmed Entry
              </span>
              <h3 className="text-[24px] leading-[32px] text-on-surface font-bold tracking-tight">
                Payment Successful!
              </h3>
              <p className="text-[14px] leading-[20px] text-on-surface-variant mt-1 max-w-[280px]">
                Your{' '}
                <span className="text-primary font-semibold">
                  {purchaseReceipt.count} Lucky {purchaseReceipt.count === 1 ? 'Ticket' : 'Tickets'}
                </span>{' '}
                {purchaseReceipt.count === 1 ? 'is' : 'are'} locked and active for{' '}
                <span className="text-on-surface font-semibold">{purchaseReceipt.quarterLabel}</span>.
              </p>

              <div className="mt-4 w-full py-2.5 px-3 rounded-lg bg-surface-container flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-on-surface-variant text-[12px] font-medium">
                  <span className="material-symbols-outlined text-primary text-[18px]">account_balance_wallet</span>
                  <span>Debited from Main Wallet</span>
                </div>
                <span className="text-[16px] text-on-surface font-bold font-mono-tabular">
                  {formatUsd(purchaseReceipt.totalPaid)} USDT
                </span>
              </div>
            </div>

            {/* Allocated Ticket Numbers Card */}
            <div className="w-full rounded-xl bg-surface-low p-4 space-y-3 shadow-md">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-primary text-[20px]">confirmation_number</span>
                  <h4 className="text-[18px] leading-[24px] text-on-surface font-semibold">
                    Allocated Tickets ({purchaseReceipt.count})
                  </h4>
                </div>
                {purchaseReceipt.ticketNumbers.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText('receipt-all', purchaseReceipt.ticketNumbers.map((n) => `#${n}`).join(', '))
                    }
                    className="inline-flex min-h-[44px] items-center gap-1 text-[11px] text-primary hover:text-primary-fixed-dim transition-colors py-2 px-3 rounded-lg bg-primary/10 active:scale-95"
                  >
                    <span className="material-symbols-outlined text-[14px]">
                      {copiedKey === 'receipt-all' ? 'check' : 'content_copy'}
                    </span>
                    <span>{copiedKey === 'receipt-all' ? 'Copied!' : 'Copy All'}</span>
                  </button>
                )}
              </div>

              {purchaseReceipt.ticketNumbers.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {purchaseReceipt.ticketNumbers.slice(0, 12).map((num) => (
                    <div
                      key={num}
                      className="flex items-center justify-between p-2 rounded-lg bg-surface-container hover:bg-surface-high transition-colors"
                    >
                      <span className="text-[12px] text-on-surface font-mono font-semibold">#{num}</span>
                      <span className="material-symbols-outlined text-secondary text-[16px]">lock</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-surface-container">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-secondary text-[20px]">security</span>
                  <div className="flex flex-col text-left">
                    <span className="text-[11px] text-on-surface font-semibold">CSPRNG Provably Fair</span>
                    <span className="text-[11px] text-on-surface-variant">Tamper-proof random draw sequence</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Draw & Potential Win Summary Card */}
            <div className="w-full rounded-xl bg-surface-low p-4 space-y-3 shadow-md">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[11px] uppercase tracking-wider text-on-surface-variant">Target Event</span>
                  <h4 className="text-[18px] leading-[24px] text-on-surface font-semibold mt-0.5">
                    {purchaseReceipt.quarterLabel}
                  </h4>
                </div>
                <div className="px-2 py-1 rounded bg-surface-container text-[11px] text-secondary font-semibold flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" />
                  LIVE
                </div>
              </div>

              <div className="p-3 rounded-lg bg-surface-container flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-on-surface-variant block">Guaranteed Prize Pool</span>
                  <span className="text-[24px] leading-tight text-primary font-bold tracking-tight font-mono-tabular">
                    ${formatUsd(totalPool, 0)}{' '}
                    <span className="text-[14px] text-on-surface font-medium">USDT</span>
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-on-surface-variant block mb-1">Draw Closes In</span>
                  <div className="flex items-center gap-1 font-mono font-bold text-[13px] text-on-surface">
                    <span className="px-1.5 py-1 rounded bg-surface-high">
                      {String(countdown.hours + countdown.days * 24).padStart(2, '0')}
                    </span>
                    :
                    <span className="px-1.5 py-1 rounded bg-surface-high">
                      {String(countdown.minutes).padStart(2, '0')}
                    </span>
                    :
                    <span className="px-1.5 py-1 rounded bg-surface-high">
                      {String(countdown.seconds).padStart(2, '0')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-surface-container space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-on-surface-variant">Your Active Round Entries</span>
                  <span className="font-bold text-on-surface">{myActiveTicketCount} Tickets Total</span>
                </div>
                <div className="w-full bg-surface-high h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-primary-container h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(8, Math.round(currentOddsPct * 5))) || 12}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-on-surface-variant">
                  <span className="flex items-center gap-1 text-secondary">
                    <span className="material-symbols-outlined text-[13px]">trending_up</span>
                    Win Probability: {currentOddsPct.toFixed(2)}%
                  </span>
                  <span>Tier: {myActiveTicketCount >= 10 ? 'Gold Entrant' : 'Active Entrant'}</span>
                </div>
              </div>
            </div>

            {/* Financial Receipt Table */}
            <div className="w-full rounded-xl bg-surface-low p-4 space-y-3 shadow-md">
              <div className="flex items-center justify-between">
                <h4 className="text-[16px] text-on-surface font-semibold">Payment Breakdown</h4>
                <span className="text-[11px] text-on-surface-variant font-mono">
                  {purchaseReceipt.orderId}
                </span>
              </div>
              <div className="space-y-2 text-[12px]">
                <div className="flex items-center justify-between py-0.5">
                  <span className="text-on-surface-variant">Order ID</span>
                  <button
                    type="button"
                    onClick={() => handleCopyText('receipt-ord', purchaseReceipt.orderId)}
                    className="flex items-center gap-1 text-on-surface font-mono"
                  >
                    <span>{copiedKey === 'receipt-ord' ? 'Copied!' : purchaseReceipt.orderId}</span>
                    <span className="material-symbols-outlined text-[14px] text-on-surface-variant">content_copy</span>
                  </button>
                </div>
                <div className="flex items-center justify-between py-0.5">
                  <span className="text-on-surface-variant">Timestamp</span>
                  <span className="text-on-surface">{formatDateTime(purchaseReceipt.purchasedAt)}</span>
                </div>
                <div className="flex items-center justify-between py-0.5">
                  <span className="text-on-surface-variant">Unit Price</span>
                  <span className="text-on-surface font-mono-tabular">
                    {formatUsd(ticketPrice)} USDT × {purchaseReceipt.count}
                  </span>
                </div>
                <div className="flex items-center justify-between py-0.5">
                  <span className="text-on-surface-variant">Payment Source</span>
                  <span className="text-on-surface">Main Wallet (USDT)</span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-surface-high/60 font-semibold">
                  <span className="text-[15px] text-on-surface">Net Deducted</span>
                  <span className="text-[18px] text-primary font-mono-tabular">
                    {formatUsd(purchaseReceipt.totalPaid)} USDT
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Bottom Quick Actions Dock */}
          <div className="fixed bottom-0 left-0 right-0 z-50 bg-surface/90 backdrop-blur-xl px-4 py-3 pb-safe shadow-[0_-4px_16px_rgba(0,0,0,0.5)]">
            <div className="flex items-center gap-2 max-w-lg mx-auto">
              <button
                type="button"
                onClick={() => {
                  setPurchaseReceipt(null);
                  setShowMobTickets(true);
                }}
                className="w-1/2 h-12 rounded-lg bg-surface-high text-on-surface text-[14px] font-semibold hover:bg-surface-bright transition-colors active:scale-[0.98]"
              >
                View My Tickets
              </button>
              <button
                type="button"
                onClick={() => {
                  setPurchaseReceipt(null);
                  setTimeout(() => {
                    document.getElementById('mob-jackpot-buy')?.scrollIntoView({ behavior: 'smooth' });
                  }, 100);
                }}
                className="w-1/2 h-12 rounded-lg bg-primary-container text-on-primary-container text-[14px] font-bold shadow-md hover:bg-primary-fixed-dim transition-colors active:scale-[0.98] flex items-center justify-center gap-1"
              >
                <span className="material-symbols-outlined text-[18px]">add_circle</span>
                <span>Buy More</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================ DESKTOP (>= 1024px) ============================ */}
      <div className="hidden lg:block space-y-5">
      {/* Slim Top Terminal Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#262626]">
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#262626] bg-[#0a0a0a] hover:bg-[#171717] text-xs font-medium text-[#D3C5AC] hover:text-[#E2E2EA] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#9B8F79] ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {/* Error Recovery Surface */}
      {loadError && (
        <div className="px-4 py-3 rounded-xl border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-xs text-[#ff3b3b] flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => loadAll(true)}
            className="px-3 py-1 rounded-md bg-[#171717] border border-[#ff3b3b]/40 text-[#ff3b3b] font-semibold hover:bg-[#262626] transition-colors shrink-0"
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
              : 'bg-[#ff3b3b]/10 border-[#ff3b3b]/30 text-[#ff3b3b]'
          }`}
        >
          <span className="flex items-center gap-2 leading-relaxed">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-[#3FE397] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#ff3b3b] shrink-0" />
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
          <section className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
            <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-[#262626]">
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
                <div className="flex items-center gap-5 pt-4 border-t border-[#262626]">
                  <div className="relative w-[88px] h-[88px] shrink-0">
                    <svg viewBox="0 0 88 88" className="w-full h-full -rotate-90">
                      <circle cx="44" cy="44" r={donutRadius} fill="none" stroke="#171717" strokeWidth="9" />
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
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#262626] text-xs text-[#9B8F79]">
                      <span>Total Tickets Minted</span>
                      <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                        {totalActiveTickets} {totalActiveTickets === 1 ? 'ticket' : 'tickets'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right 5/12: 2x2 Settlement Clock Matrix */}
              <div className="md:col-span-5 p-6 bg-[#0d0d0d] flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#E2E2EA] inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#F0B90B]" />
                    {countdown.expired ? 'Round Settling' : 'Draw Countdown'}
                  </span>
                  <span className="font-mono-tabular text-[#9B8F79]">{cycleElapsedPct.toFixed(1)}%</span>
                </div>

                <div className="grid grid-cols-2 border border-[#262626] rounded-lg bg-[#0a0a0a] divide-x divide-y divide-[#262626] overflow-hidden">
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
                  <div className="h-1.5 w-full bg-[#171717] rounded-full overflow-hidden">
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
            <div className="border-t border-[#262626] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#262626] bg-[#0d0d0d]">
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
          <section className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
            {/* Row 1: Full-Width Tab Navigation Bar */}
            <div className="px-5 pt-3 border-b border-[#262626] flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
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
              <div className="px-5 py-2.5 bg-[#0d0d0d] border-b border-[#262626] flex flex-wrap items-center justify-between gap-3">
                {stageTab === 'MY_TICKETS' ? (
                  <div className="flex items-center gap-1 p-0.5 bg-[#171717] rounded-lg">
                    {(['ALL', 'ACTIVE', 'WON', 'LOST'] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setMyTicketFilter(st)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          myTicketFilter === st
                            ? 'bg-[#F0B90B] text-[#000000] font-bold'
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
                    className="w-full h-11 lg:h-8 pl-8 pr-2.5 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
              </div>
            )}

            {/* TAB: MY TICKETS */}
            {stageTab === 'MY_TICKETS' && (
              <>
                <div className="md:hidden divide-y divide-[#1f1f1f]">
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
                          className="px-3 py-2 rounded-lg border border-[#262626] bg-[#171717] text-xs font-semibold text-[#E2E2EA]"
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
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono-tabular text-xs bg-[#0d0d0d] rounded-lg p-2.5">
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
                    <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                      <th className="py-2.5 px-5">Ticket ID · Assigned Numbers</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Cost</th>
                      <th className="py-2.5 px-5 text-right">Status / Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626] text-xs">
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
                                className="px-3 py-1.5 rounded-lg border border-[#262626] bg-[#171717] text-xs font-semibold text-[#E2E2EA] hover:bg-[#262626] transition-colors"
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
                          <tr key={t.id} className="hover:bg-[#171717]/70 transition-colors">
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
                <div className="md:hidden divide-y divide-[#1f1f1f]">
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
                    <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                      <th className="py-2.5 px-5">Participant</th>
                      <th className="py-2.5 px-4">Ticket Numbers</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                      <th className="py-2.5 px-5 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626] text-xs">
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
                        <tr key={p.id} className={p.is_me ? 'bg-[#F0B90B]/8 hover:bg-[#F0B90B]/12' : 'hover:bg-[#171717]/70'}>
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
                <div className="md:hidden divide-y divide-[#1f1f1f]">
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
                    <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                      <th className="py-2.5 px-5 w-14">Rank</th>
                      <th className="py-2.5 px-4">Participant</th>
                      <th className="py-2.5 px-4 text-right">Tickets</th>
                      <th className="py-2.5 px-4 text-right">Spent</th>
                      <th className="py-2.5 px-5 text-right">Pool Share</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626] text-xs">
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
                          className={entry.is_me ? 'bg-[#F0B90B]/8 hover:bg-[#F0B90B]/12' : 'hover:bg-[#171717]/70'}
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
                              <div className="w-16 h-1.5 bg-[#171717] rounded-full overflow-hidden">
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
                <div className="md:hidden divide-y divide-[#1f1f1f]">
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
                        <div className="bg-[#0d0d0d] rounded-lg p-2.5 flex items-center justify-between gap-2 text-xs">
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
                    <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                      <th className="py-2.5 px-5">Quarter · Round</th>
                      <th className="py-2.5 px-4 text-right">Tickets</th>
                      <th className="py-2.5 px-4 text-right">Final Pool</th>
                      <th className="py-2.5 px-4">Verified Winner</th>
                      <th className="py-2.5 px-4">SHA-256 Proof</th>
                      <th className="py-2.5 px-5 text-right">Settled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#262626] text-xs">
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
                        <tr key={d.id} className="hover:bg-[#171717]/70">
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
              <div className="divide-y divide-[#262626]">
                <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#262626]">
                  <div className="divide-y divide-[#262626]">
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
                  <div className="divide-y divide-[#262626]">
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

                <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 bg-[#0d0d0d] text-xs">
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
            className="border border-[#262626] rounded-xl bg-[#0a0a0a] p-5 space-y-5"
          >
            {/* Sidebar Header */}
            <div className="flex items-center justify-between pb-3.5 border-b border-[#262626]">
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
                        ? 'bg-[#F0B90B] border-[#F0B90B] text-[#000000]'
                        : 'bg-[#171717] border-[#262626] text-[#D3C5AC] hover:text-[#E2E2EA] hover:border-[#4A4D55]'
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
                  className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-[#262626] bg-[#171717] hover:bg-[#262626] disabled:opacity-40 text-[#E2E2EA] shrink-0 transition-colors"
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
                    className="w-full h-10 pl-3 pr-14 text-right text-sm font-mono-tabular font-bold border border-[#262626] rounded-lg bg-[#171717] text-[#E2E2EA] focus:outline-none focus:border-[#F0B90B]"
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
                  className="h-10 w-10 inline-flex items-center justify-center rounded-lg border border-[#262626] bg-[#171717] hover:bg-[#262626] disabled:opacity-40 text-[#E2E2EA] shrink-0 transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Live Win Probability Simulator Meter */}
            <div className="p-3.5 rounded-lg bg-[#171717] border border-[#262626] space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[#9B8F79] font-medium">Win Chance Impact</span>
                <span className="font-mono-tabular font-bold text-[#E2E2EA]">
                  {currentOddsPct.toFixed(2)}% →{' '}
                  <span className="text-[#3FE397]">{projectedOddsPct.toFixed(2)}%</span>
                </span>
              </div>
              <div className="h-2 w-full bg-[#0d0d0d] rounded-full overflow-hidden flex">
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
            <div className="divide-y divide-[#262626] text-xs">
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
              className="w-full h-11 px-4 bg-[#00C77E] hover:bg-[#00A96B] disabled:bg-[#171717] disabled:text-[#9B8F79] text-white text-sm font-bold rounded-lg transition-colors whitespace-nowrap"
            >
              {submitting ? (
                <LoadingBars />
              ) : !activeDraw ? (
                'Round Settling — Please Wait'
              ) : totalCost > availableMainBalance ? (
                `Insufficient Balance (Need $${formatUsd(totalCost)})`
              ) : (
                `Buy ${parsedCount} Ticket${parsedCount === 1 ? '' : 's'} · $${formatUsd(totalCost)}`
              )}
            </button>

            {/* Footer Protocol Specs */}
            <div className="pt-3 border-t border-[#262626] space-y-1.5 text-xs text-[#9B8F79]">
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
