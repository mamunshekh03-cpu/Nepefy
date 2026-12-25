import React, { useEffect, useMemo, useState } from 'react';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { PLAN_PACKAGES as PACKAGES, type PlanCode } from '../lib/planPackages';
import { LoadingBars } from './LoadingBars';
import type {
  StakingDailyLog,
  StakingExitSettlement,
  StakingPosition,
  StakingProfitSummary,
  UserProfile,
} from '../types';

interface FixedPlanViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
  onBack?: () => void;
  onNavigateFunding?: (mode?: 'DEPOSIT' | 'WITHDRAW') => void;
}

// Plan catalogue lives in src/lib/planPackages.ts so the Overview dashboard
// and this page never drift apart.

// Mirrors the backend settlement rule (server/investmentMath.ts).
const EXIT_PENALTY_RATE = 0.05;

type PositionFilter = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'EMERGENCY_WITHDRAWN';

const GOLD_BTN = 'bg-[#F0B90B]';
const GV_CARD = 'rounded-2xl border border-[#262626] bg-[#0d0d0d]';
const GV_CARD_INNER = 'rounded-xl border border-[#262626] bg-[#0a0a0a]';

const roundMoney = (value: number): number => Math.round((Number(value) || 0) * 100) / 100;

const formatDailyRate = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '0.00';
  return val < 0.1 ? val.toFixed(3) : formatUsd(val);
};

/** Same integer-cent math as computeMonthlyProfit() on the server. */
const calcMonthlyProfit = (principal: number, annualRoiPct: number): number => {
  const principalCents = Math.max(0, Math.round((Number(principal) || 0) * 100));
  const roi = Math.max(0, Number(annualRoiPct) || 0);
  return Math.round((principalCents * roi) / 1200) / 100;
};

/** Same 30-day daily amount as computeDailyProfit() on the server. */
const calcDailyProfit = (monthlyProfit: number): number =>
  Math.round((Math.round((Number(monthlyProfit) || 0) * 100)) / 30) / 100;

