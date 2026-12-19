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
  Layers,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Tag,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { LoadingBars } from './LoadingBars';
import type { PresaleRound, PresaleTicket, UserProfile } from '../types';

interface PresaleViewProps {
  user: UserProfile;
  markets?: unknown[];
  onRefresh: () => Promise<void>;
  onNavigate?: (tab: string) => void;
}

type IpoTab = 'overview' | 'open' | 'upcoming' | 'draw' | 'ended';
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
): GroupedBid[] {
  const map = new Map<string, PresaleTicket[]>();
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
      label: 'Partial',
      cls: 'border-[#3FE397]/30 bg-[#3FE397]/15 text-[#3FE397]',
    };
  }
  return { label: 'Refunded', cls: 'border-[#262626] bg-[#171717] text-[#D3C5AC]' };
}

export const PresaleView: React.FC<PresaleViewProps> = ({ user, onRefresh }) => {
  const [rounds, setRounds] = useState<PresaleRound[]>([]);
  const [tickets, setTickets] = useState<PresaleTicket[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [tab, setTab] = useState<IpoTab>('open');
  const [selectedRoundId, setSelectedRoundId] = useState<string | null>(null);
  const [lots, setLots] = useState(1);
  const [search, setSearch] = useState('');
  const [upcomingSearch, setUpcomingSearch] = useState('');
  const [sectorFilter, setSectorFilter] = useState('ALL');
  const [bidFilter, setBidFilter] = useState('ALL');
  const [hideBalance, setHideBalance] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [boInput, setBoInput] = useState('');
  const [boBanner, setBoBanner] = useState<{
    allocatedLots: number;
    allocatedUsd: number;
    pendingDraws: number;
  } | null>(null);
  const [reminders, setReminders] = useState<Record<string, boolean>>({});
  const [mobileTab, setMobileTab] = useState<'open' | 'mybid' | 'draw' | 'ended'>('open');
  const [mobileFilter, setMobileFilter] = useState<'ALL' | 'OPEN' | 'UPCOMING'>('ALL');
  const [mobileSearch, setMobileSearch] = useState('');
  const [mobileApplyRound, setMobileApplyRound] = useState<PresaleRound | null>(null);
  const [mobileLots, setMobileLots] = useState(1);
  const [mobileAgreed, setMobileAgreed] = useState(true);
  const [mobileSubmitting, setMobileSubmitting] = useState(false);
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

  const roundById = useMemo(() => new Map(rounds.map((r) => [r.id, r])), [rounds]);
  const groupedBids = useMemo(() => groupTickets(tickets, roundById), [tickets, roundById]);

  const liveRounds = useMemo(
    () =>
      rounds
        .filter((r) => isOpenRound(r.status) && !isEndedStatus(r.status))
        .sort((a, b) => Date.parse(a.end_at || a.draw_date || '') - Date.parse(b.end_at || b.draw_date || '')),
    [rounds]
  );

  const upcomingRounds = useMemo(
    () =>
      rounds
        .filter((r) => isUpcomingRound(r.status) && !isEndedStatus(r.status))
        .sort((a, b) => Date.parse(a.start_at || '') - Date.parse(b.start_at || '')),
    [rounds]
  );

  const endedRounds = useMemo(
    () =>
      rounds
        .filter((r) => isEndedStatus(r.status))
        .sort(
          (a, b) =>
            Date.parse(b.draw_date || b.created_at || '') -
            Date.parse(a.draw_date || a.created_at || '')
        ),
    [rounds]
  );

  const overviewRounds = useMemo(
    () =>
      rounds
        .filter((r) => !isEndedStatus(r.status))
        .sort((a, b) => {
          const openDelta = Number(isOpenRound(b.status)) - Number(isOpenRound(a.status));
          if (openDelta !== 0) return openDelta;
          return Date.parse(b.created_at || '') - Date.parse(a.created_at || '');
        }),
    [rounds]
  );

  const selectedRound = selectedRoundId ? roundById.get(selectedRoundId) || null : null;
  const selectedLotSize = selectedRound ? lotSizeOf(selectedRound) : 0;
  const selectedPerLot = selectedRound ? perLotPriceOf(selectedRound) : 0;
  const selectedMinLots = selectedRound ? minLotsOf(selectedRound) : 1;
  const selectedMaxLots = selectedRound ? maxLotsFor(selectedRound) : 0;
  const selectedFeePerLot = selectedRound ? feePerLotOf(selectedRound) : 0;

  useEffect(() => {
    if (selectedRoundId && rounds.some((r) => r.id === selectedRoundId)) return;
    const first = rounds.find((r) => isOpenRound(r.status)) || rounds[0];
    if (first) setSelectedRoundId(first.id);
  }, [rounds, selectedRoundId]);

  useEffect(() => {
    if (!selectedRound) return;
    const min = minLotsOf(selectedRound);
    const max = maxLotsFor(selectedRound);
    setLots(max > 0 ? Math.min(max, Math.max(min, 1)) : min);
    setFeedback(null);
    // Reset only when the selected offering changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoundId]);

  useEffect(() => {
    setSectorFilter('ALL');
  }, [tab]);

  const workspaceRounds = tab === 'overview' ? overviewRounds : liveRounds;
  const workspaceSymbols = useMemo(
    () => Array.from(new Set(workspaceRounds.map((r) => r.token_symbol).filter(Boolean))),
    [workspaceRounds]
  );
  const filteredWorkspaceRounds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workspaceRounds.filter((r) => {
      const matchSector = sectorFilter === 'ALL' || r.token_symbol === sectorFilter;
      const matchSearch =
        !q ||
        String(r.token_name || '').toLowerCase().includes(q) ||
        String(r.token_symbol || '').toLowerCase().includes(q);
      return matchSector && matchSearch;
    });
  }, [workspaceRounds, sectorFilter, search]);

  const filteredUpcoming = useMemo(() => {
    const q = upcomingSearch.trim().toLowerCase();
    if (!q) return upcomingRounds;
    return upcomingRounds.filter(
      (r) =>
        String(r.token_name || '').toLowerCase().includes(q) ||
        String(r.token_symbol || '').toLowerCase().includes(q)
    );
  }, [upcomingRounds, upcomingSearch]);

  const mobileFilteredRounds = useMemo(() => {
    const q = mobileSearch.trim().toLowerCase();
    return overviewRounds.filter((r) => {
      const matchFilter =
        mobileFilter === 'ALL' ||
        (mobileFilter === 'OPEN' ? isOpenRound(r.status) : !isOpenRound(r.status));
      const matchSearch =
        !q ||
        String(r.token_name || '').toLowerCase().includes(q) ||
        String(r.token_symbol || '').toLowerCase().includes(q);
      return matchFilter && matchSearch;
    });
  }, [overviewRounds, mobileFilter, mobileSearch]);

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
        const appliedShares = list.reduce((sum, t) => sum + Number(t.lots_count || 0) * lotSize, 0);
        const outcome =
          pending.length > 0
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

  const subscriptionSymbols = useMemo(
    () =>
      Array.from(
        new Set(
          groupedBids
            .map((g) => g.round?.token_symbol || g.tickets[0]?.token_symbol || '')
            .filter(Boolean)
        )
      ),
    [groupedBids]
  );

  const filteredSubscriptions = useMemo(
    () =>
      groupedBids.filter((g) => {
        if (bidFilter === 'ALL') return true;
        const symbol = g.round?.token_symbol || g.tickets[0]?.token_symbol || '';
        return symbol === bidFilter;
      }),
    [groupedBids, bidFilter]
  );

  const totalCommitted = useMemo(
    () => groupedBids.reduce((sum, g) => sum + g.principal + g.fee, 0),
    [groupedBids]
  );

  const pendingTickets = useMemo(
    () => tickets.filter((t) => t.result === 'PENDING'),
    [tickets]
  );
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

  const availableBalance = Number(user.main_balance || 0);
  const masked = (value: string) => (hideBalance ? '••••••' : value);

  const selectedShares = selectedRound ? lots * selectedLotSize : 0;
  const selectedSubtotal = selectedRound ? Number((lots * selectedPerLot).toFixed(2)) : 0;
  const selectedFee = selectedRound ? Number((lots * selectedFeePerLot).toFixed(2)) : 0;
  const selectedTotal = Number((selectedSubtotal + selectedFee).toFixed(2));

  const subscribeValidation = !selectedRound
    ? 'Select an offering first.'
    : !isOpenRound(selectedRound.status)
      ? 'This offering is not open for subscription.'
      : selectedMaxLots <= 0
        ? 'This offering is sold out.'
        : lots < selectedMinLots
          ? `Minimum ${selectedMinLots} lot${selectedMinLots === 1 ? '' : 's'}.`
          : lots > selectedMaxLots
            ? `Maximum ${selectedMaxLots} lot${selectedMaxLots === 1 ? '' : 's'} available.`
            : selectedTotal > availableBalance
              ? 'Insufficient Available Balance.'
              : null;

  const handleSubscribe = async () => {
    if (!selectedRound || subscribing || subscribeValidation) return;
    const idem = `${selectedRound.id}:${lots}:${Date.now().toString(36)}:${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    setSubscribing(true);
    try {
      await apiFetch('/api/presale/buy', {
        method: 'POST',
        body: JSON.stringify({
          round_id: selectedRound.id,
          lots_count: lots,
          idempotency_key: idem,
        }),
      });
      await Promise.all([loadPresale(), onRefresh().catch(() => {})]);
      setFeedback({
        ok: true,
        text: `Subscription confirmed for ${lots} lot${lots === 1 ? '' : 's'} of ${
          selectedRound.token_name || selectedRound.token_symbol
        }.`,
      });
      showNotice('ok', 'IPO subscription submitted.');
    } catch (err: any) {
      const message = err?.message || 'Failed to submit subscription.';
      setFeedback({ ok: false, text: message });
      showNotice('err', message);
    } finally {
      setSubscribing(false);
    }
  };

  const mobileLotSize = mobileApplyRound ? lotSizeOf(mobileApplyRound) : 0;
  const mobilePerLot = mobileApplyRound ? perLotPriceOf(mobileApplyRound) : 0;
  const mobileMinLots = mobileApplyRound ? minLotsOf(mobileApplyRound) : 1;
  const mobileMaxLots = mobileApplyRound ? maxLotsFor(mobileApplyRound) : 0;
  const mobileFeePerLot = mobileApplyRound ? feePerLotOf(mobileApplyRound) : 0;
  const mobileSubtotal = Number((mobileLots * mobilePerLot).toFixed(2));
  const mobileFeeAmount = Number((mobileLots * mobileFeePerLot).toFixed(2));
  const mobileTotal = Number((mobileSubtotal + mobileFeeAmount).toFixed(2));
  const mobileValidation = !mobileApplyRound
    ? ''
    : !isOpenRound(mobileApplyRound.status)
      ? 'This offering is not open for subscription.'
      : mobileMaxLots <= 0
        ? 'This offering is sold out.'
        : mobileLots < mobileMinLots
          ? `Minimum ${mobileMinLots} lot${mobileMinLots === 1 ? '' : 's'}.`
          : mobileLots > mobileMaxLots
            ? `Maximum ${mobileMaxLots} lot${mobileMaxLots === 1 ? '' : 's'} available.`
            : mobileTotal > availableBalance
              ? 'Insufficient Available Balance.'
              : !mobileAgreed
                ? 'Please accept the terms to continue.'
                : '';

  const openMobileApply = (r: PresaleRound) => {
    const min = minLotsOf(r);
    const max = maxLotsFor(r);
    setMobileLots(max > 0 ? Math.min(max, Math.max(min, 1)) : min);
    setMobileAgreed(true);
    setMobileApplyRound(r);
  };

  const handleMobileApply = async () => {
    if (!mobileApplyRound || mobileSubmitting || mobileValidation) return;
    const round = mobileApplyRound;
    const idem = `${round.id}:${mobileLots}:${Date.now().toString(36)}:${Math.random()
      .toString(36)
      .slice(2, 8)}`;
    setMobileSubmitting(true);
    try {
      await apiFetch('/api/presale/buy', {
        method: 'POST',
        body: JSON.stringify({
          round_id: round.id,
          lots_count: mobileLots,
          idempotency_key: idem,
        }),
      });
      await Promise.all([loadPresale(), onRefresh().catch(() => {})]);
      setMobileApplyRound(null);
      setMobileTab('mybid');
      showNotice(
        'ok',
        `Bid placed for ${mobileLots} lot${mobileLots === 1 ? '' : 's'} of ${
          round.token_name || round.token_symbol
        }.`
      );
    } catch (err: any) {
      showNotice('err', err?.message || 'Failed to submit bid.');
    } finally {
      setMobileSubmitting(false);
    }
  };

  const handleBoCheck = () => {
    const value = boInput.trim();
    const matchesAccount =
      value.length > 0 &&
      (value === accountId ||
        value === String(user.id) ||
        value.toLowerCase() === String(user.email || '').toLowerCase());
    const pendingDraws = groupedBids.filter((g) => g.result === 'PENDING').length;
    if (!matchesAccount) {
      setBoBanner(null);
      showNotice('err', 'No allotment found for this Account / BO ID.');
      return;
    }
    setBoBanner({
      allocatedLots: groupedBids.filter((g) => g.result === 'WIN').reduce((s, g) => s + g.lots, 0),
      allocatedUsd: groupedBids
        .filter((g) => g.result === 'WIN')
        .reduce((s, g) => s + g.principal + g.fee, 0),
      pendingDraws,
    });
    showNotice('ok', 'Account lookup completed.');
  };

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

  const tabs: { key: IpoTab; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'open', label: `Live Offerings (${liveRounds.length})` },
    { key: 'upcoming', label: `Upcoming (${upcomingRounds.length})` },
    { key: 'draw', label: 'Draw & Results' },
    { key: 'ended', label: 'Past Listings' },
  ];

  const activeTabLabel = tabs.find((t) => t.key === tab)?.label || 'Overview';
  const heroTitle: Record<IpoTab, string> = {
    overview: 'IPO Overview',
    open: 'Live Offerings',
    upcoming: 'Upcoming Offerings',
    draw: 'Draw & Results',
    ended: 'Past Listings',
  };

  if (!loaded) {
    return (
      <div
        className="mx-auto w-full max-w-[540px] space-y-4 pb-10 lg:max-w-none"
        aria-busy="true"
        aria-label="Loading IPO Share Management"
      >
        <div className="space-y-2">
          <div className="h-3 w-40 animate-pulse rounded bg-[#171717]" />
          <div className="h-7 w-64 animate-pulse rounded bg-[#171717]" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[84px] animate-pulse rounded-xl border border-[#262626] bg-[#0d0d0d]"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="h-[420px] animate-pulse rounded-xl border border-[#262626] bg-[#0d0d0d] lg:col-span-7" />
          <div className="h-[420px] animate-pulse rounded-xl border border-[#262626] bg-[#0d0d0d] lg:col-span-5" />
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

  const renderWorkspace = (list: PresaleRound[], title: string) => (
    <section className="grid grid-cols-1 gap-4 tabular-nums lg:grid-cols-12 lg:items-stretch">
      <div className="flex h-full flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 sm:p-6 lg:col-span-7">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-bold text-[#E2E2EA]">{title}</h2>
            <p className="text-[11px] text-[#9B8F79]">
              Click any offering below to calculate lots and buy in USDT.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSectorFilter('ALL')}
              className={`rounded-full px-3 py-1 text-[10px] font-bold transition ${
                sectorFilter === 'ALL'
                  ? 'bg-[#F0B90B] text-[#1a1200]'
                  : 'border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:text-[#F0B90B]'
              }`}
            >
              All ({list.length})
            </button>
            {workspaceSymbols.map((sym) => (
              <button
                key={sym}
                type="button"
                onClick={() => setSectorFilter(sym)}
                className={`rounded-full px-3 py-1 text-[10px] font-bold transition ${
                  sectorFilter === sym
                    ? 'bg-[#F0B90B] text-[#1a1200]'
                    : 'border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:text-[#F0B90B]'
                }`}
              >
                {sym}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8F79]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search offerings by name or ticker..."
            aria-label="Search IPO offerings"
            className="w-full rounded-full border border-[#262626] bg-transparent py-2 pl-10 pr-4 text-xs text-[#E2E2EA] placeholder-[#9B8F79] outline-none transition focus:border-[#F0B90B]/50"
          />
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 lg:max-h-[560px]">
          {filteredWorkspaceRounds.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#9B8F79]">
              {list.length === 0
                ? 'No offerings in this section right now.'
                : 'No offerings match this filter.'}
            </p>
          ) : (
            filteredWorkspaceRounds.map((r) => {
              const selected = selectedRoundId === r.id;
              const open = isOpenRound(r.status);
              const lotSize = lotSizeOf(r);
              const perLot = perLotPriceOf(r);
              const pct = Math.min(100, Math.max(0, Math.round(demandOf(r) * 100)));
              const code = (r.token_symbol || 'IPO').slice(0, 2).toUpperCase();
              const endMs = Date.parse(r.end_at || r.draw_date || '');
              const ends = Number.isFinite(endMs)
                ? open
                  ? formatCountdown(endMs, now)
                  : shortDate(r.start_at || r.end_at)
                : 'TBA';

              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRoundId(r.id)}
                  className={`flex w-full flex-col gap-3 rounded-xl p-4 text-left transition-all ${
                    selected
                      ? 'border-2 border-[#F0B90B] bg-[#0d0d0d]'
                      : 'border border-[#262626] bg-[#0d0d0d] hover:border-[#F0B90B]/40'
                  }`}
                >
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#F0B90B]/25 bg-[#0a0a0a] font-display text-xs font-extrabold text-[#F0B90B]">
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
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                            {r.token_name || r.token_symbol}
                          </span>
                          <span className="rounded bg-[#171717] px-1.5 py-0.5 text-[9px] font-bold text-[#D3C5AC]">
                            {r.token_symbol}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                              selected
                                ? 'bg-[#F0B90B] text-[#1a1200]'
                                : open
                                  ? 'bg-[#3FE397]/15 text-[#3FE397]'
                                  : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                            }`}
                          >
                            {selected ? 'Selected' : open ? 'Open' : 'Upcoming'}
                          </span>
                        </div>
                        <div className="truncate text-[11px] text-[#9B8F79]">
                          Token Launch • {fmtNum(Number(r.total_lots || 0))} Lots
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-left sm:text-right">
                      <div className="font-display text-sm font-bold text-[#F0B90B]">
                        ${formatUsd(Number(r.lot_price || 0))} / Share
                      </div>
                      <div className="text-[10px] text-[#9B8F79]">
                        1 Lot = {fmtNum(lotSize)} Shares (${formatUsd(perLot)})
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#262626]">
                      <div
                        className="h-full rounded-full bg-[#F0B90B] transition-all duration-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-[10px] font-semibold text-[#3FE397]">
                      {pct}% Filled • {open ? 'Ends' : 'Opens'} {ends}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="flex flex-col gap-4 lg:col-span-5">
        <div className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#E2E2EA]">Buy IPO Shares</h2>
              <p className="truncate text-[11px] text-[#9B8F79]">
                Applying for{' '}
                <span className="font-semibold text-[#F0B90B]">
                  {selectedRound
                    ? `${selectedRound.token_name || selectedRound.token_symbol} (${selectedRound.token_symbol})`
                    : 'No offering selected'}
                </span>
              </p>
            </div>
            {selectedRound && (
              <span className="shrink-0 rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/15 px-2.5 py-1 text-[11px] font-bold text-[#F0B90B]">
                {selectedRound.token_symbol}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#F0B90B]/30 bg-[#0a0a0a] p-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F0B90B] text-[#1a1200]">
                <Wallet className="h-4 w-4" />
              </span>
              <span className="truncate text-[11px] text-[#9B8F79]">Available Balance</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-display text-sm font-bold text-[#F0B90B]">
                {masked(`$${formatUsd(availableBalance)}`)} USDT
              </span>
              <button
                type="button"
                onClick={() => setHideBalance((v) => !v)}
                aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                className="text-[#9B8F79] transition hover:text-[#F0B90B]"
              >
                {hideBalance ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="ipo-lots" className="text-[11px] font-medium text-[#E2E2EA]">
                Buy Calculator (Lots)
              </label>
              <span className="truncate text-[10px] text-[#9B8F79]">
                {selectedRound
                  ? `1 Lot = ${fmtNum(selectedLotSize)} Shares ($${formatUsd(selectedPerLot)})`
                  : 'Select an offering'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Decrease lots"
                disabled={!selectedRound || lots <= selectedMinLots}
                onClick={() => setLots((l) => Math.max(selectedMinLots, l - 1))}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#E2E2EA] transition hover:border-[#F0B90B]/50 disabled:opacity-40"
              >
                <Minus className="h-4 w-4" />
              </button>
              <input
                id="ipo-lots"
                type="number"
                min={selectedMinLots}
                max={Math.max(selectedMinLots, selectedMaxLots)}
                value={lots}
                onChange={(e) => {
                  const next = Math.floor(Number(e.target.value) || 0);
                  if (!selectedRound) return;
                  setLots(Math.min(Math.max(selectedMinLots, next), Math.max(selectedMinLots, selectedMaxLots)));
                }}
                className="h-11 min-w-0 flex-1 rounded-lg border border-[#262626] bg-[#171717] text-center font-display text-base font-bold text-[#E2E2EA] outline-none transition focus:border-[#F0B90B]"
              />
              <button
                type="button"
                aria-label="Increase lots"
                disabled={!selectedRound || lots >= selectedMaxLots}
                onClick={() => setLots((l) => Math.min(selectedMaxLots, l + 1))}
                className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#E2E2EA] transition hover:border-[#F0B90B]/50 disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {[1, 2, 5, 10].map((preset) => {
                const active = lots === preset;
                const disabled = !selectedRound || preset > selectedMaxLots;
                return (
                  <button
                    key={preset}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setLots(Math.min(selectedMaxLots, Math.max(selectedMinLots, preset)))
                    }
                    className={`rounded-lg py-1.5 text-[10px] font-semibold transition ${
                      active
                        ? 'border border-[#F0B90B]/50 bg-[#171717] text-[#F0B90B]'
                        : 'border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:border-[#F0B90B]/40 hover:text-[#F0B90B] disabled:opacity-40'
                    }`}
                  >
                    {preset} Lot{preset > 1 ? 's' : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-[#9B8F79]">Calculated Shares</span>
              <span className="font-semibold text-[#E2E2EA]">
                {fmtNum(selectedShares)} {selectedRound?.token_symbol || ''}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9B8F79]">Subscription Fee</span>
              <span className="font-medium text-[#3FE397]">
                ${formatUsd(selectedFee)} {selectedFee === 0 ? '(Free)' : ''}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#262626] pt-2">
              <span className="font-semibold text-[#E2E2EA]">Total Payable</span>
              <span className="font-display text-base font-bold text-[#F0B90B]">
                ${formatUsd(selectedTotal)} USDT
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSubscribe}
            disabled={Boolean(subscribeValidation) || subscribing}
            aria-busy={subscribing}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#F0B90B] px-5 py-3 text-sm font-bold text-[#1a1200] transition hover:bg-[#FFD87F] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {subscribing ? (
              <LoadingBars />
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span className="truncate">
                  {selectedRound ? `Buy ${selectedRound.token_symbol} Shares` : 'Select an Offering'}
                </span>
              </>
            )}
          </button>

          {subscribeValidation && (
            <p className="-mt-1 text-center text-[10px] text-[#9B8F79]">{subscribeValidation}</p>
          )}

          {feedback && (
            <div
              className={`flex items-start gap-2 rounded-lg border p-3 text-[11px] ${
                feedback.ok
                  ? 'border-[#3FE397]/40 bg-[#3FE397]/10 text-[#3FE397]'
                  : 'border-[#FF4D4D]/40 bg-[#FF4D4D]/10 text-[#FF4D4D]'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3.5 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#E2E2EA]">Offering Summary</h3>
            <span className="rounded-full bg-[#3FE397]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#3FE397]">
              {selectedRound
                ? isOpenRound(selectedRound.status)
                  ? 'Subscription Active'
                  : selectedRound.status
                : 'No Selection'}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#9B8F79]">
            {selectedRound
              ? `${
                  selectedRound.token_name || selectedRound.token_symbol
                } is offered through Nepefy Token Launch. Subscribe in lots with USDT; if oversubscribed, allotment is decided by the draw and unallocated funds are refunded automatically.`
              : 'Select an offering to see its subscription summary.'}
          </p>
          <div className="space-y-2.5 text-[11px]">
            <div className="flex justify-between gap-2">
              <span className="text-[#9B8F79]">Total Offering</span>
              <span className="font-medium text-[#E2E2EA]">
                {selectedRound
                  ? `${fmtNum(Number(selectedRound.total_lots || 0) * selectedLotSize)} ${selectedRound.token_symbol}`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9B8F79]">Subscription Progress</span>
              <span className="font-medium text-[#3FE397]">
                {selectedRound ? `${(demandOf(selectedRound) * 100).toFixed(0)}% Subscribed` : '—'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9B8F79]">Min / Max Allocation</span>
              <span className="text-right font-medium text-[#E2E2EA]">
                {selectedRound
                  ? `${selectedMinLots} Lot ($${formatUsd(selectedMinLots * selectedPerLot)}) – ${selectedMaxLots} Lots ($${formatUsd(selectedMaxLots * selectedPerLot)})`
                  : '—'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9B8F79]">Allocation Method</span>
              <span className="font-medium text-[#3FE397]">Lottery Draw</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#9B8F79]">Issue Size</span>
              <span className="font-medium text-[#E2E2EA]">
                {selectedRound ? `$${formatUsd(issueSizeOf(selectedRound), 0)}` : '—'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#262626] pt-2.5">
              <span className="font-medium text-[#E2E2EA]">Public Listing Date</span>
              <span className="font-display text-sm font-bold text-[#F0B90B]">
                {selectedRound ? shortDate(selectedRound.listing_date || selectedRound.draw_date) : 'TBA'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  return (
    <div className="mx-auto w-full max-w-[540px] space-y-5 pb-10 tabular-nums lg:max-w-none">
      {/* ================= MOBILE IPO DESIGN ================= */}
      <div className="space-y-4 pb-2 lg:hidden">
        {/* Portfolio summary */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-bold uppercase tracking-widest text-[#9B8F79]">
              Portfolio Summary
            </h2>
            <button
              type="button"
              onClick={() => setHideBalance((v) => !v)}
              className="text-[10px] font-semibold text-[#F0B90B] transition hover:text-[#FFD87F]"
            >
              {hideBalance ? 'Show Balance' : 'Hide Balance'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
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
              <div className="truncate font-display text-base font-bold leading-tight text-[#3FE397]">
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
              <div className="truncate font-display text-base font-bold leading-tight text-[#E2E2EA]">
                {masked(`$${formatUsd(lockedBalance)}`)}
              </div>
              <div className="mt-1 text-[10px] font-medium text-[#F0B90B]">Escrow Secured</div>
            </div>

            <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-3.5">
              <div className="mb-1.5 flex items-center justify-between gap-1.5">
                <span className="truncate text-[11px] font-medium text-[#D3C5AC]">
                  Active Bids
                </span>
                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#F0B90B]" />
              </div>
              <div className="truncate font-display text-base font-bold leading-tight text-[#E2E2EA]">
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
              <div className="truncate font-display text-base font-bold leading-tight text-[#E2E2EA]">
                {masked(`$${formatUsd(totalAllocated)}`)}
              </div>
              <div className="mt-1 text-[10px] font-medium text-[#3FE397]">
                {winRatePct !== null
                  ? `Win Rate: ${winRatePct.toFixed(0)}%`
                  : 'No settled draws yet'}
              </div>
            </div>
          </div>
        </section>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="IPO sections"
          className="grid grid-cols-4 gap-1 rounded-full border border-[#262626] bg-[#0a0a0a] p-1"
        >
          {(
            [
              { key: 'open', label: 'Open Market' },
              { key: 'mybid', label: 'My Bid', badge: groupedBids.length },
              { key: 'draw', label: 'Draw & Result' },
              { key: 'ended', label: 'Ended' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={mobileTab === t.key}
              onClick={() => setMobileTab(t.key)}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-full px-1 py-2 text-[9px] font-bold transition min-[380px]:text-[10px] ${
                mobileTab === t.key
                  ? 'bg-[#F0B90B] text-[#1a1200] shadow-[0_0_16px_rgba(240,185,11,0.2)]'
                  : 'text-[#D3C5AC] hover:text-[#E2E2EA]'
              }`}
            >
              {t.label}
              {'badge' in t && t.badge > 0 && (
                <span
                  className={`inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-[8px] font-extrabold leading-none ${
                    mobileTab === t.key
                      ? 'bg-[#1a1200]/15 text-[#1a1200]'
                      : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Open Market */}
        {mobileTab === 'open' && (
          <div className="space-y-3">
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8F79]" />
                <input
                  type="text"
                  value={mobileSearch}
                  onChange={(e) => setMobileSearch(e.target.value)}
                  placeholder="Search IPOs by name or ticker..."
                  aria-label="Search IPOs"
                  className="w-full rounded-xl border border-[#262626] bg-[#0a0a0a] py-2.5 pl-10 pr-4 text-xs text-[#E2E2EA] placeholder-[#9B8F79] outline-none transition focus:border-[#F0B90B]/50"
                />
              </div>
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
                {(
                  [
                    { key: 'ALL', label: `All (${overviewRounds.length})` },
                    { key: 'OPEN', label: 'Live' },
                    { key: 'UPCOMING', label: 'Upcoming' },
                  ] as const
                ).map((pill) => {
                  const active = mobileFilter === pill.key;
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => setMobileFilter(pill.key)}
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

            {mobileFilteredRounds.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                {overviewRounds.length === 0
                  ? 'No IPOs available right now. New offerings will appear here.'
                  : 'No matching IPOs found.'}
              </div>
            ) : (
              mobileFilteredRounds.map((r) => {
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
                    className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4"
                  >
                    <div className="flex items-start justify-between gap-2.5">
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
                            <span
                              className={`text-[9px] font-bold uppercase ${
                                open ? 'text-[#F0B90B]' : 'text-[#3FE397]'
                              }`}
                            >
                              {open ? 'Live' : isUpcomingRound(r.status) ? 'Upcoming' : r.status}
                            </span>
                            <span className="h-1 w-1 rounded-full bg-[#262626]" />
                            <span className="text-[10px] text-[#9B8F79]">Token Launch</span>
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[#F0B90B]/20 bg-[#0a0a0a] px-2 py-1 font-mono text-[10px] font-semibold text-[#F0B90B]">
                        <Clock className="h-3 w-3" />
                        {countdownLabel}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl border border-[#262626] bg-[#0a0a0a] p-2.5">
                      <div>
                        <div className="text-[9px] uppercase text-[#9B8F79]">Issue Price</div>
                        <div className="mt-0.5 text-[11px] font-bold text-[#F0B90B]">
                          ${formatUsd(Number(r.lot_price || 0))}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[9px] uppercase text-[#9B8F79]">Min / Max Bid</div>
                        <div className="mt-0.5 truncate text-[10px] font-bold text-[#E2E2EA]">
                          ${formatUsd(minLots * perLot, 0)} - ${formatUsd(maxLots * perLot, 0)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[9px] uppercase text-[#9B8F79]">Lot Size</div>
                        <div className="mt-0.5 text-[11px] font-bold text-[#E2E2EA]">
                          {fmtNum(lotSize)} Shares
                        </div>
                      </div>
                    </div>

                    <div className="mt-3">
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

                    <button
                      type="button"
                      disabled={!open}
                      onClick={() => {
                        if (open) openMobileApply(r);
                      }}
                      className={`mt-3 w-full rounded-xl py-2.5 font-display text-xs font-bold transition ${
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
                  </article>
                );
              })
            )}
          </div>
        )}

        {/* My Bid */}
        {mobileTab === 'mybid' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#9B8F79]">Active &amp; Settled Bids</p>
              <span className="truncate font-mono text-[10px] font-semibold text-[#F0B90B]">
                BO ID: {accountId}
              </span>
            </div>

            {groupedBids.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                <p>You have no IPO bids yet.</p>
                <button
                  type="button"
                  onClick={() => setMobileTab('open')}
                  className="mt-3 text-[11px] font-bold text-[#F0B90B] transition hover:text-[#FFD87F]"
                >
                  Browse Open Market
                </button>
              </div>
            ) : (
              groupedBids.map((g) => {
                const meta = bidStatusMeta(g.result);
                const company =
                  g.round?.token_name ||
                  g.tickets[0]?.token_name ||
                  g.round?.token_symbol ||
                  g.tickets[0]?.token_symbol ||
                  'IPO';
                const symbol = g.round?.token_symbol || g.tickets[0]?.token_symbol || '';
                return (
                  <article
                    key={g.key}
                    className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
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
                          {g.bidId} • {formatDateTime(g.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}
                      >
                        {meta.label}
                      </span>
                    </div>

                    <div className="mt-2.5 space-y-1.5 border-y border-[#1f1f1f] py-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Shares ({g.lots} Lots)</span>
                        <span className="font-semibold text-[#E2E2EA]">{fmtNum(g.shares)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Locked Amount</span>
                        <span className="font-bold text-[#F0B90B]">
                          ${formatUsd(g.principal + g.fee)}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-[#9B8F79]">
                        Draw: {shortDate(g.round?.draw_date)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileTab('draw')}
                        className="text-[11px] font-semibold text-[#F0B90B] transition hover:text-[#FFD87F]"
                      >
                        {g.result === 'PENDING' ? 'Track Draw' : 'View Result'}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        )}

        {/* Draw & Result */}
        {mobileTab === 'draw' && (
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
                <div className="mt-2.5 border-l-2 border-[#F0B90B] pl-3 text-[11px] leading-relaxed text-[#E2E2EA]">
                  <span className="font-bold text-[#F0B90B]">Verified:</span> Account{' '}
                  <span className="font-mono">{accountId}</span> has{' '}
                  <strong>{boBanner.allocatedLots}</strong> allocated lot
                  {boBanner.allocatedLots === 1 ? '' : 's'} worth{' '}
                  <span className="font-semibold text-[#F0B90B]">
                    ${formatUsd(boBanner.allocatedUsd)}
                  </span>{' '}
                  and <strong>{boBanner.pendingDraws}</strong> pending draw
                  {boBanner.pendingDraws === 1 ? '' : 's'}.
                </div>
              )}
            </section>

            {resultGroups.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                No draw results yet. Apply for an open IPO to enter the allotment draw.
              </div>
            ) : (
              resultGroups.map((g) => (
                <article
                  key={g.roundId}
                  className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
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
                      className={`shrink-0 whitespace-nowrap text-[10px] font-bold ${
                        g.kind === 'loss' ? 'text-[#9B8F79]' : 'text-[#F0B90B]'
                      }`}
                    >
                      {g.outcome}
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2 border-y border-[#1f1f1f] py-2 text-center text-[11px]">
                    <div>
                      <div className="text-[9px] uppercase text-[#9B8F79]">Applied</div>
                      <div className="mt-0.5 font-bold text-[#E2E2EA]">
                        {fmtNum(g.appliedShares)} Sh
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase text-[#9B8F79]">Allocated</div>
                      <div className="mt-0.5 font-bold text-[#F0B90B]">
                        {g.hasPending && !g.hasWin ? 'Pending' : `$${formatUsd(g.allocatedAmount)}`}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase text-[#9B8F79]">Refund</div>
                      <div className="mt-0.5 font-bold text-[#3FE397]">
                        {g.hasPending && !g.hasLoss ? 'Pending' : `$${formatUsd(g.refundAmount)}`}
                      </div>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        )}

        {/* Ended */}
        {mobileTab === 'ended' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-[#9B8F79]">Completed &amp; Settled Offerings</p>
              {avgEndedReturn !== null && (
                <span
                  className={`text-[10px] font-semibold ${
                    avgEndedReturn >= 0 ? 'text-[#3FE397]' : 'text-[#FF4D4D]'
                  }`}
                >
                  Avg: {avgEndedReturn >= 0 ? '+' : ''}
                  {avgEndedReturn.toFixed(1)}%
                </span>
              )}
            </div>

            {endedRounds.length === 0 ? (
              <div className="rounded-2xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
                No ended IPOs yet.
              </div>
            ) : (
              endedRounds.map((r) => {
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
                    </div>
                    <div className="shrink-0 text-right">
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
              })
            )}
          </div>
        )}
      </div>

      {/* Mobile apply sheet */}
      {mobileApplyRound && (
        <div
          className="fixed inset-0 z-[95] flex items-end justify-center lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mobile-ipo-apply-title"
        >
          <button
            type="button"
            aria-label="Close apply sheet"
            onClick={() => {
              if (!mobileSubmitting) setMobileApplyRound(null);
            }}
            className="absolute inset-0 bg-black/75 backdrop-blur-sm"
          />
          <div className="relative max-h-[90dvh] w-full max-w-[540px] overflow-y-auto rounded-t-[24px] border-t border-[#F0B90B]/40 bg-[#0d0d0d] p-5 pb-7 shadow-[0_-15px_50px_rgba(240,185,11,0.12)]">
            <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-[#262626]" />

            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-block rounded-full bg-[#F0B90B]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]">
                  {mobileApplyRound.status} • {mobileApplyRound.token_symbol}
                </span>
                <h3
                  id="mobile-ipo-apply-title"
                  className="mt-1 truncate font-display text-lg font-bold text-[#E2E2EA]"
                >
                  {mobileApplyRound.token_name || mobileApplyRound.token_symbol}
                </h3>
                <p className="text-xs text-[#D3C5AC]">
                  Issue Price: ${formatUsd(Number(mobileApplyRound.lot_price || 0))} • Lot Size:{' '}
                  {fmtNum(mobileLotSize)} Shares
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!mobileSubmitting) setMobileApplyRound(null);
                }}
                aria-label="Close"
                className="h-8 w-8 shrink-0 text-[#9B8F79] transition hover:text-[#E2E2EA]"
              >
                <X className="mx-auto h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#1f1f1f] pb-2">
              <span className="text-[10px] uppercase tracking-wide text-[#9B8F79]">
                Account / BO ID
              </span>
              <span className="truncate font-mono text-xs text-[#E2E2EA]">{accountId}</span>
            </div>

            <div className="border-y border-[#1f1f1f] py-3.5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#D3C5AC]">Select Lots</span>
                <span className="truncate text-xs font-semibold text-[#F0B90B]">
                  {mobileLots} Lot{mobileLots === 1 ? '' : 's'} ({fmtNum(mobileLots * mobileLotSize)}{' '}
                  Shares)
                </span>
              </div>

              <div className="mb-3 flex items-center justify-between gap-3">
                <button
                  type="button"
                  aria-label="Decrease lots"
                  disabled={mobileLots <= mobileMinLots || mobileMaxLots <= 0}
                  onClick={() => setMobileLots((l) => Math.max(mobileMinLots, l - 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#262626] text-[#E2E2EA] transition hover:border-[#F0B90B]/50 disabled:opacity-40"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <div className="min-w-0 text-center">
                  <span className="font-display text-2xl font-extrabold text-[#E2E2EA]">
                    {fmtNum(mobileLots * mobileLotSize)}
                  </span>
                  <span className="block text-[10px] text-[#9B8F79]">Shares</span>
                </div>
                <button
                  type="button"
                  aria-label="Increase lots"
                  disabled={mobileLots >= mobileMaxLots || mobileMaxLots <= 0}
                  onClick={() => setMobileLots((l) => Math.min(mobileMaxLots, l + 1))}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#262626] text-[#E2E2EA] transition hover:border-[#F0B90B]/50 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {[1, 2, 5, 10].map((preset) => {
                  const disabled = preset > mobileMaxLots;
                  const active = mobileLots === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      disabled={disabled}
                      onClick={() =>
                        setMobileLots(Math.min(mobileMaxLots, Math.max(mobileMinLots, preset)))
                      }
                      className={`rounded-lg py-1.5 text-[10px] font-semibold transition ${
                        active
                          ? 'bg-[#F0B90B] font-bold text-[#1a1200]'
                          : 'border border-[#262626] text-[#D3C5AC] hover:border-[#F0B90B]/40 disabled:opacity-40'
                      }`}
                    >
                      {preset} Lot{preset > 1 ? 's' : ''}
                    </button>
                  );
                })}
              </div>

              <p className="mt-2.5 text-[10px] text-[#9B8F79]">
                Min {mobileMinLots} lot{mobileMinLots === 1 ? '' : 's'} • Max {mobileMaxLots} lot
                {mobileMaxLots === 1 ? '' : 's'} available
              </p>
            </div>

            <div className="mt-3.5 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 text-[#9B8F79]">
                <span>Subtotal</span>
                <span className="font-semibold text-[#E2E2EA]">${formatUsd(mobileSubtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[#9B8F79]">
                <span>Service Fee</span>
                <span className="font-semibold text-[#E2E2EA]">${formatUsd(mobileFeeAmount)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[#9B8F79]">
                <span>Available Balance</span>
                <span className="font-semibold text-[#3FE397]">${formatUsd(availableBalance)}</span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-[#1f1f1f] pt-2">
                <span className="font-semibold text-[#E2E2EA]">Total Payable</span>
                <span className="font-display text-base font-extrabold text-[#F0B90B]">
                  ${formatUsd(mobileTotal)}
                </span>
              </div>
            </div>

            <label className="mt-4 flex cursor-pointer select-none items-start gap-2.5">
              <input
                type="checkbox"
                checked={mobileAgreed}
                onChange={(e) => setMobileAgreed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-[#F0B90B]"
              />
              <span className="text-[10px] leading-relaxed text-[#D3C5AC]">
                I confirm that I have reviewed the offering terms and authorize the platform to lock
                the total payable amount in escrow until allotment completion.
              </span>
            </label>

            {mobileValidation && (
              <p role="alert" className="mt-2 text-[11px] font-medium text-[#FF4D4D]">
                {mobileValidation}
              </p>
            )}

            <button
              type="button"
              onClick={handleMobileApply}
              disabled={Boolean(mobileValidation) || mobileSubmitting}
              aria-busy={mobileSubmitting}
              className="mt-4 flex w-full items-center justify-center rounded-xl bg-[#F0B90B] py-3.5 font-display text-sm font-extrabold text-[#1a1200] shadow-[0_6px_24px_rgba(240,185,11,0.28)] transition hover:bg-[#FFD87F] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mobileSubmitting ? <LoadingBars /> : 'Submit Bid'}
            </button>
          </div>
        </div>
      )}
      <div className="hidden space-y-5 lg:block">
      {/* Hero */}
      <section className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#9B8F79]">
            <span>Investment</span>
            <span>&gt;</span>
            <span>IPO Shares</span>
            <span>&gt;</span>
            <span className="text-[#F0B90B]">{activeTabLabel}</span>
          </div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#E2E2EA] lg:text-3xl">
            {heroTitle[tab].replace(' Offerings', '')}{' '}
            <span className="text-[#F0B90B]">
              {heroTitle[tab].endsWith('Offerings') ? 'Offerings' : ''}
            </span>
          </h1>
          <p className="max-w-2xl text-xs text-[#9B8F79]">
            Subscribe to token launch offerings in USDT, track allotment and manage your IPO
            shares in one place.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={refreshing}
            aria-label="Refresh IPO data"
            title="Refresh"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#D3C5AC] transition hover:text-[#F0B90B] disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <div
            role="tablist"
            aria-label="IPO sections"
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto rounded-xl border border-[#262626] bg-[#0a0a0a] p-1"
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
                  className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-[10.5px] font-semibold transition ${
                    active
                      ? 'bg-[#F0B90B] font-bold text-[#1a1200]'
                      : 'text-[#D3C5AC] hover:text-[#E2E2EA]'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* KPI strip */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
            <Rocket className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="text-[9.5px] text-[#9B8F79]">Live Offerings</span>
            <div className="font-display text-lg font-bold text-[#E2E2EA]">
              {liveRounds.length}{' '}
              <span className="text-[10px] font-semibold text-[#3FE397]">Open Now</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
            <Tag className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="text-[9.5px] text-[#9B8F79]">Selected Share Price</span>
            <div className="truncate font-display text-lg font-bold text-[#E2E2EA]">
              {selectedRound ? `$${formatUsd(Number(selectedRound.lot_price || 0))}` : '—'}{' '}
              <span className="text-[10px] font-semibold text-[#9B8F79]">USDT</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
            <Layers className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="text-[9.5px] text-[#9B8F79]">1 Lot Size</span>
            <div className="font-display text-lg font-bold text-[#E2E2EA]">
              {selectedRound ? fmtNum(selectedLotSize) : '—'}{' '}
              <span className="text-[10px] font-semibold text-[#F0B90B]">
                (${formatUsd(selectedPerLot)})
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3.5 py-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#F0B90B]">
            <CalendarDays className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="text-[9.5px] text-[#9B8F79]">Subscription Period</span>
            <div className="truncate font-display text-sm font-bold text-[#E2E2EA]">
              {selectedRound
                ? `${shortDate(selectedRound.start_at)} – ${shortDate(
                    selectedRound.end_at || selectedRound.draw_date
                  )}`
                : 'TBA'}
            </div>
          </div>
        </div>
      </section>

      {(tab === 'open' || tab === 'overview') &&
        renderWorkspace(
          workspaceRounds,
          tab === 'overview' ? 'All IPO Offerings' : 'All Live IPO Shares'
        )}

      {tab === 'upcoming' && (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          <div className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 sm:p-6 lg:col-span-7">
            <div>
              <h2 className="font-display text-lg font-bold text-[#E2E2EA]">Upcoming Offerings</h2>
              <p className="text-[11px] text-[#9B8F79]">
                Announced offerings waiting to open for subscription.
              </p>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9B8F79]" />
              <input
                type="text"
                value={upcomingSearch}
                onChange={(e) => setUpcomingSearch(e.target.value)}
                placeholder="Search upcoming offerings..."
                aria-label="Search upcoming offerings"
                className="w-full rounded-full border border-[#262626] bg-transparent py-2 pl-10 pr-4 text-xs text-[#E2E2EA] placeholder-[#9B8F79] outline-none transition focus:border-[#F0B90B]/50"
              />
            </div>
            {filteredUpcoming.length === 0 ? (
              <p className="py-8 text-center text-xs text-[#9B8F79]">
                {upcomingRounds.length === 0
                  ? 'No upcoming offerings announced yet.'
                  : 'No upcoming offerings match your search.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {filteredUpcoming.map((r) => {
                  const reminded = Boolean(reminders[r.id]);
                  return (
                    <article
                      key={r.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-[#262626] bg-[#0a0a0a] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                              {r.token_name || r.token_symbol}
                            </h3>
                            <span className="text-[9px] font-bold text-[#9B8F79]">
                              {r.token_symbol}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wide text-[#60A5FA]">
                            Upcoming
                          </p>
                        </div>
                        <span className="shrink-0 whitespace-nowrap text-[10px] font-semibold text-[#60A5FA]">
                          {r.start_at && Date.parse(r.start_at) <= now
                            ? 'Opening soon'
                            : `Opens ${shortDate(r.start_at)}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 divide-x divide-[#1f1f1f] border-y border-[#1f1f1f] py-2.5 text-[11px]">
                        <div className="min-w-0 pr-2">
                          <div className="text-[9px] uppercase text-[#9B8F79]">Issue Price</div>
                          <div className="mt-0.5 font-bold text-[#F0B90B]">
                            ${formatUsd(Number(r.lot_price || 0))}
                          </div>
                        </div>
                        <div className="min-w-0 px-2">
                          <div className="text-[9px] uppercase text-[#9B8F79]">Issue Size</div>
                          <div className="mt-0.5 truncate font-bold text-[#E2E2EA]">
                            ${formatUsd(issueSizeOf(r), 0)}
                          </div>
                        </div>
                        <div className="min-w-0 pl-2">
                          <div className="text-[9px] uppercase text-[#9B8F79]">Lot Size</div>
                          <div className="mt-0.5 font-bold text-[#E2E2EA]">
                            {fmtNum(lotSizeOf(r))}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleReminder(r)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-[11px] font-bold transition ${
                          reminded
                            ? 'border border-[#3FE397]/40 text-[#3FE397]'
                            : 'bg-[#F0B90B] text-[#1a1200] hover:bg-[#FFD87F]'
                        }`}
                      >
                        {reminded ? <BellRing className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
                        {reminded ? 'Reminder Set' : 'Notify Me'}
                      </button>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="space-y-4 lg:sticky lg:top-6 lg:col-span-5">
            <div className="rounded-xl border border-[#262626] bg-[#0d0d0d] p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-[#E2E2EA]">Upcoming Pipeline</h2>
                <span className="text-[10px] font-bold text-[#60A5FA]">Announced</span>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4">
                <div>
                  <dt className="text-[10px] text-[#9B8F79]">Total Pipeline Size</dt>
                  <dd className="mt-0.5 font-display text-base font-bold text-[#F0B90B]">
                    ${formatUsd(
                      upcomingRounds.reduce((sum, r) => sum + issueSizeOf(r), 0),
                      0
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] text-[#9B8F79]">Your Reminders</dt>
                  <dd className="mt-0.5 font-display text-base font-bold text-[#60A5FA]">
                    {Object.values(reminders).filter(Boolean).length} Set
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-[11px] leading-relaxed text-[#9B8F79]">
                Reminders are stored on this device. Subscription opens at the announced start
                date.
              </p>
            </div>
            <div className="rounded-xl border border-[#262626] bg-[#0d0d0d] p-5">
              <h2 className="font-display text-sm font-bold text-[#E2E2EA]">Pre-IPO Checklist</h2>
              <ul className="mt-3 space-y-2.5 text-xs text-[#D3C5AC]">
                <li className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#F0B90B]" />
                  <span>Keep enough USD balance for the lot price plus the network fee.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#F0B90B]" />
                  <span>Review the minimum and maximum lots allowed for each offering.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#F0B90B]" />
                  <span>Check Draw &amp; Results after the allotment date for the outcome.</span>
                </li>
              </ul>
            </div>
          </aside>
        </section>
      )}

      {tab === 'draw' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-[#F0B90B]/30 bg-[#0d0d0d] p-4 sm:p-6">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-xl">
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-[#E2E2EA]">
                  <Search className="h-5 w-5 text-[#F0B90B]" />
                  BO ID Allotment Checker
                </h2>
                <p className="mt-1 text-[11px] text-[#9B8F79]">
                  Enter your Account / BO ID to verify allotment, allocated amount and pending
                  draws.
                </p>
              </div>
              <div className="w-full lg:w-[440px]">
                <div className="flex gap-2.5">
                  <input
                    type="text"
                    value={boInput}
                    onChange={(e) => setBoInput(e.target.value)}
                    placeholder="Enter Account / BO ID"
                    aria-label="Account or BO ID"
                    className="min-w-0 flex-1 rounded-xl border border-[#F0B90B]/30 bg-[#0a0a0a] px-4 py-2.5 font-mono text-xs text-[#E2E2EA] outline-none transition focus:border-[#F0B90B]"
                  />
                  <button
                    type="button"
                    onClick={handleBoCheck}
                    className="shrink-0 rounded-xl bg-[#F0B90B] px-5 py-2.5 text-xs font-bold text-[#1a1200] transition hover:bg-[#FFD87F]"
                  >
                    Check Result
                  </button>
                </div>
                {boBanner && (
                  <div className="mt-3 rounded-xl border border-[#F0B90B]/30 bg-[#0a0a0a] p-3 text-[11px] leading-relaxed text-[#E2E2EA]">
                    <span className="font-bold text-[#F0B90B]">Verified:</span> Account{' '}
                    <span className="font-mono">{accountId}</span> has{' '}
                    <strong>{boBanner.allocatedLots}</strong> allocated lot
                    {boBanner.allocatedLots === 1 ? '' : 's'} worth{' '}
                    <span className="font-semibold text-[#F0B90B]">
                      ${formatUsd(boBanner.allocatedUsd)}
                    </span>{' '}
                    and <strong>{boBanner.pendingDraws}</strong> pending draw
                    {boBanner.pendingDraws === 1 ? '' : 's'}.
                  </div>
                )}
              </div>
            </div>
          </section>

          {resultGroups.length === 0 ? (
            <p className="rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
              No draw results yet. Apply for an open IPO to enter the allotment draw.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {resultGroups.map((g) => (
                  <article
                    key={g.roundId}
                    className="rounded-xl border border-[#262626] bg-[#0d0d0d] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-sm font-bold text-[#E2E2EA]">
                          {g.name}
                        </h3>
                        <p className="mt-0.5 text-[10px] text-[#9B8F79]">
                          Draw: {shortDate(g.drawDate)}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 whitespace-nowrap text-[10px] font-bold ${
                          g.kind === 'loss' ? 'text-[#9B8F79]' : 'text-[#F0B90B]'
                        }`}
                      >
                        {g.outcome}
                      </span>
                    </div>
                    <dl className="mt-3 space-y-1.5 text-[11px]">
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#9B8F79]">Applied</dt>
                        <dd className="font-semibold text-[#E2E2EA]">
                          {fmtNum(g.appliedShares)} Sh
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#9B8F79]">Allocated</dt>
                        <dd className="font-semibold text-[#F0B90B]">
                          {g.hasPending && !g.hasWin ? 'Pending' : `$${formatUsd(g.allocatedAmount)}`}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#9B8F79]">Refund</dt>
                        <dd className="font-semibold text-[#3FE397]">
                          {g.hasPending && !g.hasLoss ? 'Pending' : `$${formatUsd(g.refundAmount)}`}
                        </dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#262626] bg-[#0d0d0d]">
                <table className="w-full min-w-[820px] text-left">
                  <thead>
                    <tr className="border-b border-[#262626] text-[9px] font-bold uppercase tracking-wide text-[#9B8F79]">
                      <th className="px-4 py-3">Company</th>
                      <th className="px-4 py-3">Draw Date</th>
                      <th className="px-4 py-3">Applied</th>
                      <th className="px-4 py-3">Allocated</th>
                      <th className="px-4 py-3">Refund</th>
                      <th className="px-4 py-3 text-right">Outcome</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1a1a1a] text-xs">
                    {resultGroups.map((g) => (
                      <tr key={g.roundId}>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-display font-bold text-[#E2E2EA]">{g.name}</div>
                          <div className="text-[10px] text-[#9B8F79]">{g.symbol || 'IPO'}</div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[#9B8F79]">
                          {shortDate(g.drawDate)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[#E2E2EA]">
                          {fmtNum(g.appliedShares)} Sh
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#F0B90B]">
                          {g.hasPending && !g.hasWin ? 'Pending' : `$${formatUsd(g.allocatedAmount)}`}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#3FE397]">
                          {g.hasPending && !g.hasLoss ? 'Pending' : `$${formatUsd(g.refundAmount)}`}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-[10px] font-bold text-[#D3C5AC]">
                          {g.outcome}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'ended' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 sm:p-5">
              <div className="text-[10px] uppercase tracking-wide text-[#9B8F79]">
                Average Est. Return
              </div>
              <div
                className={`mt-0.5 font-display text-2xl font-extrabold ${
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
              <div className="mt-0.5 text-[10px] text-[#9B8F79]">Across completed offerings</div>
            </div>
            <div className="rounded-xl border border-[#F0B90B]/30 bg-[#0d0d0d] p-4 sm:p-5">
              <div className="text-[10px] uppercase tracking-wide text-[#9B8F79]">Best Performer</div>
              <div className="mt-0.5 font-display text-2xl font-extrabold text-[#F0B90B]">
                {bestEnded
                  ? `${gainPctOf(bestEnded) >= 0 ? '+' : ''}${gainPctOf(bestEnded).toFixed(1)}%`
                  : '—'}
              </div>
              <div className="mt-0.5 truncate text-[10px] text-[#9B8F79]">
                {bestEnded ? bestEnded.token_name || bestEnded.token_symbol : 'No settled offerings'}
              </div>
            </div>
            <div className="rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 sm:p-5">
              <div className="text-[10px] uppercase tracking-wide text-[#9B8F79]">
                Total Listed IPOs
              </div>
              <div className="mt-0.5 font-display text-2xl font-extrabold text-[#E2E2EA]">
                {endedRounds.length}
              </div>
              <div className="mt-0.5 text-[10px] text-[#3FE397]">
                {positiveEndedCount} positive return{positiveEndedCount === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          {endedRounds.length === 0 ? (
            <p className="rounded-xl border border-[#262626] bg-[#0d0d0d] p-6 text-center text-xs text-[#9B8F79]">
              No ended IPOs yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#262626] bg-[#0d0d0d]">
              <table className="w-full min-w-[900px] text-left">
                <thead>
                  <tr className="border-b border-[#262626] text-[9px] font-bold uppercase tracking-wide text-[#9B8F79]">
                    <th className="px-4 py-3">Company</th>
                    <th className="px-4 py-3">Symbol</th>
                    <th className="px-4 py-3">Issue Price</th>
                    <th className="px-4 py-3">Win Payout</th>
                    <th className="px-4 py-3">Subscribed</th>
                    <th className="px-4 py-3">Winning #</th>
                    <th className="px-4 py-3 text-right">Est. Return</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1a1a1a] text-xs">
                  {endedRounds.map((r) => {
                    const gain = gainPctOf(r);
                    const isPos = gain >= 0;
                    return (
                      <tr key={r.id}>
                        <td className="whitespace-nowrap px-4 py-3 font-display font-bold text-[#E2E2EA]">
                          {r.token_name || r.token_symbol}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[#D3C5AC]">
                          {r.token_symbol}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[#E2E2EA]">
                          ${formatUsd(Number(r.lot_price || 0))}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[#E2E2EA]">
                          ${formatUsd(Number(r.projected_win_payout || 0))}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#F0B90B]">
                          {demandOf(r).toFixed(2)}x
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[#9B8F79]">
                          {r.winning_number || '—'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span
                            className={`font-display text-[11px] font-extrabold ${
                              isPos ? 'text-[#3FE397]' : 'text-[#FF4D4D]'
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
          )}
        </div>
      )}

      {(tab === 'open' || tab === 'overview') && (
        <section className="flex flex-col gap-4 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-display text-lg font-bold text-[#E2E2EA]">
                My Live IPO Subscriptions
              </h2>
              <p className="text-[11px] text-[#9B8F79]">
                Track your active orders across all IPO offerings.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setBidFilter('ALL')}
                className={`rounded-full px-3 py-1 text-[10px] font-bold transition ${
                  bidFilter === 'ALL'
                    ? 'bg-[#F0B90B] text-[#1a1200]'
                    : 'border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:text-[#F0B90B]'
                }`}
              >
                All
              </button>
              {subscriptionSymbols.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setBidFilter(sym)}
                  className={`rounded-full px-3 py-1 text-[10px] font-bold transition ${
                    bidFilter === sym
                      ? 'bg-[#F0B90B] text-[#1a1200]'
                      : 'border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:text-[#F0B90B]'
                  }`}
                >
                  {sym}
                </button>
              ))}
              <span className="rounded-full border border-[#262626] bg-[#0a0a0a] px-3 py-1 text-[10px] text-[#9B8F79]">
                Total:{' '}
                <strong className="text-[#F0B90B]">
                  {masked(`$${formatUsd(totalCommitted)}`)}
                </strong>
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left border-collapse">
              <thead>
                <tr className="border-b border-[#262626] text-[9px] font-bold uppercase tracking-wide text-[#9B8F79]">
                  <th className="py-3 pr-4">Order ID</th>
                  <th className="px-4 py-3">IPO Offering</th>
                  <th className="px-4 py-3">Lots</th>
                  <th className="px-4 py-3">Shares</th>
                  <th className="px-4 py-3">Amount (USDT)</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="py-3 pl-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1a1a1a] text-xs">
                {filteredSubscriptions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[#9B8F79]">
                      {groupedBids.length === 0
                        ? 'No IPO subscriptions yet. Buy shares from a live offering above.'
                        : 'No subscriptions under this filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredSubscriptions.map((g) => {
                    const meta = bidStatusMeta(g.result);
                    const name =
                      g.round?.token_name ||
                      g.tickets[0]?.token_name ||
                      g.round?.token_symbol ||
                      g.tickets[0]?.token_symbol ||
                      'IPO';
                    const symbol = g.round?.token_symbol || g.tickets[0]?.token_symbol || '';
                    return (
                      <tr key={g.key} className="transition hover:bg-white/[0.02]">
                        <td className="whitespace-nowrap py-3.5 pr-4 font-medium text-[#E2E2EA]">
                          #{g.bidId}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-[#F0B90B]" />
                            <span className="font-medium text-[#E2E2EA]">{name}</span>
                            <span className="rounded bg-[#171717] px-1.5 py-0.5 text-[9px] font-bold text-[#D3C5AC]">
                              {symbol}
                            </span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-[#E2E2EA]">
                          {g.lots} Lot{g.lots === 1 ? '' : 's'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-[#E2E2EA]">
                          {fmtNum(g.shares)} {symbol}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-medium text-[#F0B90B]">
                          ${formatUsd(g.principal + g.fee)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-[#9B8F79]">
                          {formatDateTime(g.createdAt)}
                        </td>
                        <td className="whitespace-nowrap py-3.5 pl-4 text-right">
                          <span
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${meta.cls}`}
                          >
                            {meta.label}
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
      )}

      </div>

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