const maturityDateLabel = (months: number): string => {
  const now = new Date();
  const day = now.getDate();
  const d = new Date(now.getFullYear(), now.getMonth(), 1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

export const FixedPlanView: React.FC<FixedPlanViewProps> = ({ user, onRefresh }) => {
  const [positions, setPositions] = useState<StakingPosition[]>([]);
  const [dailyLogs, setDailyLogs] = useState<StakingDailyLog[]>([]);
  const [profitSummary, setProfitSummary] = useState<StakingProfitSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPkg, setSelectedPkg] = useState<PlanCode>('12M');
  const [amount, setAmount] = useState('0.00');
  const [profitDestination] = useState<'MAIN' | 'CLAIMABLE'>('MAIN');
  const [statusFilter, setStatusFilter] = useState<PositionFilter>('ACTIVE');
  const [mobileTab, setMobileTab] = useState<'overview' | 'open' | 'active' | 'profit'>('overview');
  const [planCategory, setPlanCategory] = useState<'ALL' | 'FIXED' | 'FLEXIBLE'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [claimingAll, setClaimingAll] = useState(false);
  const [emergencyTarget, setEmergencyTarget] = useState<StakingPosition | null>(null);
  const [emergencyWarningTarget, setEmergencyWarningTarget] = useState<StakingPosition | null>(null);
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [exitPreview, setExitPreview] = useState<{
    settlement: StakingExitSettlement;
    pending_request?: { id: string; status: string } | null;
  } | null>(null);
  const [exitPreviewLoading, setExitPreviewLoading] = useState(false);
  const [movingClaimable, setMovingClaimable] = useState(false);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [investModalOpen, setInvestModalOpen] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useHistoryOverlay(
    investModalOpen,
    () => {
      if (!busy) setInvestModalOpen(false);
    },
    'staking-review'
  );
  useHistoryOverlay(
    moveModalOpen,
    () => {
      if (!movingClaimable) setMoveModalOpen(false);
    },
    'staking-move'
  );

  const loadPositions = async () => {
    try {
      const posRes = await apiFetch<{
        positions: StakingPosition[];
        dailyLogs?: StakingDailyLog[];
        profitSummary?: StakingProfitSummary;
      }>('/api/staking/positions');
      setPositions(Array.isArray(posRes.positions) ? posRes.positions : []);
      setDailyLogs(Array.isArray(posRes.dailyLogs) ? posRes.dailyLogs : []);
      if (posRes.profitSummary) setProfitSummary(posRes.profitSummary);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPositions().catch(() => {});
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const penaltyPctLabel = `${Number((EXIT_PENALTY_RATE * 100).toFixed(2))}%`;
  const activePkg = PACKAGES.find((p) => p.code === selectedPkg) ?? PACKAGES[1];
  const principalNum = Math.max(0, Number(amount || 0) || 0);
  const maxStakeAmount = Math.max(0, Math.floor(Number(user.main_balance || 0) * 100) / 100);
  const monthlyPayout = calcMonthlyProfit(principalNum, activePkg.roi);
  const dailyPayout = calcDailyProfit(monthlyPayout);
  const totalYield = roundMoney(monthlyPayout * activePkg.months);
  const maturityTotal = roundMoney(principalNum + totalYield);
  const activeMaturityLabel = maturityDateLabel(activePkg.months);
  const minAmountInvalid = principalNum > 0 && principalNum < activePkg.minUsd;
  const balanceInvalid = principalNum > Number(user.main_balance || 0);
  const amountValidation = minAmountInvalid
    ? `Minimum investment for ${activePkg.label} is $${formatUsd(activePkg.minUsd)}.`
    : balanceInvalid
      ? 'Insufficient USDT wallet balance.'
      : '';
  const principalBarPct = maturityTotal > 0 ? Math.round((principalNum / maturityTotal) * 100) : 0;
  const profitBarPct = maturityTotal > 0 ? 100 - principalBarPct : 0;

  const portfolioMetrics = useMemo(() => {
    const activePositions = positions.filter((p) => p.status === 'ACTIVE');
    const activePrincipal = activePositions.reduce((sum, p) => sum + Number(p.principal_amount || 0), 0);
    const totalAccruedBalance =
      profitSummary?.totalProfitBalance ??
      Number(activePositions.reduce((sum, p) => sum + Number(p.accrued_profit || 0), 0).toFixed(2));
    const unlockedProfit =
      profitSummary?.unlockedWithdrawableProfit ??
      Number(activePositions.reduce((sum, p) => sum + Number(p.claimable_profit || 0), 0).toFixed(2));
    const lockedDailyProfit =
      profitSummary?.lockedDailyProfit ?? Number(Math.max(0, totalAccruedBalance - unlockedProfit).toFixed(2));
    const dailyRateTotal =
      profitSummary?.dailyRateTotal ??
      activePositions.reduce(
        (sum, p) => sum + Number(p.daily_profit ?? (p.principal_amount * (p.annual_roi_pct / 100)) / 360),
        0
      );
    const monthlyRateTotal =
      profitSummary?.monthlyRateTotal ??
      activePositions.reduce(
        (sum, p) => sum + Number(p.monthly_profit ?? (p.principal_amount * (p.annual_roi_pct / 100)) / 12),
        0
      );
    const nextDaysList = activePositions
      .map((p) => Number(p.days_until_next_payout || 0))
      .filter((d) => d > 0);
    const soonestUnlockDays = nextDaysList.length > 0 ? Math.min(...nextDaysList) : 0;

    return {
      activeCount: activePositions.length,
      activePrincipal: Number(activePrincipal.toFixed(2)),
      totalProfitBalance: Number((user.profit_balance ?? totalAccruedBalance).toFixed(2)),
      unlockedProfit,
      lockedDailyProfit,
      dailyRateTotal,
      monthlyRateTotal: Number(monthlyRateTotal.toFixed(2)),
      soonestUnlockDays,
    };
  }, [positions, profitSummary, user.profit_balance]);

  const activePlans = useMemo(() => positions.filter((p) => p.status === 'ACTIVE'), [positions]);

  const weightedApy = useMemo(() => {
    const principal = activePlans.reduce((sum, p) => sum + Number(p.principal_amount || 0), 0);
    if (principal <= 0) return 0;
    const weighted = activePlans.reduce(
      (sum, p) => sum + Number(p.principal_amount || 0) * Number(p.annual_roi_pct || 0),
      0
    );
    return weighted / principal;
  }, [activePlans]);

  const readyToUnlockCount = useMemo(
    () => activePlans.filter((p) => Boolean(p.can_claim) && Number(p.claimable_profit || 0) > 0).length,
    [activePlans]
  );

  const last7Days = useMemo(() => {
    const toKey = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const days: { key: string; label: string; amount: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push({
        key: toKey(d),
        label: d.toLocaleDateString('en-US', { weekday: 'short' }),
        amount: 0,
      });
    }
    const indexByKey = new Map(days.map((d, i) => [d.key, i]));
    for (const log of dailyLogs) {
      const dt = new Date(log.credited_at);
      if (Number.isNaN(dt.getTime())) continue;
      const idx = indexByKey.get(toKey(dt));
      if (idx !== undefined) days[idx].amount += Number(log.daily_amount || 0);
    }
    return days.map((d) => ({ ...d, amount: Number(d.amount.toFixed(2)) }));
  }, [dailyLogs]);

  const profit7dTotal = useMemo(
    () => Number(last7Days.reduce((sum, d) => sum + d.amount, 0).toFixed(2)),
    [last7Days]
  );

  const todayProfit = last7Days[last7Days.length - 1]?.amount ?? 0;
  const totalEarnedProfit = Number(
    profitSummary?.totalProfitCredited ??
      profitSummary?.totalProfitBalance ??
      portfolioMetrics.totalProfitBalance
  );
  const totalWithdrawnProfit = Number(profitSummary?.totalProfitWithdrawn ?? 0);
  const projectedMaturityProfit = useMemo(
    () =>
      Number(
        activePlans
          .reduce((sum, p) => {
            const monthly =
              p.monthly_profit ?? (p.principal_amount * (p.annual_roi_pct / 100)) / 12;
            return sum + monthly * p.duration_months;
          }, 0)
          .toFixed(2)
      ),
    [activePlans]
  );

  const handleMobileRefresh = async () => {
    setLoading(true);
    try {
      await Promise.all([loadPositions(), onRefresh()]);
    } finally {
      setLoading(false);
    }
  };

  const filteredPositions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return positions.filter((p) => {
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && p.status === 'ACTIVE') ||
        (statusFilter === 'COMPLETED' && (p.status === 'COMPLETED' || p.status === 'MATURED')) ||
        (statusFilter === 'EMERGENCY_WITHDRAWN' &&
          [
            'EMERGENCY_WITHDRAWN',
            'EXIT_SETTLED',
            'EXIT_REQUESTED',
            'EXIT_APPROVED',
            'EXIT_REJECTED',
            'EXIT_NOT_ELIGIBLE',
          ].includes(p.status));
      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.package_code.toLowerCase().includes(q) ||
        `${p.duration_months} months`.includes(q) ||
        `${p.duration_months}m`.includes(q)
      );
    });
  }, [positions, statusFilter, searchQuery]);

  const openInvestModal = () => {
    if (!Number.isFinite(principalNum) || principalNum < activePkg.minUsd) {
      setNotice({
        type: 'err',
        text: `Minimum investment for ${activePkg.label} is $${formatUsd(activePkg.minUsd)}.`,
      });
      return;
    }
    if (principalNum > Number(user.main_balance || 0)) {
      setNotice({ type: 'err', text: 'Insufficient USDT wallet balance.' });
      return;
    }
    setInvestModalOpen(true);
  };

  const handleSubscribe = async () => {
    if (busy) return;
    if (principalNum < activePkg.minUsd) {
      setNotice({
        type: 'err',
        text: `Minimum investment for ${activePkg.label} is $${formatUsd(activePkg.minUsd)}.`,
      });
      setInvestModalOpen(false);
      return;
    }
    setNotice(null);
    setBusy(true);
    try {
      await apiFetch('/api/staking/subscribe', {
        method: 'POST',
        body: JSON.stringify({ package_code: selectedPkg, amount: principalNum }),
      });
      setInvestModalOpen(false);
      setNotice({
        type: 'ok',
        text: `Started ${activePkg.label} with $${formatUsd(principalNum)} USDT. Daily profits accrue to Profit Balance every 24h and unlock monthly.`,
      });
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Fixed Plan subscription failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleClaimMonthlyProfit = async (pos: StakingPosition) => {
    setNotice(null);
    setClaimingId(pos.id);
    try {
      const res = await apiFetch<{
        creditedAmount: number;
        principalReturned: number;
        totalCredited: number;
        monthsClaimed: number;
        destination: 'MAIN' | 'CLAIMABLE';
      }>(`/api/staking/positions/${pos.id}/claim-profit`, {
        method: 'POST',
        body: JSON.stringify({ destination: profitDestination }),
      });
      const destLabel = res.destination === 'MAIN' ? 'Main Balance' : 'Claimable Wallet';
      setNotice({
        type: 'ok',
        text:
          res.principalReturned > 0
            ? `Vault matured! Withdrew +$${formatUsd(res.creditedAmount)} final profit and $${formatUsd(res.principalReturned)} principal to your ${destLabel}.`
            : `Withdrew +$${formatUsd(res.creditedAmount)} (${res.monthsClaimed} month${res.monthsClaimed > 1 ? 's' : ''} unlocked profit) from ${pos.package_code} vault to your ${destLabel}.`,
      });
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Unable to withdraw monthly profit.' });
    } finally {
      setClaimingId(null);
    }
  };

  const handleClaimAllUnlocked = async () => {
    setNotice(null);
    setClaimingAll(true);
    try {
      const res = await apiFetch<{
        vaultsProcessed: number;
        creditedAmount: number;
        principalReturned: number;
        totalCredited: number;
        destination: 'MAIN' | 'CLAIMABLE';
      }>('/api/staking/claim-unlocked', {
        method: 'POST',
        body: JSON.stringify({ destination: profitDestination }),
      });
      const destLabel = res.destination === 'MAIN' ? 'Main Balance' : 'Claimable Wallet';
      setNotice({
        type: 'ok',
        text: `Withdrew +$${formatUsd(res.totalCredited)} unlocked profit across ${res.vaultsProcessed} vault(s) to ${destLabel}.`,
      });
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'No unlocked monthly profit available yet.' });
    } finally {
      setClaimingAll(false);
    }
  };

  // Emergency Exit first shows a warning, then loads the real exit preview/settlement.
  const openEmergencyExit = (pos: StakingPosition) => {
    setEmergencyWarningTarget(pos);
  };

  const openEmergencyExitConfirmed = async (pos: StakingPosition) => {
    setEmergencyTarget(pos);
    setExitPreview(null);
    setExitPreviewLoading(true);
    try {
      const res = await apiFetch<{
        settlement: StakingExitSettlement;
        pending_request?: { id: string; status: string } | null;
      }>(`/api/staking/positions/${pos.id}/exit-preview`);
      setExitPreview({ settlement: res.settlement, pending_request: res.pending_request });
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Unable to load the Early Exit preview.' });
    } finally {
      setExitPreviewLoading(false);
    }
  };

  const handleConfirmEmergencyPayout = async () => {
    if (!emergencyTarget) return;
    setNotice(null);
    setEmergencyBusy(true);
    try {
      const res = await apiFetch<{
        outcome: 'PENDING_APPROVAL' | 'ZERO_REFUND_SETTLED' | 'BLOCKED';
        requestId: string;
        message: string;
        settlement: StakingExitSettlement;
      }>(`/api/staking/positions/${emergencyTarget.id}/exit-request`, {
        method: 'POST',
      });
      setNotice({
        type: 'ok',
        text:
          res.outcome === 'ZERO_REFUND_SETTLED'
            ? 'Zero-refund settlement recorded. No payment was processed and no further action is required.'
            : res.message ||
              'Early Exit request submitted. Your refund will be processed after admin approval.',
      });
      setEmergencyTarget(null);
      setExitPreview(null);
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      const settlement = (err as any)?.payload?.settlement as StakingExitSettlement | undefined;
      if (settlement) setExitPreview({ settlement });
      setNotice({ type: 'err', text: err.message || 'Unable to submit the Early Exit request.' });
      await Promise.all([loadPositions(), onRefresh()]);
    } finally {
      setEmergencyBusy(false);
    }
  };

  const handleMoveClaimableToMain = async (): Promise<boolean> => {
    setNotice(null);
    setMovingClaimable(true);
    try {
      const res = await apiFetch<{ claimedAmount: number }>('/api/wallet/claim', { method: 'POST' });
      setNotice({
        type: 'ok',
        text: `Moved $${formatUsd(res.claimedAmount)} USDT to your wallet.`,
      });
      await onRefresh();
      return true;
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Unable to move claimable funds.' });
      return false;
    } finally {
      setMovingClaimable(false);
    }
  };

  const openMoveModal = () => {
    if (Number(user.claimable_balance || 0) <= 0) {
      setNotice({ type: 'err', text: 'No claimable profit available to move.' });
      return;
    }
    setMoveModalOpen(true);
  };

  const modalSettlement: StakingExitSettlement =
    exitPreview?.settlement ??
    ({
      principal: Number(emergencyTarget?.principal_amount || 0),
      penaltyRate: EXIT_PENALTY_RATE,
      penaltyAmount: Number((Number(emergencyTarget?.principal_amount || 0) * EXIT_PENALTY_RATE).toFixed(2)),
      balanceAfterPenalty: Number(
        (Number(emergencyTarget?.principal_amount || 0) * (1 - EXIT_PENALTY_RATE)).toFixed(2)
      ),
      totalProfitWithdrawn: Number(emergencyTarget?.total_profit_withdrawn || 0),
      finalRefund: Number(
        (
          Number(emergencyTarget?.principal_amount || 0) * (1 - EXIT_PENALTY_RATE) -
          Number(emergencyTarget?.total_profit_withdrawn || 0)
        ).toFixed(2)
      ),
      lockInMonths: Number(emergencyTarget?.min_lockin_months || 0),
      lockInComplete: Boolean(emergencyTarget?.lockin_complete),
      lockInEndsAt: emergencyTarget?.lockin_end_at || null,
      eligibility:
        emergencyTarget?.exit_eligibility ??
        (!emergencyTarget?.lockin_complete ? 'LOCKIN_BLOCKED' : 'ELIGIBLE'),
      message: emergencyTarget?.exit_message || '',
    } as StakingExitSettlement);
  const modalExitEligible = modalSettlement.eligibility === 'ELIGIBLE';
  const modalExitZero = modalSettlement.eligibility === 'ZERO';
  const modalExitBlocked = !modalExitEligible && !modalExitZero;
  const modalLockInEndLabel = modalSettlement.lockInEndsAt
    ? new Date(modalSettlement.lockInEndsAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '—';

  const renderPositionProfit = (pos: StakingPosition) => {
    const isActive = pos.status === 'ACTIVE';
    const claimableProfit = Number(pos.claimable_profit || 0);
    const accruedProfit = Number(pos.accrued_profit || 0);
    const lockedDaily = Number(pos.locked_daily_profit ?? accruedProfit);
    const canClaim = Boolean(pos.can_claim && claimableProfit > 0);
    if (!isActive) return <span className="text-[#D3C5AC]">$0.00</span>;
    if (canClaim) {
      return (
        <div>
          <div className="font-bold text-[#3FE397]">+${formatUsd(claimableProfit)}</div>
          <div className="text-[10px] text-[#D3C5AC]">
            Unlocked
            {lockedDaily > 0 ? ` · +$${formatUsd(lockedDaily)} locked` : ''}
          </div>
        </div>
      );
    }
    return (
      <div>
        <div className="font-bold text-[#F0B90B]">+${formatUsd(accruedProfit)}</div>
        <div className="text-[10px] text-[#D3C5AC]">Locked until Day 30</div>
      </div>
    );
  };

  const renderPositionCycle = (pos: StakingPosition) => {
    const monthsPaid =
      pos.months_paid ?? Math.min(pos.duration_months, (pos.quarters_paid || 0) * 3);
    const cycleDay = pos.cycle_day ?? 0;
    const cyclePct = Math.min(100, Math.round((cycleDay / 30) * 100));
    const claimableProfit = Number(pos.claimable_profit || 0);
    const canClaim = Boolean(pos.can_claim && claimableProfit > 0);
    const daysLeft = pos.days_until_next_payout ?? 0;
    const isMatured = pos.status === 'COMPLETED' || pos.status === 'MATURED';
    const isEmergency = pos.status === 'EMERGENCY_WITHDRAWN' || pos.status === 'EXIT_SETTLED';
    const isExitPending = pos.status === 'EXIT_REQUESTED' || pos.status === 'EXIT_APPROVED';
    const isExitDeclined = pos.status === 'EXIT_REJECTED' || pos.status === 'EXIT_NOT_ELIGIBLE';

    if (isMatured) {
      return (
        <div className="inline-flex items-center gap-1 font-semibold text-[#3FE397]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>
            Matured ({monthsPaid}/{pos.duration_months} mo)
          </span>
        </div>
      );
    }
    if (isEmergency) {
      return (
        <div className="font-medium text-[#FF4D4D]">
          Exited early ({monthsPaid}/{pos.duration_months} mo)
        </div>
      );
    }
    if (isExitPending) {
      return (
        <div className="font-medium text-[#F0B90B]">
          Exit requested ({monthsPaid}/{pos.duration_months} mo)
        </div>
      );
    }
    if (isExitDeclined) {
      return (
        <div className="font-medium text-[#D3C5AC]">
          Exit declined ({monthsPaid}/{pos.duration_months} mo)
        </div>
      );
    }
    return (
      <>
        <div className="mb-1 flex justify-between gap-2 text-[10px] text-[#E2E2EA]/80">
          <span>Cycle: Day {cycleDay}/30</span>
          <span className="text-[#D3C5AC]">
            {monthsPaid}/{pos.duration_months} mo
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]">
          <div
            className={`${GOLD_BTN} h-full rounded-full`}
            style={{ width: `${Math.max(4, cyclePct)}%` }}
          />
        </div>
        <div className="mt-1 text-[10px] text-[#D3C5AC]">
          {canClaim
            ? `Unlocked (${pos.claimable_months} mo ready)`
            : daysLeft > 0
              ? `Unlocks in ${daysLeft}d`
              : 'Unlocks every 30 days'}
        </div>
      </>
    );
  };

  const renderPositionStatusBadge = (pos: StakingPosition) => {
    const base = 'inline-flex shrink-0 items-center justify-center rounded-full px-2.5 py-1 text-[10px] font-bold';
    if (pos.status === 'ACTIVE') {
      return <span className={`${base} border border-[#3FE397]/25 bg-[#3FE397]/10 text-[#3FE397]`}>Active</span>;
    }
    if (pos.status === 'COMPLETED' || pos.status === 'MATURED') {
      return <span className={`${base} bg-[#3FE397]/10 text-[#3FE397]`}>Matured</span>;
    }
    if (pos.status === 'EMERGENCY_WITHDRAWN' || pos.status === 'EXIT_SETTLED') {
      return <span className={`${base} bg-[#FF4D4D]/10 text-[#FF4D4D]`}>Exited</span>;
    }
    if (pos.status === 'EXIT_REQUESTED' || pos.status === 'EXIT_APPROVED') {
      return <span className={`${base} bg-[#F0B90B]/10 text-[#F0B90B]`}>Exit Pending</span>;
    }
    return <span className={`${base} bg-[#171717] text-[#D3C5AC]`}>{pos.status.replace(/_/g, ' ')}</span>;
  };

  const renderPositionActions = (pos: StakingPosition, stacked = false) => {
    const isActive = pos.status === 'ACTIVE';
    const isMatured = pos.status === 'COMPLETED' || pos.status === 'MATURED';
    const isEmergency = pos.status === 'EMERGENCY_WITHDRAWN' || pos.status === 'EXIT_SETTLED';
    const isExitPending = pos.status === 'EXIT_REQUESTED' || pos.status === 'EXIT_APPROVED';
    const claimableProfit = Number(pos.claimable_profit || 0);
    const canClaim = Boolean(pos.can_claim && claimableProfit > 0);
    const daysLeft = pos.days_until_next_payout ?? 0;
    const monthlyUnit =
      pos.monthly_profit ??
      Number(((pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2));
    const wrap = stacked
      ? 'flex flex-wrap items-center gap-2'
      : 'inline-flex items-center justify-end gap-2';
    const pill = stacked
      ? 'inline-flex w-full items-center justify-center rounded-full px-2.5 py-1.5 text-[10px] font-bold'
      : 'inline-flex items-center justify-center rounded-full px-2.5 py-1 text-[10px] font-bold';
    const btnExtra = stacked ? 'flex-1 min-w-[96px] text-center' : '';

    if (isActive) {
      return (
        <div className={wrap}>
          {canClaim ? (
            <button
              type="button"
              disabled={claimingId === pos.id}
              onClick={() => handleClaimMonthlyProfit(pos)}
              className={`${btnExtra} whitespace-nowrap rounded-lg border border-[#3FE397]/40 bg-[#3FE397]/20 px-2.5 py-1.5 text-[10px] font-bold text-[#3FE397] transition hover:bg-[#3FE397]/30 disabled:opacity-50`}
            >
              {claimingId === pos.id
                ? 'Withdrawing...'
                : `Withdraw +$${formatUsd(claimableProfit || monthlyUnit)}`}
            </button>
          ) : (
            <span
              className={`${btnExtra} whitespace-nowrap rounded-lg border border-[#262626] bg-[#171717] px-2.5 py-1.5 text-[10px] font-semibold text-[#D3C5AC]`}
            >
              Locked ({daysLeft > 0 ? `${daysLeft}d` : '30d'})
            </span>
          )}
          <button
            type="button"
            onClick={() => openEmergencyExit(pos)}
            className={`${btnExtra} whitespace-nowrap rounded-lg border border-[#FF4D4D]/40 bg-[#FF4D4D]/15 px-2.5 py-1.5 text-[10px] font-bold text-[#FF4D4D] transition hover:bg-[#FF4D4D]/25`}
          >
            Emergency Payout
          </button>
        </div>
      );
    }
    if (isMatured) {
      return (
        <div className={wrap}>
          {claimableProfit > 0 ? (
            <button
              type="button"
              disabled={claimingAll}
              onClick={handleClaimAllUnlocked}
              className={`${btnExtra} ${GOLD_BTN} whitespace-nowrap rounded-lg px-3 py-1.5 text-[10px] font-extrabold text-[#000000] transition hover:brightness-110 disabled:opacity-50`}
            >
              {claimingAll ? 'Withdrawing...' : 'Unlock & Withdraw'}
            </button>
          ) : (
            <span className={`${pill} bg-[#3FE397]/10 text-[#3FE397]`}>Withdrawn</span>
          )}
        </div>
      );
    }
    if (isEmergency) {
      return (
        <div className={wrap}>
          <span className={`${pill} bg-[#FF4D4D]/10 text-[#FF4D4D]`}>Exited ({penaltyPctLabel} Fee)</span>
        </div>
      );
    }
    if (isExitPending) {
      return (
        <div className={wrap}>
          <span className={`${pill} bg-[#F0B90B]/10 text-[#F0B90B]`}>Exit Pending</span>
        </div>
      );
    }
    return (
      <div className={wrap}>
        <span className={`${pill} bg-[#171717] text-[#D3C5AC]`}>{pos.status.replace(/_/g, ' ')}</span>
      </div>
    );
  };

  const renderProfitChart = (barAreaClass = 'h-24') => {
    const maxAmount = Math.max(1, ...last7Days.map((d) => d.amount));
    return (
      <div className={`flex items-end gap-2 ${barAreaClass}`}>
        {last7Days.map((d) => {
          const heightPct = Math.max(6, Math.round((d.amount / maxAmount) * 100));
          return (
            <div key={d.key} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1.5">
              <div className="flex w-full flex-1 items-end">
                <div
                  className={`w-full rounded-t transition-all duration-500 ${
                    d.amount > 0 ? 'bg-[#F0B90B]' : 'bg-[#262626]'
                  }`}
                  style={{ height: `${heightPct}%` }}
                  title={`${d.label}: $${formatUsd(d.amount)}`}
                />
              </div>
              <span className="text-[8px] font-medium text-[#9B8F79]">{d.label}</span>
            </div>
          );
        })}
      </div>
    );
  };


  const positionMaturityLabel = (pos: StakingPosition): string => {
    if (pos.status === 'COMPLETED' || pos.status === 'MATURED') return 'Matured';
    if (pos.status === 'EMERGENCY_WITHDRAWN' || pos.status === 'EXIT_SETTLED') return 'Exited early';
    if (pos.status === 'EXIT_REQUESTED' || pos.status === 'EXIT_APPROVED') return 'Exit pending';
    if (pos.status === 'EXIT_REJECTED' || pos.status === 'EXIT_NOT_ELIGIBLE') return 'Exit declined';
    const days = Number(pos.days_until_next_payout || 0);
    if (days > 0) return `${days} Days Left`;
    if (pos.maturity_date) {
      const dt = new Date(pos.maturity_date);
      if (!Number.isNaN(dt.getTime())) {
        return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      }
    }
    return '—';
  };

  const handleSelectPlan = (code: PlanCode) => {
    setSelectedPkg(code);
    document.getElementById('yield-calculator')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    window.setTimeout(() => document.getElementById('yield-amount')?.focus(), 350);
  };

  return (
    <div className="min-h-dvh bg-obsidian text-slate-50 antialiased">
{/* ================= MOBILE FIXED PLAN DESIGN ================= */}
        <div className="mx-auto w-full max-w-[540px] space-y-4 pb-2 lg:hidden">
          <header className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-[0_0_18px_rgba(240,185,11,0.3)] ${GOLD_BTN}`}
              >
                <svg
                  className="h-4 w-4 text-[#000000]"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path
                    d="M2 18L4.5 7L9.5 12L12 4L14.5 12L19.5 7L22 18H2Z"
                    fill="currentColor"
                    fillOpacity="0.18"
                  />
                  <path d="M2 18L4.5 7L9.5 12L12 4L14.5 12L19.5 7L22 18H2Z" />
                </svg>
              </div>
              <div className="min-w-0">
                <div className="whitespace-nowrap font-display text-[15px] font-extrabold leading-none tracking-wide text-[#E2E2EA]">
                  NEPEFY <span className="text-[#F0B90B]">FIXED PLAN</span>
                </div>
                <div className="mt-1 text-[10px] leading-none text-[#9B8F79]">
                  Fixed Income Vaults
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F0B90B]/25 bg-[#F0B90B]/10 px-2.5 py-1.5 text-[10px] font-bold leading-none text-[#F0B90B]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#F0B90B]" />
                USD
              </span>
              <button
                type="button"
                onClick={handleMobileRefresh}
                aria-label="Refresh Fixed Plan"
                className="-my-1.5 flex h-11 w-11 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#D3C5AC] transition active:scale-95"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </header>

          {/* Section tabs */}
          <div
            role="tablist"
            aria-label="Investment plan sections"
            className="grid grid-cols-4 gap-1 rounded-full border border-[#262626] bg-[#0a0a0a] p-1"
          >
            {(
              [
                { key: 'overview', label: 'Overview' },
                { key: 'open', label: 'Open Plan' },
                { key: 'active', label: 'Active Plan' },
                { key: 'profit', label: 'Daily Profit' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={mobileTab === t.key}
                onClick={() => setMobileTab(t.key)}
                className={`inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full px-1 py-2 text-[10px] font-bold transition min-[360px]:text-[11px] ${
                  mobileTab === t.key
                    ? `${GOLD_BTN} text-[#000000] shadow-[0_0_16px_rgba(240,185,11,0.2)]`
                    : 'text-[#D3C5AC] hover:text-[#E2E2EA]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {mobileTab === 'overview' && (
            <>
              <section className={`${GV_CARD} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-[15px] font-bold text-[#E2E2EA]">
                    Investment Summary
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[9px] font-semibold text-[#3FE397]">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#3FE397]" />
                    Live Sync
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-2 gap-2.5 text-[11px]">
                  <div className="min-w-0 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[9.5px] text-[#9B8F79]">Total Investment</div>
                    <div className="mt-1 truncate font-display text-base font-bold text-[#E2E2EA]">
                      ${formatUsd(portfolioMetrics.activePrincipal)}
                    </div>
                  </div>
                  <div className="min-w-0 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[9.5px] text-[#9B8F79]">Total Earned Profit</div>
                    <div className="mt-1 truncate font-display text-base font-bold text-[#3FE397]">
                      +${formatUsd(totalEarnedProfit)}
                    </div>
                  </div>
                  <div className="min-w-0 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[9.5px] text-[#9B8F79]">Today&apos;s Profit</div>
                    <div className="mt-1 truncate font-display text-base font-bold text-[#3FE397]">
                      +${formatDailyRate(todayProfit)}
                    </div>
                  </div>
                  <div className="min-w-0 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3">
                    <div className="text-[9.5px] text-[#9B8F79]">Total Withdrawn</div>
                    <div className="mt-1 truncate font-display text-base font-bold text-[#E2E2EA]">
                      ${formatUsd(totalWithdrawnProfit)}
                    </div>
                  </div>
                </div>
              </section>

              <section className={`${GV_CARD} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-[15px] font-bold text-[#E2E2EA]">
                    Profit &amp; Earnings
                  </h3>
                  <span className="text-[10px] font-bold text-[#3FE397]">
                    +${formatUsd(profit7dTotal)}
                  </span>
                </div>
                <div className="mt-0.5 text-[9.5px] text-[#9B8F79]">
                  7-Day Yield Performance
                </div>
                <div className="mt-3">{renderProfitChart('h-24')}</div>

                <div className="mt-3.5 grid grid-cols-2 gap-x-3 gap-y-3 border-t border-[#262626] pt-3 text-[11px]">
                  <div>
                    <div className="text-[9.5px] text-[#9B8F79]">Daily Profit</div>
                    <div className="mt-0.5 font-bold text-[#3FE397]">
                      +${formatDailyRate(portfolioMetrics.dailyRateTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-[#9B8F79]">Monthly Profit</div>
                    <div className="mt-0.5 font-bold text-[#3FE397]">
                      +${formatUsd(portfolioMetrics.monthlyRateTotal)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-[#9B8F79]">Total Profit</div>
                    <div className="mt-0.5 font-bold text-[#E2E2EA]">
                      ${formatUsd(portfolioMetrics.totalProfitBalance)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9.5px] text-[#9B8F79]">Maturity Profit</div>
                    <div className="mt-0.5 font-bold text-[#F0B90B]">
                      ${formatUsd(projectedMaturityProfit)}
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {mobileTab === 'open' && (
            <>
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4">
                <div className="min-w-0">
                  <div className="text-[10px] text-[#9B8F79]">Available Wallet Balance</div>
                  <div className="mt-0.5 truncate font-display text-2xl font-extrabold tracking-tight text-[#E2E2EA]">
                    ${formatUsd(Number(user.main_balance || 0))}{' '}
                    <span className="text-[10px] font-semibold text-[#9B8F79]">USDT</span>
                  </div>
                </div>
                <Wallet className="h-5 w-5 shrink-0 text-[#F0B90B]" />
              </div>

              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#F0B90B]">
                    Choose Investment Plan
                  </span>
                  <span className="text-[9.5px] text-[#9B8F79]">Fixed APR</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {PACKAGES.map((pkg) => {
                    const isSel = pkg.code === selectedPkg;
                    const badge =
                      pkg.code === '6M'
                        ? 'Starter'
                        : pkg.code === '12M'
                          ? 'Popular'
                          : pkg.code === '24M'
                            ? 'Growth'
                            : 'Max Yield';
                    return (
                      <button
                        key={pkg.code}
                        type="button"
                        aria-pressed={isSel}
                        onClick={() => setSelectedPkg(pkg.code)}
                        className={`rounded-xl border p-3 text-left transition-colors duration-200 ${
                          isSel
                            ? 'border-[#F0B90B] bg-[#F0B90B]/[0.08]'
                            : 'border-[#262626] bg-[#0d0d0d] active:border-[#F0B90B]/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`whitespace-nowrap text-[9.5px] font-extrabold uppercase tracking-wide ${
                              isSel ? 'text-[#F0B90B]' : 'text-[#D3C5AC]'
                            }`}
                          >
                            {isSel ? '✓ ' : ''}{pkg.months} Months
                          </span>
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[7.5px] font-extrabold leading-none ${
                              isSel
                                ? 'bg-[#F0B90B] text-[#000000]'
                                : 'bg-[#171717] text-[#9B8F79]'
                            }`}
                          >
                            {badge}
                          </span>
                        </div>
                        <div className="mt-2.5 flex items-baseline gap-1">
                          <span className="font-display text-[26px] font-extrabold leading-none text-[#E2E2EA]">
                            {pkg.roi}%
                          </span>
                          <span className="text-[10px] font-bold text-[#F0B90B]">APR</span>
                        </div>
                        <div className="mt-2 text-[10px] text-[#9B8F79]">Min: ${pkg.minUsd}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className={`${GV_CARD} space-y-3.5 p-4`}>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-[15px] font-bold text-[#E2E2EA]">
                      Enter Amount
                    </h2>
                    <span className="shrink-0 text-[10px] text-[#9B8F79]">
                      Min: ${activePkg.minUsd}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-[#9B8F79]">
                    {activePkg.months} Months • {activePkg.roi}% APR • Min: ${activePkg.minUsd}
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    openInvestModal();
                  }}
                  className="space-y-3"
                >
                  <div>
                    <div className="flex items-center rounded-xl border border-[#262626] bg-[#0a0a0a] px-3.5 py-3 transition focus-within:border-[#F0B90B]">
                      <span className="mr-1.5 font-display text-lg font-extrabold text-[#F0B90B]">
                        $
                      </span>
                      <input
                        id="stake-amount-mobile"
                        aria-label="Investment Amount (USDT)"
                        type="number"
                        min={0}
                        step="any"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full min-w-0 bg-transparent font-display text-lg font-extrabold text-[#E2E2EA] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        onClick={() => setAmount(String(maxStakeAmount))}
                        className="ml-2 shrink-0 rounded-md border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-2 py-1 text-[9px] font-extrabold text-[#F0B90B] transition hover:bg-[#F0B90B] hover:text-[#000000]"
                      >
                        MAX
                      </button>
                    </div>
                    {amountValidation && (
                      <p className="mt-1.5 text-[10px] font-medium text-[#FF4D4D]">
                        {amountValidation}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { value: 100, label: '$100' },
                      { value: 500, label: '$500' },
                      { value: 1000, label: '$1,000' },
                      { value: 5000, label: '$5,000' },
                    ].map((preset) => {
                      const isSel = Number(amount) === preset.value;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => setAmount(String(preset.value))}
                          className={`rounded-lg border py-2 text-[10.5px] transition ${
                            isSel
                              ? 'border-[#F0B90B] bg-[#F0B90B] font-bold text-[#000000]'
                              : 'border-[#262626] bg-[#0a0a0a] font-semibold text-[#D3C5AC] hover:border-[#F0B90B]/40'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2 text-[10px]">
                      <span className="font-bold uppercase tracking-wide text-[#F0B90B]">
                        Return Summary
                      </span>
                      <span className="text-[#9B8F79]">
                        {activePkg.months}M • {activePkg.roi}% APR
                      </span>
                    </div>
                    <div className="space-y-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Daily Profit</span>
                        <span className="font-bold text-[#3FE397]">
                          +${formatUsd(dailyPayout)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Monthly Profit</span>
                        <span className="font-bold text-[#3FE397]">
                          +${formatUsd(monthlyPayout)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[#262626] pt-2">
                        <span className="font-semibold text-[#E2E2EA]">Total Maturity Payout</span>
                        <span className="font-display text-sm font-extrabold text-[#F0B90B]">
                          ${formatUsd(maturityTotal)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className={`${GOLD_BTN} flex h-12 w-full items-center justify-center rounded-xl px-3 font-display text-sm font-extrabold text-[#000000] shadow-[0_8px_24px_rgba(240,185,11,0.28)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60`}
                  >
                    {busy ? <LoadingBars /> : 'Open Plan Now'}
                  </button>
                  <p className="text-center text-[9.5px] leading-relaxed text-[#9B8F79]">
                    Profit unlocks every 30 days • Principal locked until maturity •{' '}
                    {penaltyPctLabel} early exit fee
                  </p>
                </form>
              </section>
            </>
          )}

          {mobileTab === 'active' && (
            <>
              <div className={`${GV_CARD} p-4`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] text-[#9B8F79]">Total Active Investment</div>
                    <div className="mt-0.5 truncate font-display text-2xl font-extrabold tracking-tight text-[#E2E2EA]">
                      ${formatUsd(portfolioMetrics.activePrincipal)}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-2.5 py-1 text-[9px] font-extrabold leading-none text-[#F0B90B]">
                    +{activePlans.length} Active
                  </span>
                </div>
                <div className="mt-2 text-[10px] text-[#9B8F79]">
                  Daily accrual{' '}
                  <span className="font-bold text-[#3FE397]">
                    +${formatDailyRate(portfolioMetrics.dailyRateTotal)}
                  </span>{' '}
                  • Monthly{' '}
                  <span className="font-bold text-[#E2E2EA]">
                    ${formatUsd(portfolioMetrics.monthlyRateTotal)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['ACTIVE', 'Active Plans'],
                    ['COMPLETED', 'Maturity'],
                    ['EMERGENCY_WITHDRAWN', 'History'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`inline-flex min-h-[44px] items-center justify-center rounded-lg px-2 py-2 text-center text-[10.5px] transition ${
                      statusFilter === key
                        ? 'bg-[#F0B90B] font-bold text-[#000000]'
                        : 'border border-[#262626] bg-[#171717] font-semibold text-[#D3C5AC] hover:text-[#E2E2EA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="space-y-3">
                  {Array.from({ length: 2 }).map((_, idx) => (
                    <div key={idx} className={`${GV_CARD_INNER} h-44 animate-pulse p-4`} />
                  ))}
                </div>
              ) : filteredPositions.length === 0 ? (
                <div className={`${GV_CARD} p-6 text-center text-[11px] text-[#D3C5AC]`}>
                  {positions.length === 0
                    ? 'No investment plans yet. Start a plan from Open Plan.'
                    : 'No plans found under this filter.'}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredPositions.map((pos) => {
                    const monthsPaid =
                      pos.months_paid ??
                      Math.min(pos.duration_months, (pos.quarters_paid || 0) * 3);
                    const pct =
                      pos.duration_months > 0
                        ? Math.min(100, Math.round((Number(monthsPaid) / pos.duration_months) * 100))
                        : 0;
                    const monthlyUnit =
                      pos.monthly_profit ??
                      Number(((pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2));
                    const dailyUnit =
                      pos.daily_profit ??
                      (pos.principal_amount * (pos.annual_roi_pct / 100)) / 360;
                    const maturityLabel = pos.maturity_date
                      ? new Date(pos.maturity_date).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : maturityDateLabel(pos.duration_months);

                    return (
                      <article key={pos.id} className={`${GV_CARD} p-4`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="font-display text-sm font-bold text-[#E2E2EA]">
                              {pos.duration_months}-Month Growth Vault
                            </h3>
                            <p className="mt-0.5 truncate text-[10px] text-[#9B8F79]">
                              {pos.package_code} • {pos.id}
                            </p>
                          </div>
                          {renderPositionStatusBadge(pos)}
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 text-[11px]">
                          <div className="min-w-0">
                            <div className="text-[9.5px] text-[#9B8F79]">Invested</div>
                            <div className="mt-0.5 truncate font-display font-bold text-[#E2E2EA]">
                              ${formatUsd(pos.principal_amount)}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[9.5px] text-[#9B8F79]">Profit Earned</div>
                            <div className="mt-0.5 truncate font-display font-bold text-[#3FE397]">
                              +${formatUsd(pos.total_profit_paid)}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[9.5px] text-[#9B8F79]">Daily Profit</div>
                            <div className="mt-0.5 truncate font-bold text-[#3FE397]">
                              +${formatDailyRate(dailyUnit)}
                            </div>
                          </div>
                          <div className="min-w-0">
                            <div className="text-[9.5px] text-[#9B8F79]">Maturity</div>
                            <div className="mt-0.5 truncate font-semibold text-[#E2E2EA]">
                              {maturityLabel}
                            </div>
                          </div>
                        </div>

                        <div className="mt-3">
                          <div className="mb-1 flex justify-between text-[10px] text-[#D3C5AC]">
                            <span>Progress: {pct}%</span>
                            <span>
                              {monthsPaid} / {pos.duration_months} Months
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#262626]">
                            <div
                              className={`${GOLD_BTN} h-full rounded-full transition-all`}
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          </div>
                          <div className="mt-1.5 text-[9.5px] text-[#9B8F79]">
                            Monthly unit +${formatUsd(monthlyUnit)} • Next payout{' '}
                            {pos.days_until_next_payout
                              ? `${pos.days_until_next_payout}d`
                              : pos.can_claim
                                ? 'ready'
                                : '30d cycle'}
                          </div>
                        </div>

                        <div className="mt-3">{renderPositionActions(pos, true)}</div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {mobileTab === 'profit' && (
            <>
              <section className={`${GV_CARD} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-[15px] font-bold text-[#E2E2EA]">
                      Investment Plan
                    </h2>
                    <p className="text-[10px] text-[#9B8F79]">
                      {activePlans.length} Active Plan{activePlans.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleMobileRefresh}
                    className="rounded-full border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-2.5 py-1 text-[9.5px] font-bold text-[#F0B90B]"
                  >
                    Sync
                  </button>
                </div>

                <div className="mt-3 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-[#9B8F79]">Today&apos;s Profit</span>
                    <span className="rounded-full border border-[#3FE397]/25 bg-[#3FE397]/10 px-2 py-0.5 text-[8.5px] font-bold text-[#3FE397]">
                      + Auto-Credited
                    </span>
                  </div>
                  <div className="mt-1.5 font-display text-[30px] font-extrabold leading-none text-[#3FE397]">
                    +${formatDailyRate(todayProfit)}
                  </div>
                  <div className="mt-1 text-[10px] text-[#9B8F79]">
                    Daily accrual rate{' '}
                    <span className="font-semibold text-[#3FE397]">
                      +${formatDailyRate(portfolioMetrics.dailyRateTotal)}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-[10px]">
                    <div>
                      <div className="text-[#9B8F79]">30d Profit</div>
                      <div className="mt-0.5 font-bold text-[#E2E2EA]">
                        +${formatUsd(portfolioMetrics.monthlyRateTotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#9B8F79]">Withdrawable</div>
                      <div className="mt-0.5 font-bold text-[#F0B90B]">
                        +${formatUsd(portfolioMetrics.unlockedProfit)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#9B8F79]">Next Credit</div>
                      <div className="mt-0.5 font-bold text-[#E2E2EA]">
                        {portfolioMetrics.soonestUnlockDays > 0
                          ? `${portfolioMetrics.soonestUnlockDays}d`
                          : 'Ready'}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={openMoveModal}
                    disabled={portfolioMetrics.unlockedProfit <= 0}
                    className={`${GOLD_BTN} mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg py-2.5 text-[12px] font-extrabold text-[#000000] transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45`}
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Withdraw Profit
                  </button>
                </div>
              </section>

              <section className={`${GV_CARD} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-[15px] font-bold text-[#E2E2EA]">
                    7-Day Profit Trend
                  </h3>
                  <span className="text-[9.5px] text-[#9B8F79]">Last 7 days</span>
                </div>
                <div className="mt-3">{renderProfitChart('h-28')}</div>
              </section>

              <section className={`${GV_CARD} p-4`}>
                <h3 className="font-display text-[15px] font-bold text-[#E2E2EA]">
                  Plan-wise Daily Breakdown
                </h3>
                {activePlans.length === 0 ? (
                  <p className="mt-2 text-[11px] text-[#9B8F79]">
                    No active plans. Open a plan to start earning daily profit.
                  </p>
                ) : (
                  <div className="mt-2.5 divide-y divide-[#262626]">
                    {activePlans.map((p) => {
                      const daily =
                        p.daily_profit ?? (p.principal_amount * (p.annual_roi_pct / 100)) / 360;
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 py-2.5 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[#E2E2EA]">
                              {p.duration_months} Months Plan
                            </div>
                            <div className="text-[9.5px] text-[#9B8F79]">
                              ${formatUsd(p.principal_amount)} invested • {p.annual_roi_pct}% APR
                            </div>
                          </div>
                          <span className="shrink-0 font-bold text-[#3FE397]">
                            +${formatDailyRate(daily)} / day
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={`${GV_CARD} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-[15px] font-bold text-[#E2E2EA]">
                    Recent Daily Profits
                  </h3>
                  <span className="text-[9.5px] text-[#9B8F79]">Auto-added daily</span>
                </div>
                {dailyLogs.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-[#D3C5AC]">
                    No daily profit payouts yet. Profits accrue every 24 hours.
                  </div>
                ) : (
                  <div className="mt-2 divide-y divide-[#262626]">
                    {dailyLogs.slice(0, 8).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-2 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-[#E2E2EA]">
                            {new Date(log.credited_at).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </div>
                          <div className="truncate text-[9.5px] text-[#9B8F79]">
                            {log.package_code} Plan • Day {log.day_number} • 00:00 UTC
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="text-[11px] font-bold text-[#3FE397]">
                            +${formatUsd(Number(log.daily_amount || 0), 3)}
                          </div>
                          <div className="text-[8.5px] font-semibold text-[#9B8F79]">
                            Credited
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <p className="flex items-center justify-center gap-1.5 pb-2 text-center text-[10px] text-[#9B8F79]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#3FE397]" />
                Safe &amp; Protected • Withdraw Anytime
              </p>
            </>
          )}
        </div>

      <div className="mx-auto hidden w-full max-w-[1440px] flex-col gap-5 font-body lg:flex">
        {/* Page header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-[22px] font-bold leading-tight tracking-tight text-slate-50">
              Fixed Plans
            </h1>
            <p className="mt-0.5 text-[12px] text-slate-400">
              Fixed-income USDT vaults with daily accrual and monthly unlocking.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-border/50 bg-cyan-surface px-2.5 py-1.5 text-[10px] font-bold leading-none text-cyan-bright">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-bright" />
              USD
            </span>
            <button
              type="button"
              onClick={handleMobileRefresh}
              aria-label="Refresh Fixed Plan"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-800 bg-[#111827] text-slate-300 transition hover:text-slate-50 active:scale-95"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </header>

        {/* Row 1: KPI strip */}
        <section className="grid grid-cols-1 gap-4 tabular-nums sm:grid-cols-2 xl:grid-cols-4">
          <div className="flex flex-col gap-1 rounded-xl border border-cyan-border/50 bg-obsidian-card p-5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-cyan-bright">
              Total Fixed &amp; Staked Capital
            </span>
            <div className="font-display text-[24px] font-bold leading-tight text-slate-50">
              ${formatUsd(portfolioMetrics.activePrincipal)}
            </div>
            <span className="text-[12px] text-slate-400">
              {portfolioMetrics.activeCount} Active Vault{portfolioMetrics.activeCount === 1 ? '' : 's'} • Principal Protected
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-obsidian-card p-5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">
              Cumulative Yield Earned
            </span>
            <div className="font-display text-[24px] font-bold leading-tight text-[#10b981]">
              +${formatUsd(totalEarnedProfit)}
            </div>
            <span className="text-[12px] text-slate-400">Credited to Profit Balance</span>
          </div>

          <div className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-obsidian-card p-5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">
              Weighted Average APY
            </span>
            <div className="font-display text-[24px] font-bold leading-tight text-[#F0B90B]">
              {weightedApy.toFixed(2)}%
            </div>
            <span className="text-[12px] font-medium text-cyan-bright">
              Across {activePlans.length} Active Vault{activePlans.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded-xl border border-slate-800 bg-obsidian-card p-5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-slate-400">
              Next Daily Payout
            </span>
            <div className="font-display text-[24px] font-bold leading-tight text-slate-50">
              +${formatUsd(portfolioMetrics.dailyRateTotal)}
            </div>
            <span className="text-[12px] text-slate-400">Settlement at 00:00 UTC</span>
          </div>
        </section>

        {/* Row 2: Treasury overview + subscription calculator */}
        <section id="yield-calculator" className="grid grid-cols-1 items-stretch gap-5 xl:grid-cols-12">
          <div className="flex flex-col gap-5 rounded-xl border border-cyan-border/60 bg-obsidian-card p-5 sm:p-6 xl:col-span-7">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">
                    Treasury &amp; Fixed Yield Plans
                  </h2>
                  <span className="rounded-full bg-[#10b981]/15 px-2.5 py-0.5 text-[12px] font-semibold text-[#10b981]">
                    USDT Vaults
                  </span>
                </div>
                <p className="mt-1.5 max-w-lg text-[13px] leading-relaxed text-slate-400">
                  Fixed-APR vaults with daily accrual, 30-day profit unlocking and principal returned at maturity.
                </p>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-[12px] text-slate-400">Available Liquidity</div>
                <div className="font-display text-[18px] font-bold text-[#F0B90B]">
                  ${formatUsd(user.main_balance)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-obsidian p-4">
                <span className="material-symbols-outlined text-[22px] leading-none text-cyan-bright">lock</span>
                <div className="text-[13px] font-semibold text-slate-100">Fixed APR</div>
                <p className="text-[12px] leading-relaxed text-slate-400">
                  Your rate stays locked for the full vault term.
                </p>
              </div>
              <div className="flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-obsidian p-4">
                <span className="material-symbols-outlined text-[22px] leading-none text-[#F0B90B]">trending_up</span>
                <div className="text-[13px] font-semibold text-slate-100">Daily Accrual</div>
                <p className="text-[12px] leading-relaxed text-slate-400">
                  Profit accrues every 24h at 00:00 UTC.
                </p>
              </div>
              <div className="flex flex-col gap-1.5 rounded-xl border border-slate-800 bg-obsidian p-4">
                <span className="material-symbols-outlined text-[22px] leading-none text-[#10b981]">history</span>
                <div className="text-[13px] font-semibold text-slate-100">30-Day Unlock</div>
                <p className="text-[12px] leading-relaxed text-slate-400">
                  Unlocked profit can be withdrawn every month.
                </p>
              </div>
            </div>
          </div>

          {/* Subscription calculator */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6 xl:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">
                Yield Subscription Calculator
              </h2>
              <span className="shrink-0 text-[12px] font-semibold text-cyan-bright">Instant Activation</span>
            </div>

            <div className="flex flex-col gap-3 tabular-nums">
              <div>
                <label htmlFor="yield-plan-select" className="mb-1 block text-[12px] text-slate-400">
                  Select Plan
                </label>
                <select
                  id="yield-plan-select"
                  value={selectedPkg}
                  onChange={(e) => setSelectedPkg(e.target.value as PlanCode)}
                  className="w-full rounded-lg border border-cyan-border/60 bg-obsidian px-3 py-2 text-[13px] text-slate-100 focus:border-[#F0B90B] focus:outline-none"
                >
                  {PACKAGES.map((pkg) => (
                    <option key={pkg.code} value={pkg.code}>
                      {pkg.label} — {pkg.roi}% APR
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="yield-amount" className="text-[12px] text-slate-400">
                    Stake Amount (USDT)
                  </label>
                  <button
                    type="button"
                    onClick={() => setAmount(String(maxStakeAmount))}
                    className="text-[12px] font-semibold text-cyan-bright transition-colors hover:text-[#F0B90B]"
                  >
                    Use Max ${formatUsd(maxStakeAmount)}
                  </button>
                </div>
                <input
                  id="yield-amount"
                  type="number"
                  min={0}
                  step="any"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-800 bg-obsidian px-3 py-2 text-[13px] text-slate-100 focus:border-[#F0B90B] focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-obsidian p-3.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Daily Yield Estimate</span>
                  <span className="font-semibold text-cyan-bright">+${formatUsd(dailyPayout)} / day</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Estimated Term Profit</span>
                  <span className="font-bold text-[#F0B90B]">+${formatUsd(totalYield)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2 text-[11px]">
                  <span className="text-slate-500">Maturity Value</span>
                  <span className="text-slate-300">
                    ${formatUsd(maturityTotal)} • {activeMaturityLabel}
                  </span>
                </div>
              </div>

              {amountValidation && (
                <p className="text-[11px] font-medium text-[#ef4444]">{amountValidation}</p>
              )}
            </div>

            <button
              type="button"
              onClick={openInvestModal}
              disabled={busy || principalNum <= 0 || Boolean(amountValidation)}
              className="w-full rounded-lg bg-[#F0B90B] px-4 py-2.5 text-[13px] font-semibold text-black transition-colors hover:bg-[#FFD87F] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Subscribe &amp; Lock Yield Plan
            </button>
          </div>
        </section>

        {/* Row 3: Available plans catalog */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">
              Available Yield &amp; Fixed Plans
            </h2>
            <div className="flex items-center gap-2 text-[12px]">
              {(
                [
                  { key: 'ALL', label: 'All Plans' },
                  { key: 'FIXED', label: 'Fixed Term' },
                  { key: 'FLEXIBLE', label: 'Flexible' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setPlanCategory(tab.key)}
                  className={`rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                    planCategory === tab.key
                      ? 'border border-cyan-border/60 bg-cyan-surface text-cyan-bright'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-4">
            {planCategory === 'FLEXIBLE' ? (
              <div className="col-span-full rounded-xl border border-dashed border-slate-800 bg-obsidian-card px-6 py-10 text-center">
                <p className="text-[13px] text-slate-400">
                  No flexible plans are offered yet. Choose a fixed-term vault to start earning.
                </p>
              </div>
            ) : (
              PACKAGES.map((pkg) => {
                const isSel = pkg.code === selectedPkg;
                return (
                  <article
                    key={pkg.code}
                    className={`flex flex-col justify-between gap-4 rounded-xl border bg-obsidian-card p-5 transition-colors ${
                      isSel ? 'border-cyan-border/60' : 'border-slate-800'
                    }`}
                  >
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded px-2 py-0.5 text-[12px] font-semibold ${
                            isSel ? 'bg-cyan-surface text-cyan-bright' : 'bg-[#111827] text-slate-300'
                          }`}
                        >
                          {pkg.months} Months
                        </span>
                        <span className="text-[12px] font-semibold text-[#3FE397]">{pkg.badge}</span>
                      </div>
                      <h3 className="mt-1 font-display text-[14px] font-semibold text-slate-50">
                        {pkg.label}
                      </h3>
                      <div className="font-display text-[28px] font-bold leading-none text-[#F0B90B] tabular-nums">
                        {pkg.roi}%{' '}
                        <span className="text-[12px] font-normal text-slate-400">APY</span>
                      </div>
                      <p className="text-[12px] text-slate-400 tabular-nums">
                        Min ${formatUsd(pkg.minUsd)} • Daily Accrual
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSelectPlan(pkg.code)}
                      className={`w-full rounded-lg px-3 py-2 text-[12px] font-semibold transition-colors ${
                        isSel
                          ? 'bg-[#F0B90B] text-black hover:bg-[#FFD87F]'
                          : 'border border-cyan-border bg-cyan-surface text-cyan-bright hover:bg-[#0891b2]/30'
                      }`}
                    >
                      {isSel ? 'Selected' : 'Select Plan'}
                    </button>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* Row 4: My positions */}
        <section className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-obsidian-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-[20px] font-semibold leading-[26px] text-slate-50">
              My Active Yield Positions
            </h2>
            {readyToUnlockCount > 0 ? (
              <button
                type="button"
                onClick={handleClaimAllUnlocked}
                disabled={claimingAll}
                className="rounded-lg bg-[#F0B90B] px-3 py-1.5 text-[12px] font-bold text-black transition-colors hover:bg-[#FFD87F] disabled:opacity-50"
              >
                {claimingAll ? 'Withdrawing…' : `Unlock & Withdraw (${readyToUnlockCount})`}
              </button>
            ) : (
              <span className="text-[12px] font-semibold text-cyan-bright">Daily Accrual • 00:00 UTC</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
            {(
              [
                { key: 'ACTIVE', label: 'Active' },
                { key: 'COMPLETED', label: 'Completed' },
                { key: 'EMERGENCY_WITHDRAWN', label: 'Early Exit' },
                { key: 'ALL', label: 'All' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                  statusFilter === tab.key
                    ? 'border border-cyan-border/60 bg-cyan-surface text-cyan-bright'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Mobile position cards */}
          <div className="flex flex-col gap-2.5 md:hidden">
            {filteredPositions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-obsidian px-5 py-8 text-center text-[12px] text-slate-400">
                {statusFilter === 'ACTIVE'
                  ? 'No active vaults yet. Choose a plan above to start earning.'
                  : 'No positions match this filter.'}
              </div>
            ) : (
              filteredPositions.map((pos) => (
                <div key={`m-${pos.id}`} className="rounded-xl border border-slate-800 bg-obsidian p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-slate-100">
                        {pos.duration_months}-Month Vault
                      </div>
                      <div className="truncate text-[11px] text-slate-500">{pos.id}</div>
                    </div>
                    {renderPositionStatusBadge(pos)}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-[12px] tabular-nums">
                    <div>
                      <span className="text-slate-400">Principal</span>
                      <div className="font-semibold text-slate-100">${formatUsd(pos.principal_amount)}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">APY</span>
                      <div className="font-semibold text-[#F0B90B]">+{pos.annual_roi_pct}%</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Accrued Yield</span>
                      <div>{renderPositionProfit(pos)}</div>
                    </div>
                    <div>
                      <span className="text-slate-400">Maturity</span>
                      <div className="text-slate-200">{positionMaturityLabel(pos)}</div>
                    </div>
                  </div>
                  <div className="mt-3 border-t border-slate-800 pt-3">{renderPositionActions(pos, true)}</div>
                </div>
              ))
            )}
          </div>

          {/* Desktop positions table */}
          <div className="overview-table-scroll hidden overflow-x-auto md:block">
            <table className="w-full min-w-[900px] border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-800 text-[12px] text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Yield Plan</th>
                  <th className="px-4 py-2.5 font-medium">Principal</th>
                  <th className="px-4 py-2.5 font-medium">APY</th>
                  <th className="px-4 py-2.5 font-medium">Accrued Yield</th>
                  <th className="px-4 py-2.5 font-medium">Maturity</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="py-2.5 pl-4 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 text-[12px] tabular-nums">
                {filteredPositions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-[12px] text-slate-400">
                      {statusFilter === 'ACTIVE'
                        ? 'No active vaults yet. Choose a plan above to start earning.'
                        : 'No positions match this filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredPositions.map((pos) => (
                    <tr key={pos.id} className="transition-colors hover:bg-[#111827]/60">
                      <td className="max-w-[220px] py-3 pr-4">
                        <div className="truncate font-semibold text-slate-100">
                          {pos.duration_months}-Month Vault
                        </div>
                        <div className="truncate text-[11px] text-slate-500">
                          {pos.package_code} • {pos.id}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-100">
                        ${formatUsd(pos.principal_amount)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-[#F0B90B]">
                        +{pos.annual_roi_pct}%
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{renderPositionProfit(pos)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-300">
                        {positionMaturityLabel(pos)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">{renderPositionStatusBadge(pos)}</td>
                      <td className="whitespace-nowrap py-3 pl-4 text-right">
                        {renderPositionActions(pos)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* ================= MODAL 1: START INVESTMENT PLAN ================= */}
      {investModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
          onClick={() => {
            if (!busy) setInvestModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="invest-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-6"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <span
                  className={`${GOLD_BTN} inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#000000]`}
                >
                  {activePkg.months} Months Vault • {activePkg.roi}% APR
                </span>
                <h3
                  id="invest-modal-title"
                  className="mt-2 font-display text-lg font-bold text-[#E2E2EA]"
                >
                  Confirm Investment Plan
                </h3>
                <p className="mt-0.5 text-xs text-[#D3C5AC]">
                  Principal is 100% protected until maturity.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={busy}
                onClick={() => setInvestModalOpen(false)}
                className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#D3C5AC] transition hover:text-[#E2E2EA] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-5 space-y-2 rounded-xl border border-[#F0B90B]/20 bg-[#0a0a0a] p-3.5 text-xs sm:p-4">
              <div className="flex justify-between gap-3">
                <span className="text-[#D3C5AC]">Investment Principal</span>
                <span className="shrink-0 font-bold text-[#E2E2EA]">${formatUsd(principalNum)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#D3C5AC]">Daily Profit</span>
                <span className="shrink-0 font-semibold text-[#3FE397]">+${formatUsd(dailyPayout)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#D3C5AC]">Monthly Profit</span>
                <span className="shrink-0 font-semibold text-[#F0B90B]">+${formatUsd(monthlyPayout)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#D3C5AC]">Maturity Date</span>
                <span className="shrink-0 font-semibold text-[#E2E2EA]">{activeMaturityLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-[#262626] pt-2">
                <span className="font-semibold text-[#E2E2EA]">Maturity Return</span>
                <span className="shrink-0 font-display text-base font-extrabold text-[#F0B90B]">
                  ${formatUsd(maturityTotal)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setInvestModalOpen(false)}
                className="rounded-xl border border-[#262626] bg-[#171717] py-2.5 text-xs font-bold text-[#E2E2EA] transition hover:border-[#3a3a3a] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSubscribe}
                className={`${GOLD_BTN} rounded-xl py-2.5 text-xs font-extrabold text-[#000000] transition hover:brightness-110 disabled:opacity-60`}
              >
                {busy ? 'Opening...' : 'Confirm & Open Plan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 2: EARLY EXIT ================= */}
      {emergencyWarningTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label="Early Exit warning"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEmergencyWarningTarget(null);
          }}
        >
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-5">
            <div className="flex items-start gap-2.5 rounded-xl border border-[#FF4D4D]/30 bg-[#FF4D4D]/10 px-3.5 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF4D4D]" />
              <p className="text-[12px] leading-relaxed text-[#FFD6D6]/90">
                Warning: Early Exit closes this plan before maturity — a {penaltyPctLabel} penalty is deducted
                from your principal, and profit you already withdrew is recovered from your refund.
              </p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setEmergencyWarningTarget(null)}
                className="h-11 rounded-xl border border-[#262626] bg-[#171717] text-xs font-bold text-[#E2E2EA] transition hover:border-[#3a3a3a] active:scale-[0.98]"
              >
                Keep Vault
              </button>
              <button
                type="button"
                onClick={() => {
                  const pos = emergencyWarningTarget;
                  setEmergencyWarningTarget(null);
                  if (pos) void openEmergencyExitConfirmed(pos);
                }}
                className="h-11 rounded-xl border border-[#FF4D4D]/50 bg-[#FF4D4D]/20 text-xs font-bold text-[#FF4D4D] transition hover:bg-[#FF4D4D]/30 active:scale-[0.98]"
              >
                Continue Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {emergencyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
          onClick={() => {
            if (!emergencyBusy) {
              setEmergencyTarget(null);
              setExitPreview(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exit-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-6"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-block rounded-full border border-[#FF4D4D]/30 bg-[#FF4D4D]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-[#FF4D4D]">
                  Early Exit Penalty
                </span>
                <h3 id="exit-modal-title" className="mt-2 font-display text-lg font-bold text-[#E2E2EA]">
                  Confirm Early Exit
                </h3>
                <p className="mt-0.5 break-words text-xs text-[#D3C5AC]">
                  Exiting {emergencyTarget.package_code} ({emergencyTarget.id}) early deducts a flat{' '}
                  {penaltyPctLabel} penalty.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={emergencyBusy}
                onClick={() => {
                  setEmergencyTarget(null);
                  setExitPreview(null);
                }}
                className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#D3C5AC] transition hover:text-[#E2E2EA] disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {exitPreviewLoading ? (
              <div className="py-10 text-center text-xs text-[#D3C5AC]">
                Loading Early Exit preview...
              </div>
            ) : (
              <>
                <div
                  className={`mb-4 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    modalExitEligible
                      ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#E2E2EA]'
                      : modalExitZero
                        ? 'border-[#F0B90B]/30 bg-[rgba(240,185,11,0.14)] text-[#E2E2EA]'
                        : 'border-[#FF4D4D]/30 bg-[#FF4D4D]/10 text-[#E2E2EA]'
                  }`}
                >
                  {modalExitEligible ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3FE397]" />
                  ) : (
                    <AlertTriangle
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        modalExitZero ? 'text-[#F0B90B]' : 'text-[#FF4D4D]'
                      }`}
                    />
                  )}
                  <span className="leading-relaxed">
                    {modalExitBlocked ? (
                      <>
                        <strong className="mb-1 block text-[#FF4D4D]">
                          You are not eligible at the moment.
                        </strong>
                        {modalSettlement.message.replace(/^You are not eligible at the moment\.?\s*/, '')}
                      </>
                    ) : (
                      modalSettlement.message
                    )}
                  </span>
                </div>

                <div className="mb-5 space-y-2 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3.5 text-xs sm:p-4">
                  <div className="flex justify-between gap-3">
                    <span className="text-[#D3C5AC]">Principal</span>
                    <span className="shrink-0 font-semibold text-[#E2E2EA]">
                      ${formatUsd(modalSettlement.principal)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-[#FF4D4D]">
                    <span>Early Exit Penalty ({penaltyPctLabel})</span>
                    <span className="shrink-0 font-semibold">-${formatUsd(modalSettlement.penaltyAmount)}</span>
                  </div>
                  {modalSettlement.totalProfitWithdrawn > 0 && (
                    <div className="flex justify-between gap-3 text-[#FF4D4D]">
                      <span>Withdrawn Profit Recovered</span>
                      <span className="shrink-0 font-semibold">
                        -${formatUsd(modalSettlement.totalProfitWithdrawn)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 border-t border-[#262626] pt-2">
                    <span className="font-semibold text-[#E2E2EA]">Net Payout to Wallet</span>
                    <span
                      className={`shrink-0 font-display text-base font-extrabold ${
                        modalSettlement.finalRefund < 0
                          ? 'text-[#FF4D4D]'
                          : modalSettlement.finalRefund === 0
                            ? 'text-[#D3C5AC]'
                            : 'text-[#3FE397]'
                      }`}
                    >
                      ${formatUsd(modalSettlement.finalRefund)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#262626] pt-2 text-[10px] text-[#D3C5AC]">
                    <span>
                      Lock-in: {modalSettlement.lockInMonths} month
                      {modalSettlement.lockInMonths === 1 ? '' : 's'}
                    </span>
                    <span>
                      {modalSettlement.lockInComplete
                        ? 'Lock-in complete'
                        : `Unlocks ${modalLockInEndLabel}`}
                    </span>
                  </div>
                </div>

                {exitPreview?.pending_request ? (
                  <div className="mb-4 rounded-xl border border-[#F0B90B]/30 bg-[rgba(240,185,11,0.14)] p-3 text-xs text-[#E2E2EA]">
                    An Early Exit request ({exitPreview.pending_request.id}) is already pending admin review.
                  </div>
                ) : modalExitBlocked ? (
                  <div className="mb-4 rounded-xl border border-[#FF4D4D]/30 bg-[#FF4D4D]/10 p-3 text-center text-xs font-semibold tracking-wide text-[#FF4D4D]">
                    EXIT NOT ELIGIBLE
                  </div>
                ) : modalExitZero ? (
                  <div className="mb-4 rounded-xl border border-[#262626] bg-[#0a0a0a] p-3 text-xs text-[#D3C5AC]">
                    This will be recorded as a zero-refund settlement. No payment will be processed and the
                    investment will be closed.
                  </div>
                ) : (
                  <div className="mb-4 rounded-xl border border-[#3FE397]/30 bg-[#3FE397]/10 p-3 text-xs text-[#D3C5AC]">
                    Confirming will submit an Early Exit request. The $
                    {formatUsd(modalSettlement.finalRefund)} refund is credited to your Main Balance after
                    admin approval.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    disabled={emergencyBusy}
                    onClick={() => {
                      setEmergencyTarget(null);
                      setExitPreview(null);
                    }}
                    className="rounded-xl border border-[#262626] bg-[#171717] px-2 py-2.5 text-[11px] font-bold text-[#E2E2EA] transition hover:border-[#3a3a3a] disabled:opacity-50 sm:text-xs"
                  >
                    Keep Vault
                  </button>
                  <button
                    type="button"
                    disabled={
                      emergencyBusy ||
                      exitPreviewLoading ||
                      modalExitBlocked ||
                      Boolean(exitPreview?.pending_request)
                    }
                    onClick={handleConfirmEmergencyPayout}
                    className="whitespace-nowrap rounded-xl border border-[#FF4D4D]/50 bg-[#FF4D4D]/20 px-2 py-2.5 text-[11px] font-bold text-[#FF4D4D] transition hover:bg-[#FF4D4D]/30 disabled:cursor-not-allowed disabled:opacity-50 sm:text-xs"
                  >
                    {emergencyBusy ? (
                      <LoadingBars />
                    ) : modalExitZero ? (
                      'Record Zero-Refund'
                    ) : modalExitEligible ? (
                      `Confirm Exit · $${formatUsd(modalSettlement.finalRefund)}`
                    ) : (
                      'Not Eligible'
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= MODAL 3: MOVE CLAIMABLE PROFIT ================= */}
      {moveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
          onClick={() => {
            if (!movingClaimable) setMoveModalOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="move-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-6"
          >
            <h3 id="move-modal-title" className="mb-1 font-display text-lg font-bold text-[#E2E2EA]">
              Move Claimable Profit
            </h3>
            <p className="mb-4 text-xs text-[#D3C5AC]">
              Transfer your unlocked profit balance to your USDT wallet with zero fees.
            </p>
            <div className="mb-5 flex items-center justify-between rounded-xl border border-[#F0B90B]/20 bg-[#0a0a0a] p-4">
              <span className="text-xs text-[#D3C5AC]">Transfer Amount</span>
              <span className="font-display text-lg font-extrabold text-[#F0B90B]">
                ${formatUsd(Number(user.claimable_balance || 0))}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={movingClaimable}
                onClick={() => setMoveModalOpen(false)}
                className="rounded-xl border border-[#262626] bg-[#171717] py-2.5 text-xs font-bold text-[#E2E2EA] transition hover:border-[#3a3a3a] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={movingClaimable}
                onClick={async () => {
                  const ok = await handleMoveClaimableToMain();
                  if (ok) setMoveModalOpen(false);
                }}
                className={`${GOLD_BTN} rounded-xl py-2.5 text-xs font-extrabold text-[#000000] transition hover:brightness-110 disabled:opacity-60`}
              >
                {movingClaimable ? 'Moving...' : 'Move to Wallet'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= TOAST NOTIFICATION ================= */}
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`pointer-events-none fixed inset-x-3 bottom-24 z-[100] mx-auto flex max-w-[420px] items-start gap-2.5 rounded-xl border bg-[#171717] px-4 py-3 text-xs font-semibold leading-relaxed text-[#E2E2EA] shadow-[0_12px_36px_rgba(0,0,0,0.85)] transition-all sm:inset-x-auto sm:bottom-6 sm:right-6 sm:mx-0 ${
            notice.type === 'ok' ? 'border-[#F0B90B]/40' : 'border-[#FF4D4D]/50'
          }`}
        >
          <span
            className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
              notice.type === 'ok' ? 'bg-[#F0B90B]' : 'bg-[#FF4D4D]'
            }`}
          />
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
};
