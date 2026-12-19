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
import type {
  StakingDailyLog,
  StakingExitSettlement,
  StakingPosition,
  StakingProfitSummary,
  UserProfile,
} from '../types';

interface StakingViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
  onBack?: () => void;
  onNavigateFunding?: (mode?: 'DEPOSIT' | 'WITHDRAW') => void;
}

type PlanCode = '6M' | '12M' | '24M' | '36M';

const PACKAGES: ReadonlyArray<{
  code: PlanCode;
  label: string;
  badge: string;
  roi: number;
  months: number;
  minUsd: number;
}> = [
  { code: '6M', label: '6 Months Vault', badge: 'Starter', roi: 18, months: 6, minUsd: 100 },
  { code: '12M', label: '12 Months Vault', badge: 'Most Popular', roi: 20, months: 12, minUsd: 100 },
  { code: '24M', label: '24 Months Vault', badge: 'High Growth', roi: 22, months: 24, minUsd: 500 },
  { code: '36M', label: '36 Months Vault', badge: 'Max Profit', roi: 25, months: 36, minUsd: 1000 },
];

// Mirrors the backend settlement rule (server/investmentMath.ts).
const EXIT_PENALTY_RATE = 0.05;

type PositionFilter = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'EMERGENCY_WITHDRAWN';

const GOLD_GRADIENT = 'bg-[linear-gradient(135deg,#FFD700_0%,#F5C518_55%,#D4A017_100%)]';
const GV_CARD = 'rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,#121217_0%,#0E0E12_100%)]';
const GV_CARD_INNER = 'rounded-xl border border-white/[0.07] bg-[#0A0A0E]';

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

export const StakingView: React.FC<StakingViewProps> = ({ user, onRefresh }) => {
  const [positions, setPositions] = useState<StakingPosition[]>([]);
  const [dailyLogs, setDailyLogs] = useState<StakingDailyLog[]>([]);
  const [profitSummary, setProfitSummary] = useState<StakingProfitSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPkg, setSelectedPkg] = useState<PlanCode>('12M');
  const [amount, setAmount] = useState('0.00');
  const [profitDestination] = useState<'MAIN' | 'CLAIMABLE'>('MAIN');
  const [statusFilter, setStatusFilter] = useState<PositionFilter>('ACTIVE');
  const [mobileTab, setMobileTab] = useState<'plans' | 'vaults' | 'rules'>('plans');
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

  const readyToUnlockCount = useMemo(
    () => activePlans.filter((p) => Boolean(p.can_claim) && Number(p.claimable_profit || 0) > 0).length,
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
      setNotice({ type: 'err', text: err.message || 'Yield Hub subscription failed.' });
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
    if (!isActive) return <span className="text-[#A0A0AA]">$0.00</span>;
    if (canClaim) {
      return (
        <div>
          <div className="font-bold text-emerald-400">+${formatUsd(claimableProfit)}</div>
          <div className="text-[10px] text-[#A0A0AA]">
            Unlocked
            {lockedDaily > 0 ? ` · +$${formatUsd(lockedDaily)} locked` : ''}
          </div>
        </div>
      );
    }
    return (
      <div>
        <div className="font-bold text-[#F5C518]">+${formatUsd(accruedProfit)}</div>
        <div className="text-[10px] text-[#A0A0AA]">Locked until Day 30</div>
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
        <div className="inline-flex items-center gap-1 font-semibold text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>
            Matured ({monthsPaid}/{pos.duration_months} mo)
          </span>
        </div>
      );
    }
    if (isEmergency) {
      return (
        <div className="font-medium text-red-400">
          Exited early ({monthsPaid}/{pos.duration_months} mo)
        </div>
      );
    }
    if (isExitPending) {
      return (
        <div className="font-medium text-[#F5C518]">
          Exit requested ({monthsPaid}/{pos.duration_months} mo)
        </div>
      );
    }
    if (isExitDeclined) {
      return (
        <div className="font-medium text-[#A0A0AA]">
          Exit declined ({monthsPaid}/{pos.duration_months} mo)
        </div>
      );
    }
    return (
      <>
        <div className="mb-1 flex justify-between gap-2 text-[10px] text-white/80">
          <span>Cycle: Day {cycleDay}/30</span>
          <span className="text-[#A0A0AA]">
            {monthsPaid}/{pos.duration_months} mo
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className={`${GOLD_GRADIENT} h-full rounded-full`}
            style={{ width: `${Math.max(4, cyclePct)}%` }}
          />
        </div>
        <div className="mt-1 text-[10px] text-[#A0A0AA]">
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
      return <span className={`${base} border border-emerald-400/25 bg-emerald-400/10 text-emerald-400`}>Active</span>;
    }
    if (pos.status === 'COMPLETED' || pos.status === 'MATURED') {
      return <span className={`${base} bg-emerald-400/10 text-emerald-400`}>Matured</span>;
    }
    if (pos.status === 'EMERGENCY_WITHDRAWN' || pos.status === 'EXIT_SETTLED') {
      return <span className={`${base} bg-red-400/10 text-red-400`}>Exited</span>;
    }
    if (pos.status === 'EXIT_REQUESTED' || pos.status === 'EXIT_APPROVED') {
      return <span className={`${base} bg-[#F5C518]/10 text-[#F5C518]`}>Exit Pending</span>;
    }
    return <span className={`${base} bg-white/5 text-[#A0A0AA]`}>{pos.status.replace(/_/g, ' ')}</span>;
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
              className={`${btnExtra} whitespace-nowrap rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1.5 text-[10px] font-bold text-emerald-400 transition hover:bg-emerald-500/30 disabled:opacity-50`}
            >
              {claimingId === pos.id
                ? 'Withdrawing...'
                : `Withdraw +$${formatUsd(claimableProfit || monthlyUnit)}`}
            </button>
          ) : (
            <span
              className={`${btnExtra} whitespace-nowrap rounded-lg border border-white/10 bg-[#141418] px-2.5 py-1.5 text-[10px] font-semibold text-[#A0A0AA]`}
            >
              Locked ({daysLeft > 0 ? `${daysLeft}d` : '30d'})
            </span>
          )}
          <button
            type="button"
            onClick={() => openEmergencyExit(pos)}
            className={`${btnExtra} whitespace-nowrap rounded-lg border border-red-400/40 bg-red-500/15 px-2.5 py-1.5 text-[10px] font-bold text-red-400 transition hover:bg-red-500/25`}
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
              className={`${btnExtra} ${GOLD_GRADIENT} whitespace-nowrap rounded-lg px-3 py-1.5 text-[10px] font-extrabold text-[#0A0A0C] transition hover:brightness-110 disabled:opacity-50`}
            >
              {claimingAll ? 'Withdrawing...' : 'Unlock & Withdraw'}
            </button>
          ) : (
            <span className={`${pill} bg-emerald-400/10 text-emerald-400`}>Withdrawn</span>
          )}
        </div>
      );
    }
    if (isEmergency) {
      return (
        <div className={wrap}>
          <span className={`${pill} bg-red-400/10 text-red-400`}>Exited ({penaltyPctLabel} Fee)</span>
        </div>
      );
    }
    if (isExitPending) {
      return (
        <div className={wrap}>
          <span className={`${pill} bg-[#F5C518]/10 text-[#F5C518]`}>Exit Pending</span>
        </div>
      );
    }
    return (
      <div className={wrap}>
        <span className={`${pill} bg-white/5 text-[#A0A0AA]`}>{pos.status.replace(/_/g, ' ')}</span>
      </div>
    );
  };

  const renderMobilePositionCard = (pos: StakingPosition) => {
    const monthlyUnit =
      pos.monthly_profit ??
      Number(((pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2));
    const dailyUnit =
      pos.daily_profit ?? (pos.principal_amount * (pos.annual_roi_pct / 100)) / 360;
    const createdDate = new Date(pos.created_at);

    return (
      <div
        key={pos.id}
        className="rounded-xl border border-white/[0.07] bg-[linear-gradient(180deg,#111116_0%,#0A0A0E_100%)] p-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="font-display text-sm font-bold text-white">
              {pos.duration_months} Months Vault
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
              <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 font-bold text-emerald-400">
                +{pos.annual_roi_pct}% APR
              </span>
              <span className="break-all font-mono text-[9.5px] text-[#A0A0AA]">{pos.id}</span>
            </div>
          </div>
          {renderPositionStatusBadge(pos)}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-lg border border-white/[0.06] bg-[#0E0E13] p-3 text-[11px]">
          <div className="min-w-0">
            <div className="text-[9.5px] text-[#A0A0AA]">Principal</div>
            <div className="mt-0.5 font-display font-bold text-white">
              ${formatUsd(pos.principal_amount)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[9.5px] text-[#A0A0AA]">Subscribed</div>
            <div className="mt-0.5 font-medium text-white/90">
              {createdDate.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </div>
            <div className="text-[9.5px] text-[#A0A0AA]">
              {createdDate.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[9.5px] text-[#A0A0AA]">Daily / Monthly</div>
            <div className="mt-0.5 font-semibold text-emerald-400">
              +${formatDailyRate(dailyUnit)}/day
            </div>
            <div className="text-[9.5px] text-[#A0A0AA]">+${formatUsd(monthlyUnit)}/mo</div>
          </div>
          <div className="min-w-0">
            <div className="text-[9.5px] text-[#A0A0AA]">Paid Total</div>
            <div className="mt-0.5 font-semibold text-white">
              +${formatUsd(pos.total_profit_paid)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[9.5px] text-[#A0A0AA]">Profit Balance</div>
            <div className="mt-0.5">{renderPositionProfit(pos)}</div>
          </div>
          <div className="col-span-2 min-w-0 border-t border-white/[0.06] pt-2.5">
            <div className="mb-1 text-[9.5px] text-[#A0A0AA]">30d Cycle &amp; Term</div>
            {renderPositionCycle(pos)}
          </div>
        </div>

        <div className="mt-3">{renderPositionActions(pos, true)}</div>
      </div>
    );
  };

  return (
    <div className="-mx-3.5 -mt-3.5 min-h-screen bg-[#050507] px-3.5 pb-10 pt-4 text-white antialiased sm:-mx-6 sm:px-6 sm:pt-6 lg:-mx-8 lg:-mt-6 lg:px-8 lg:pt-2">
      <div className="mx-auto max-w-[1440px] font-body">
        {/* ================= MOBILE GOLDVEST YIELD DESIGN ================= */}
        <div className="mx-auto w-full max-w-[540px] space-y-4 pb-2 lg:hidden">
          <header className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-[0_0_18px_rgba(245,197,24,0.3)] ${GOLD_GRADIENT}`}
              >
                <svg
                  className="h-4 w-4 text-[#0A0A0C]"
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
                <div className="whitespace-nowrap font-display text-[15px] font-extrabold leading-none tracking-wide text-white">
                  GOLDVEST <span className="text-[#F5C518]">YIELD</span>
                </div>
                <div className="mt-1 text-[10px] leading-none text-[#8E8E98]">
                  Fixed Income Vaults
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F5C518]/25 bg-[#F5C518]/10 px-2.5 py-1.5 text-[10px] font-bold leading-none text-[#F5C518]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#F5C518]" />
                USD
              </span>
              <button
                type="button"
                onClick={handleMobileRefresh}
                aria-label="Refresh Yield Hub"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[#121217] text-[#A0A0AA] transition active:scale-95"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </header>

          {/* 2x2 summary cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl border border-emerald-400/15 bg-[linear-gradient(180deg,#101815_0%,#0D0D11_100%)] p-3 min-[360px]:p-3.5">
              <div className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
                <span className="text-[9.5px] font-medium leading-tight text-[#A0A0AA] min-[360px]:text-[10.5px]">
                  Available Balance
                </span>
                <span className="shrink-0 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-1 py-0.5 text-[7.5px] font-extrabold leading-none tracking-wide text-emerald-400 min-[360px]:px-1.5 min-[360px]:text-[8px]">
                  USDT
                </span>
              </div>
              <div className="mt-2.5 truncate font-display text-[clamp(16px,4.9vw,20px)] font-extrabold leading-none tracking-tight text-emerald-400">
                ${formatUsd(Number(user.main_balance || 0))}
              </div>
              <div className="mt-2.5 text-[10px] text-[#8E8E98]">Ready to Stake</div>
            </div>

            <div
              className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,#141419_0%,#0D0D11_100%)] p-3 min-[360px]:p-3.5"
              title={`Locked daily accrual: $${formatUsd(portfolioMetrics.lockedDailyProfit)}`}
            >
              <div className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
                <span className="truncate text-[9.5px] font-medium text-[#A0A0AA] min-[360px]:text-[10.5px]">
                  Daily Profit
                </span>
                <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />
              </div>
              <div className="mt-2.5 truncate font-display text-[clamp(16px,4.9vw,20px)] font-extrabold leading-none tracking-tight text-white">
                ${formatUsd(portfolioMetrics.totalProfitBalance)}
              </div>
              <div className="mt-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={claimingAll || portfolioMetrics.totalProfitBalance <= 0}
                  onClick={handleClaimAllUnlocked}
                  className={`${GOLD_GRADIENT} min-w-0 flex-1 rounded-lg px-2 py-1.5 text-[11px] font-extrabold leading-none text-[#0A0A0C] shadow-[0_0_12px_rgba(245,197,24,0.22)] transition hover:brightness-110 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45`}
                >
                  {claimingAll ? 'Claiming...' : 'Claim'}
                </button>
                <span className="shrink-0 rounded-md border border-[#F5C518]/35 bg-[#F5C518]/10 px-1.5 py-1.5 text-[10px] font-bold leading-none text-[#F5C518]">
                  +1d
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,#141419_0%,#0D0D11_100%)] p-3 min-[360px]:p-3.5">
              <div className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
                <span className="truncate text-[9.5px] font-medium text-[#A0A0AA] min-[360px]:text-[10.5px]">
                  Total Staked
                </span>
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#F5C518]" />
              </div>
              <div className="mt-2.5 truncate font-display text-[clamp(16px,4.9vw,20px)] font-extrabold leading-none tracking-tight text-white">
                ${formatUsd(portfolioMetrics.activePrincipal)}
              </div>
              <div className="mt-2.5 text-[10px] font-medium text-[#F5C518]">Locked Principal</div>
            </div>

            <div className="rounded-2xl border border-white/[0.08] bg-[linear-gradient(180deg,#141419_0%,#0D0D11_100%)] p-3 min-[360px]:p-3.5">
              <div className="flex items-center justify-between gap-1.5 min-[360px]:gap-2">
                <span className="truncate text-[9.5px] font-medium text-[#A0A0AA] min-[360px]:text-[10.5px]">
                  Active Vaults
                </span>
                <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full border border-[#F5C518]/30 bg-[#F5C518]/15 px-1.5 text-[9px] font-extrabold leading-none text-[#F5C518]">
                  {activePlans.length}
                </span>
              </div>
              <div className="mt-2.5 truncate font-display text-[clamp(16px,4.9vw,20px)] font-extrabold leading-none tracking-tight text-white">
                {activePlans.length} Vault{activePlans.length === 1 ? '' : 's'}
              </div>
              <div
                className={`mt-2.5 truncate text-[10px] font-medium ${
                  readyToUnlockCount > 0 ? 'text-emerald-400' : 'text-[#8E8E98]'
                }`}
              >
                {loading
                  ? 'Syncing...'
                  : readyToUnlockCount > 0
                    ? `${readyToUnlockCount} Ready to Unlock`
                    : activePlans.length > 0
                      ? 'Profits accrue daily'
                      : 'No active vaults'}
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div
            role="tablist"
            aria-label="Yield Hub sections"
            className="grid grid-cols-3 gap-1 rounded-full border border-white/[0.08] bg-[#0E0E12] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'plans'}
              onClick={() => setMobileTab('plans')}
              className={`rounded-full py-2 text-[11px] font-bold transition ${
                mobileTab === 'plans'
                  ? `${GOLD_GRADIENT} text-[#0A0A0C] shadow-[0_0_16px_rgba(245,197,24,0.2)]`
                  : 'text-[#A0A0AA] hover:text-white'
              }`}
            >
              Yield Plans
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'vaults'}
              onClick={() => setMobileTab('vaults')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full py-2 text-[11px] font-bold transition ${
                mobileTab === 'vaults'
                  ? `${GOLD_GRADIENT} text-[#0A0A0C] shadow-[0_0_16px_rgba(245,197,24,0.2)]`
                  : 'text-[#A0A0AA] hover:text-white'
              }`}
            >
              My Vaults
              <span
                className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-extrabold leading-none ${
                  mobileTab === 'vaults'
                    ? 'bg-[#0A0A0C]/15 text-[#0A0A0C]'
                    : 'bg-[#F5C518]/15 text-[#F5C518]'
                }`}
              >
                {activePlans.length}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'rules'}
              onClick={() => setMobileTab('rules')}
              className={`rounded-full py-2 text-[11px] font-bold transition ${
                mobileTab === 'rules'
                  ? `${GOLD_GRADIENT} text-[#0A0A0C] shadow-[0_0_16px_rgba(245,197,24,0.2)]`
                  : 'text-[#A0A0AA] hover:text-white'
              }`}
            >
              Rules &amp; Info
            </button>
          </div>

          {mobileTab === 'plans' && (
            <>
              {/* Select yield tier */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#F5C518]">
                    Select Yield Tier
                  </span>
                  <span className="text-[9.5px] text-[#8E8E98]">Fixed APR • Auto-Compound</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {PACKAGES.map((pkg) => {
                    const isSel = pkg.code === selectedPkg;
                    const mobileBadge =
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
                        className={`rounded-xl border p-3 text-left transition-all duration-200 ${
                          isSel
                            ? 'border-[#F5C518] bg-[linear-gradient(145deg,#211B0B_0%,#131217_70%,#0F0F13_100%)] shadow-[0_0_22px_rgba(245,197,24,0.14)]'
                            : 'border-white/[0.08] bg-[linear-gradient(180deg,#141419_0%,#0D0D11_100%)] active:border-[#F5C518]/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span
                            className={`whitespace-nowrap text-[9.5px] font-extrabold uppercase tracking-wide min-[360px]:text-[10px] ${
                              isSel ? 'text-white' : 'text-[#B6B6C0]'
                            }`}
                          >
                            {pkg.months} Months
                          </span>
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full px-1 py-0.5 text-[7.5px] font-extrabold leading-none min-[360px]:px-1.5 min-[360px]:text-[8px] ${
                              isSel
                                ? 'bg-[#F5C518] text-[#0A0A0C]'
                                : 'bg-white/10 text-[#B0B0BA]'
                            }`}
                          >
                            {mobileBadge}
                          </span>
                        </div>
                        <div className="mt-2.5 flex items-baseline gap-1">
                          <span className="font-display text-[26px] font-extrabold leading-none text-white">
                            {pkg.roi}%
                          </span>
                          <span className="text-[10px] font-bold text-[#F5C518]">APR</span>
                        </div>
                        <div className="mt-2 text-[10px] text-[#8E8E98]">Min: ${pkg.minUsd}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Yield calculator */}
              <section className={`${GV_CARD} space-y-3.5 p-4`}>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-[15px] font-bold text-white">Yield Calculator</h2>
                    <span className="shrink-0 text-[10px] text-[#8E8E98]">
                      Min: ${activePkg.minUsd}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-[#8E8E98]">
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
                    <div className="flex items-center rounded-xl border border-white/10 bg-[#0A0A0C] px-3.5 py-3 transition focus-within:border-[#F5C518]">
                      <span className="mr-1.5 font-display text-lg font-extrabold text-[#F5C518]">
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
                        className="w-full min-w-0 bg-transparent font-display text-lg font-extrabold text-white outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      />
                      <button
                        type="button"
                        onClick={() => setAmount(String(maxStakeAmount))}
                        className="ml-2 shrink-0 rounded-md border border-[#F5C518]/30 bg-[#F5C518]/10 px-2 py-1 text-[9px] font-extrabold text-[#F5C518] transition hover:bg-[#F5C518] hover:text-[#0A0A0C]"
                      >
                        MAX
                      </button>
                    </div>
                    {amountValidation && (
                      <p className="mt-1.5 text-[10px] font-medium text-red-400">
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
                              ? 'border-[#F5C518] bg-[#F5C518] font-bold text-[#0A0A0C]'
                              : 'border-white/10 bg-[#0A0A0C] font-semibold text-[#A0A0AA] hover:border-[#F5C518]/40'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="min-w-0 rounded-xl border border-white/[0.07] bg-[#0A0A0E] px-1.5 py-2.5 text-center min-[360px]:px-2">
                      <div className="truncate text-[7px] font-semibold uppercase tracking-tight text-[#8E8E98] min-[360px]:text-[8.5px] min-[360px]:tracking-wide">
                        Daily Profit
                      </div>
                      <div className="mt-1 truncate font-display text-[13px] font-bold text-emerald-400">
                        ${formatUsd(dailyPayout)}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-xl border border-white/[0.07] bg-[#0A0A0E] px-1.5 py-2.5 text-center min-[360px]:px-2">
                      <div className="truncate text-[7px] font-semibold uppercase tracking-tight text-[#8E8E98] min-[360px]:text-[8.5px] min-[360px]:tracking-wide">
                        Monthly Profit
                      </div>
                      <div className="mt-1 truncate font-display text-[13px] font-bold text-emerald-400">
                        ${formatUsd(monthlyPayout)}
                      </div>
                    </div>
                    <div
                      className="min-w-0 rounded-xl border border-[#F5C518]/25 bg-[#0A0A0E] px-1.5 py-2.5 text-center min-[360px]:px-2"
                      title="Maturity Return"
                    >
                      <div className="truncate text-[7px] font-semibold uppercase tracking-tight text-[#8E8E98] min-[360px]:text-[8.5px] min-[360px]:tracking-wide">
                        Maturity Return
                      </div>
                      <div className="mt-1 truncate font-display text-[13px] font-bold text-[#F5C518]">
                        ${formatUsd(maturityTotal)}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className={`${GOLD_GRADIENT} flex w-full items-center justify-center rounded-xl px-3 py-3.5 font-display text-sm font-extrabold text-[#0A0A0C] shadow-[0_8px_24px_rgba(245,197,24,0.28)] transition hover:brightness-110 active:scale-[0.99] disabled:opacity-60`}
                  >
                    {busy ? 'Submitting...' : 'Invest Now'}
                  </button>
                  <p className="text-center text-[9.5px] leading-relaxed text-[#7C7C86]">
                    Profit unlocks every 30 days • Principal locked until maturity •{' '}
                    {penaltyPctLabel} early exit fee
                  </p>
                </form>
              </section>

              {/* Daily Profit History under Yield Plans */}
              <section className={`${GV_CARD} p-4`}>
                <div className="mb-3.5 flex items-center justify-between">
                  <h3 className="font-display text-[15px] font-bold text-white">
                    Daily Profit History
                  </h3>
                  <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                    Live
                  </span>
                </div>
                {dailyLogs.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-[#A0A0AA]">
                    No daily profit payouts yet. Profits accrue every 24 hours.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dailyLogs.slice(0, 6).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between gap-2 border-b border-white/5 pb-2.5 last:border-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <div className="font-display text-xs font-bold text-emerald-400">
                            +${formatUsd(Number(log.daily_amount || 0), 3)} USDT
                          </div>
                          <div className="mt-0.5 truncate text-[10px] text-[#A0A0AA]">
                            {log.package_code} Vault • {formatDateTime(log.credited_at)}
                          </div>
                        </div>
                        <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                          Credited
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {mobileTab === 'vaults' && (
            <div className="space-y-4">
              <section className={`${GV_CARD} space-y-3 p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-white">
                    My Vaults <span className="text-[#F5C518]">({activePlans.length})</span>
                  </h2>
                  <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold text-emerald-400">
                    Active
                  </span>
                </div>

                {loading ? (
                  <div className="space-y-3">
                    {Array.from({ length: 2 }).map((_, idx) => (
                      <div key={idx} className={`${GV_CARD_INNER} h-44 animate-pulse p-4`} />
                    ))}
                  </div>
                ) : activePlans.length === 0 ? (
                  <div className={`${GV_CARD_INNER} p-5 text-center text-[11px] text-[#A0A0AA]`}>
                    No active vaults right now. Choose a tier from Yield Plans to get started.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activePlans.map((pos) => {
                      const monthsPaid =
                        pos.months_paid ??
                        Math.min(pos.duration_months, (pos.quarters_paid || 0) * 3);
                      const pct =
                        pos.duration_months > 0
                          ? Math.min(
                              100,
                              Math.round((Number(monthsPaid) / pos.duration_months) * 100)
                            )
                          : 0;
                      const canClaim =
                        Boolean(pos.can_claim) && Number(pos.claimable_profit || 0) > 0;
                      const isBusyClaim = claimingId === pos.id;
                      const daysLeft = pos.days_until_next_payout ?? 0;

                      return (
                        <div key={pos.id} className={`${GV_CARD_INNER} space-y-3 p-3.5`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="font-display text-sm font-bold text-white">
                                {pos.duration_months} Months Vault
                              </h3>
                              <p className="mt-0.5 text-[10px] text-[#A0A0AA]">
                                Yield Hub Principal
                              </p>
                            </div>
                            <div className="shrink-0 text-right">
                              <span className="inline-block rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                                +{pos.annual_roi_pct}% APR
                              </span>
                              <div className="mt-1 font-display text-sm font-bold text-white">
                                ${formatUsd(pos.principal_amount)}{' '}
                                <span className="text-[10px] font-normal text-[#A0A0AA]">USDT</span>
                              </div>
                            </div>
                          </div>

                          <div>
                            <div className="mb-1 flex justify-between text-[10px] text-[#A0A0AA]">
                              <span>Progress: {pct}%</span>
                              <span>
                                {monthsPaid} / {pos.duration_months} Months
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                              <div
                                className={`${GOLD_GRADIENT} h-full rounded-full transition-all`}
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>

                          <div className="flex justify-between text-[10px]">
                            <span className="text-[#A0A0AA]">Next Payout</span>
                            <span className="font-bold text-[#F5C518]">
                              {daysLeft > 0
                                ? `${daysLeft}d left`
                                : canClaim
                                  ? 'Ready Now'
                                  : '30d cycle'}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2 pt-0.5">
                            <button
                              type="button"
                              disabled={!canClaim || isBusyClaim}
                              title={
                                canClaim
                                  ? 'Withdraw unlocked profit to your wallet'
                                  : 'Profit unlocks every 30 days on the monthly credit date.'
                              }
                              onClick={() => handleClaimMonthlyProfit(pos)}
                              className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 py-2 text-[11px] font-bold text-emerald-400 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              {isBusyClaim ? 'Withdrawing...' : 'Withdraw Profit'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEmergencyExit(pos)}
                              className="rounded-lg border border-red-400/40 bg-red-500/10 py-2 text-[11px] font-bold text-red-400 transition hover:bg-red-500/20"
                            >
                              Early Exit
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className={`${GV_CARD} overflow-hidden`}>
                <div className="border-b border-white/10 p-4">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-white">Vault History</h2>
                    <span className="text-[10px] text-[#8E8E98]">
                      {filteredPositions.length} shown
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        ['ACTIVE', 'Active'],
                        ['COMPLETED', 'Completed'],
                        ['EMERGENCY_WITHDRAWN', 'Emergency'],
                        ['ALL', 'All'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStatusFilter(key)}
                        className={`whitespace-nowrap rounded-lg px-1.5 py-1.5 text-center text-[11px] transition ${
                          statusFilter === key
                            ? 'bg-[#F5C518] font-bold text-[#0A0A0C]'
                            : 'border border-white/10 bg-[#141418] font-semibold text-[#A0A0AA] hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="relative mt-2.5">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A0A0AA]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search plan or ID..."
                      aria-label="Search plans"
                      className="w-full rounded-lg border border-white/10 bg-[#0A0A0C] py-2 pl-9 pr-3 text-xs text-white placeholder-[#777] outline-none transition focus:border-[#F5C518]"
                    />
                  </div>
                </div>

                {loading ? (
                  <div className="space-y-3 p-3">
                    {Array.from({ length: 2 }).map((_, idx) => (
                      <div key={idx} className="h-52 animate-pulse rounded-xl bg-white/5" />
                    ))}
                  </div>
                ) : filteredPositions.length === 0 ? (
                  <div className="px-4 py-9 text-center text-xs text-[#A0A0AA]">
                    {positions.length === 0
                      ? 'No investment plans yet. Start a plan from the Yield Plans tab.'
                      : `No plans found for "${
                          statusFilter === 'EMERGENCY_WITHDRAWN'
                            ? 'Emergency'
                            : statusFilter === 'ACTIVE'
                              ? 'Active'
                              : statusFilter === 'COMPLETED'
                                ? 'Completed'
                                : 'All'
                        }".`}
                  </div>
                ) : (
                  <div className="space-y-3 p-3">
                    {filteredPositions.map((pos) => renderMobilePositionCard(pos))}
                  </div>
                )}
              </section>
            </div>
          )}

          {mobileTab === 'rules' && (
            <div className="space-y-4">
              {/* Tier Comparison */}
              <section className={`${GV_CARD} p-4`}>
                <h2 className="font-display text-[14px] font-bold text-[#F5C518]">
                  Tier Comparison
                </h2>
                <table className="mt-3 w-full table-fixed text-left text-[11px]">
                  <thead>
                    <tr className="text-[9.5px] text-[#8E8E98]">
                      <th className="w-[28%] pb-2 font-semibold">Duration</th>
                      <th className="w-[16%] pb-2 font-semibold">APR</th>
                      <th className="w-[26%] pb-2 font-semibold">Min Deposit</th>
                      <th className="w-[30%] pb-2 text-right font-semibold">Early Exit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PACKAGES.map((pkg) => (
                      <tr key={pkg.code} className="border-t border-white/[0.08]">
                        <td className="py-2.5 font-bold text-white">{pkg.months} Months</td>
                        <td className="py-2.5 font-bold text-[#F5C518]">{pkg.roi}%</td>
                        <td className="py-2.5 font-semibold text-white">
                          ${formatUsd(pkg.minUsd, 0)}
                        </td>
                        <td className="py-2.5 text-right font-semibold text-red-400">
                          {penaltyPctLabel}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              {/* Key Vault Rules */}
              <section className={`${GV_CARD} p-4`}>
                <h2 className="font-display text-[14px] font-bold text-white">Key Vault Rules</h2>
                <div className="mt-3 space-y-3 text-[11px] leading-relaxed text-[#A0A0AA]">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#F5C518]" />
                    <p>
                      <strong className="font-bold text-white">Daily Profit Accrual:</strong>{' '}
                      Active vaults earn yield every day into your Daily Profit Balance. Tap{' '}
                      <strong className="font-bold text-[#F5C518]">Claim</strong> anytime to
                      transfer earnings to your Available Balance.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                    <p>
                      <strong className="font-bold text-white">Maturity Payout:</strong> When a
                      vault reaches 100%, tap{' '}
                      <strong className="font-bold text-emerald-400">Unlock &amp; Withdraw</strong>{' '}
                      to receive your full principal plus compounded return with zero fees.
                    </p>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-red-400" />
                    <p>
                      <strong className="font-bold text-white">
                        {penaltyPctLabel} Early Exit Penalty:
                      </strong>{' '}
                      Redeeming before maturity deducts a flat{' '}
                      <strong className="font-bold text-red-400">
                        {penaltyPctLabel} penalty
                      </strong>{' '}
                      from principal and forfeits unmatured vault profit. Net principal is returned
                      after settlement.
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>

        {/* ================= DESKTOP LAYOUT (UNCHANGED) ================= */}
        <div className="hidden space-y-3 lg:block">
        {/* ================= 1. TOP HEADER BAR ================= */}
        <header className="flex flex-col justify-between gap-3 pb-0 sm:gap-3 xl:flex-row xl:items-center">
          <div>
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg shadow-[0_0_16px_rgba(245,197,24,0.28)] sm:h-8 sm:w-8 ${GOLD_GRADIENT}`}
              >
                <svg
                  className="h-3.5 w-3.5 text-[#0A0A0C] sm:h-4 sm:w-4"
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
              <h1 className="font-display text-xl font-extrabold tracking-tight text-white sm:text-[26px]">
                Investment <span className="text-[#F5C518]">Plans</span>
              </h1>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#A0A0AA] sm:text-[13px]">
              Fixed-yield vaults with daily profit accruals, 30-day unlocks, and 100% principal protection.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
            {/* Pill 1: Active in Yield Hub */}
            <div
              className={`${GV_CARD} flex h-full min-w-0 items-center gap-2 border-[#F5C518]/25 px-2.5 py-2 sm:gap-2.5 sm:px-3.5`}
            >
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[rgba(245,197,24,0.14)] text-[#F5C518] sm:h-7 sm:w-7">
                <Lock className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[9px] leading-tight text-[#A0A0AA] sm:text-[10px]">
                  Active in Yield Hub
                </div>
                <div className="truncate font-display text-[13px] font-bold leading-tight text-white sm:text-sm">
                  ${formatUsd(portfolioMetrics.activePrincipal)}
                </div>
              </div>
            </div>

            {/* Pill 2: Profit Balance (Live Accruing) */}
            <div
              className={`${GV_CARD} flex h-full min-w-0 items-center gap-2 border-emerald-400/25 px-2.5 py-2 sm:gap-2.5 sm:px-3.5`}
              title={`Locked daily accrual: $${formatUsd(portfolioMetrics.lockedDailyProfit)}`}
            >
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-400 sm:h-7 sm:w-7">
                <TrendingUp className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-[9px] leading-tight text-[#A0A0AA] sm:text-[10px]">
                  <span className="truncate">Profit Balance</span>
                  <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                </div>
                <div className="truncate font-display text-[13px] font-bold leading-tight text-emerald-400 sm:text-sm">
                  +${formatUsd(portfolioMetrics.totalProfitBalance)}
                </div>
              </div>
            </div>

            {/* Pill 3: Claimable + Gold Move Button */}
            <div className="flex h-full min-w-0 items-center justify-between gap-2 rounded-xl border border-[#F5C518]/40 bg-[linear-gradient(90deg,#1A160B_0%,#121217_100%)] px-2.5 py-1.5 sm:justify-start sm:gap-3 sm:pl-3.5 sm:pr-2">
              <div className="min-w-0">
                <div className="text-[9px] font-semibold leading-tight text-[#F5C518] sm:text-[10px]">
                  Claimable
                </div>
                <div className="truncate font-display text-[13px] font-bold leading-tight text-[#F5C518] sm:text-sm">
                  ${formatUsd(Number(user.claimable_balance || 0))}
                </div>
              </div>
              <button
                type="button"
                onClick={openMoveModal}
                className={`${GOLD_GRADIENT} shrink-0 rounded-lg px-2.5 py-1.5 font-display text-[11px] font-extrabold text-[#0A0A0C] shadow-[0_0_12px_rgba(245,197,24,0.28)] transition hover:brightness-110 active:scale-95 sm:px-3.5 sm:text-xs`}
              >
                Move
              </button>
            </div>

            {/* Pill 4: Principal Protection */}
            <div
              className={`${GV_CARD} flex h-full min-w-0 items-center gap-2 border-white/10 px-2.5 py-2 sm:gap-2.5 sm:px-3.5`}
            >
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-400 sm:h-7 sm:w-7">
                <ShieldCheck className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[9px] leading-tight text-[#A0A0AA] sm:text-[10px]">
                  Principal Protection
                </div>
                <div className="whitespace-nowrap font-display text-[11px] font-bold leading-tight text-emerald-400 sm:text-sm">
                  100% Protected
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* ================= 2. TWO-COLUMN MAIN WORKSPACE ================= */}
        <div className="grid grid-cols-1 items-start gap-4 sm:gap-5 lg:items-stretch lg:gap-4 lg:grid-cols-12">
          {/* TOP LEFT: Choose Your Investment Plan (2x2 Grid) */}
          <section
            className={`${GV_CARD} order-1 min-w-0 p-4 sm:p-5 lg:order-none lg:col-span-8 lg:col-start-1 lg:row-start-1`}
          >
            <div className="mb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-[15px] font-bold leading-snug text-white sm:text-lg">
                  Choose Your Investment Plan
                </h2>
                <span className="shrink-0 rounded-full border border-[#F5C518]/25 bg-[rgba(245,197,24,0.14)] px-2 py-0.5 text-[9px] font-semibold text-[#F5C518] sm:px-3 sm:py-1 sm:text-[11px]">
                  USDT Vaults
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#A0A0AA] sm:text-xs">
                Select a lock-up duration to preview daily returns and maturity date.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 sm:gap-4">
              {PACKAGES.map((pkg) => {
                const isSel = pkg.code === selectedPkg;
                const termProfitPct = Math.round((pkg.roi * pkg.months) / 12);
                const dailyPct = (pkg.roi / 360).toFixed(3);
                return (
                  <button
                    key={pkg.code}
                    type="button"
                    onClick={() => setSelectedPkg(pkg.code)}
                    className={`group select-none rounded-xl p-3.5 text-left transition-all duration-200 sm:rounded-2xl sm:p-5 ${
                      isSel
                        ? 'border-[1.5px] border-[#F5C518] bg-[linear-gradient(145deg,#211B0B_0%,#131217_70%,#0F0F13_100%)] shadow-[0_0_24px_rgba(245,197,24,0.16),inset_0_1px_0_rgba(255,215,0,0.25)]'
                        : 'border border-white/[0.09] bg-[linear-gradient(180deg,#15151C_0%,#101015_100%)] hover:-translate-y-px hover:border-[#F5C518]/45'
                    }`}
                  >
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h3 className="min-w-0 font-display text-[15px] font-bold text-white sm:text-base">
                        {pkg.label}
                      </h3>
                      <span
                        className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[9px] sm:px-2.5 sm:text-[10px] ${
                          isSel
                            ? 'bg-[#F5C518] font-extrabold text-[#0A0A0C]'
                            : 'bg-white/10 font-semibold text-[#D0D0D8]'
                        }`}
                      >
                        {pkg.badge}
                      </span>
                    </div>

                    <div className="mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:mb-4">
                      <span
                        className={`font-display text-[28px] font-extrabold leading-none sm:text-3xl ${
                          isSel ? 'text-[#F5C518]' : 'text-emerald-400'
                        }`}
                      >
                        +{termProfitPct}%
                      </span>
                      <span
                        className={`text-[11px] font-bold sm:text-xs ${
                          isSel ? 'text-[#F5C518]/90' : 'text-emerald-400/90'
                        }`}
                      >
                        Profit ({pkg.roi}% APR)
                      </span>
                    </div>

                    <div className="space-y-1.5 border-t border-white/5 pt-3 text-[10.5px] sm:text-[11px]">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#A0A0AA]">Min Investment</span>
                        <span className="font-semibold text-white">${pkg.minUsd}+</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#A0A0AA]">Payout Cycle</span>
                        <span className="font-semibold text-white">Daily • 30d Unlock</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#A0A0AA]">Principal</span>
                        <span className="font-semibold text-emerald-400">100% Protected</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#A0A0AA]">Early Exit Rule</span>
                        <span className="font-semibold text-[#F5C518]">{penaltyPctLabel} Fee</span>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/5 pt-2.5 text-[9.5px] text-[#A0A0AA] sm:text-[10px]">
                      <span>
                        {pkg.badge} • ~{dailyPct}% / day
                      </span>
                      <span className={`shrink-0 ${isSel ? 'font-bold text-[#F5C518]' : 'text-[#777]'}`}>
                        {isSel ? '✓ Selected' : '↗'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* BOTTOM LEFT: My Active Plans (2-Column Grid) */}
          <section
            className={`${GV_CARD} order-3 min-w-0 p-4 sm:p-5 lg:order-none lg:col-span-8 lg:col-start-1 lg:row-start-2`}
          >
            <div className="mb-3 flex items-center justify-between gap-2 sm:mb-4">
              <h2 className="font-display text-base font-bold text-white sm:text-lg">
                My Active Plans{' '}
                <span className="text-[#F5C518]">({activePlans.length})</span>
              </h2>
              <span className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold text-emerald-400 sm:px-3 sm:text-[11px]">
                Active
              </span>
            </div>

            {loading ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                {Array.from({ length: 2 }).map((_, idx) => (
                  <div key={idx} className={`${GV_CARD_INNER} h-44 animate-pulse p-4 sm:h-48`} />
                ))}
              </div>
            ) : activePlans.length === 0 ? (
              <div className={`${GV_CARD_INNER} p-5 text-center text-[11px] text-[#A0A0AA] sm:col-span-2 sm:p-6 sm:text-xs`}>
                No active vaults right now. Use the Investment Calculator to start a new plan.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                {activePlans.map((pos) => {
                  const monthsPaid =
                    pos.months_paid ?? Math.min(pos.duration_months, (pos.quarters_paid || 0) * 3);
                  const pct =
                    pos.duration_months > 0
                      ? Math.min(100, Math.round((Number(monthsPaid) / pos.duration_months) * 100))
                      : 0;
                  const canClaim = Boolean(pos.can_claim) && Number(pos.claimable_profit || 0) > 0;
                  const isBusyClaim = claimingId === pos.id;
                  const daysLeft = pos.days_until_next_payout ?? 0;

                  return (
                    <div key={pos.id} className={`${GV_CARD_INNER} space-y-3 p-3.5 sm:p-4`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-bold text-white">
                            {pos.duration_months} Months Vault
                          </h3>
                          <p className="mt-0.5 text-[10px] text-[#A0A0AA]">Yield Hub Principal</p>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="inline-block rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                            +{pos.annual_roi_pct}% APR
                          </span>
                          <div className="mt-1 font-display text-sm font-bold text-white">
                            ${formatUsd(pos.principal_amount)}{' '}
                            <span className="text-[10px] font-normal text-[#A0A0AA]">USDT</span>
                          </div>
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between text-[10px] text-[#A0A0AA]">
                          <span>Progress: {pct}%</span>
                          <span>
                            {monthsPaid} / {pos.duration_months} Months
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`${GOLD_GRADIENT} h-full rounded-full transition-all`}
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex justify-between text-[10px]">
                        <span className="text-[#A0A0AA]">Next Payout</span>
                        <span className="font-bold text-[#F5C518]">
                          {daysLeft > 0 ? `${daysLeft}d left` : canClaim ? 'Ready Now' : '30d cycle'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-0.5">
                        <button
                          type="button"
                          disabled={!canClaim || isBusyClaim}
                          title={
                            canClaim
                              ? 'Withdraw unlocked profit to your wallet'
                              : 'Profit unlocks every 30 days on the monthly credit date.'
                          }
                          onClick={() => handleClaimMonthlyProfit(pos)}
                          className="rounded-lg border border-emerald-400/40 bg-emerald-500/20 py-2 text-[11px] font-bold text-emerald-400 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {isBusyClaim ? 'Withdrawing...' : 'Withdraw Profit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEmergencyExit(pos)}
                          className="rounded-lg border border-red-400/40 bg-red-500/10 py-2 text-[11px] font-bold text-red-400 transition hover:bg-red-500/20"
                        >
                          Early Exit
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* RIGHT COLUMN (4/12): Sticky Investment Calculator + Daily Profit History */}
          <div className="contents lg:sticky lg:top-6 lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1 lg:grid lg:grid-rows-[subgrid] lg:gap-4">
            {/* TOP: Investment Calculator */}
            <section
              className={`${GV_CARD} order-2 min-w-0 space-y-4 p-4 sm:p-5 lg:order-none lg:row-start-1 lg:flex lg:flex-col`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="whitespace-nowrap font-display text-base font-bold text-white">
                  Investment Calculator
                </h2>
                <div className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#F5C518]/30 bg-[rgba(245,197,24,0.14)] px-2.5 py-1 text-[10px] font-bold text-[#F5C518] sm:text-[11px]">
                  <Wallet className="h-3 w-3" />
                  <span>${formatUsd(Number(user.main_balance || 0))}</span>
                  <span className="text-[9px] text-white/70">USDT</span>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  openInvestModal();
                }}
                className="flex flex-col gap-4 lg:flex-1 lg:justify-between"
              >
                {/* Amount Input + MAX button */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <label htmlFor="stake-amount-input" className="font-medium text-[#A0A0AA]">
                      Investment Amount
                    </label>
                    <span className="text-[#A0A0AA]">Min ${formatUsd(activePkg.minUsd)}</span>
                  </div>
                  <div className="relative flex items-center rounded-xl border border-white/15 bg-[#0A0A0C] px-3.5 py-2.5 transition focus-within:border-[#F5C518]">
                    <input
                      id="stake-amount-input"
                      aria-label="Investment Amount (USDT)"
                      type="number"
                      min={0}
                      step="any"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full min-w-0 bg-transparent font-display text-lg font-bold text-white outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      onClick={() => setAmount(String(maxStakeAmount))}
                      className="mr-2 shrink-0 rounded-md border border-[#F5C518]/30 bg-[rgba(245,197,24,0.14)] px-2 py-1 text-[10px] font-extrabold text-[#F5C518] transition hover:bg-[#F5C518] hover:text-[#0A0A0C]"
                    >
                      MAX
                    </button>
                    <span className="shrink-0 text-xs font-semibold text-[#A0A0AA]">USDT</span>
                  </div>
                  {amountValidation && (
                    <p className="mt-1.5 text-[10px] font-medium text-red-400">{amountValidation}</p>
                  )}
                </div>

                {/* Preset Chips */}
                <div className="grid grid-cols-4 gap-2">
                  {[100, 500, 1000, 5000].map((preset) => {
                    const isSel = Number(amount) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setAmount(String(preset))}
                        className={`rounded-lg border py-1.5 text-[11px] transition ${
                          isSel
                            ? 'border-[#F5C518] bg-[#F5C518] font-bold text-[#0A0A0C]'
                            : 'border-white/10 bg-[#0A0A0C] font-semibold text-[#A0A0AA] hover:border-[#F5C518]/40'
                        }`}
                      >
                        ${preset >= 1000 ? `${preset / 1000}k` : preset}
                      </button>
                    );
                  })}
                </div>

                {/* Selected Plan & Maturity Date */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className={`${GV_CARD_INNER} min-w-0 p-2.5`}>
                    <div className="text-[10px] text-[#A0A0AA]">Selected Plan</div>
                    <div className="mt-0.5 font-display text-xs font-bold text-white">
                      {activePkg.months} Months
                    </div>
                  </div>
                  <div className={`${GV_CARD_INNER} min-w-0 p-2.5`}>
                    <div className="text-[10px] text-[#A0A0AA]">Maturity Date</div>
                    <div className="mt-0.5 font-display text-xs font-bold text-white">
                      {activeMaturityLabel}
                    </div>
                  </div>
                </div>

                {/* Daily & Monthly Profit */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className={`${GV_CARD_INNER} min-w-0 p-2.5`}>
                    <div className="text-[10px] text-[#A0A0AA]">Daily Profit</div>
                    <div className="mt-0.5 font-display text-sm font-bold text-emerald-400">
                      +${formatUsd(dailyPayout)}
                    </div>
                  </div>
                  <div className={`${GV_CARD_INNER} min-w-0 p-2.5`}>
                    <div className="text-[10px] text-[#A0A0AA]">Monthly Profit</div>
                    <div className="mt-0.5 font-display text-sm font-bold text-[#F5C518]">
                      +${formatUsd(monthlyPayout)}
                    </div>
                  </div>
                </div>

                {/* Visual Principal + Profit Summary & Maturity Return */}
                <div className="space-y-2.5 rounded-xl border border-[#F5C518]/30 bg-[linear-gradient(135deg,#1C170B_0%,#0E0E13_100%)] p-3 sm:p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] text-[#A0A0AA]">You Invest</div>
                      <div className="mt-0.5 font-display text-[13px] font-bold text-white sm:text-sm">
                        ${formatUsd(principalNum)}
                      </div>
                    </div>
                    <div className="shrink-0 px-1 pt-2 text-[#F5C518]">
                      <ArrowUpRight className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-[10px] text-[#A0A0AA]">Maturity Return</div>
                      <div className="mt-0.5 font-display text-[13px] font-extrabold text-white sm:text-sm">
                        ${formatUsd(maturityTotal)}
                      </div>
                      <div className="text-[10px] font-semibold text-emerald-400">
                        +${formatUsd(totalYield)} Profit
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex justify-between gap-2 text-[10px] text-[#A0A0AA]">
                      <span>Principal + Profit</span>
                      <span>{activePkg.months}M term</span>
                    </div>
                    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full bg-[#F5C518] transition-all duration-300"
                        style={{ width: `${principalBarPct}%` }}
                      />
                      <div
                        className="h-full bg-emerald-400 transition-all duration-300"
                        style={{ width: `${profitBarPct}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#A0A0AA]">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#F5C518]" />
                        <span>Principal ${formatUsd(principalNum)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        <span>Profit ${formatUsd(totalYield)}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-[10px] leading-relaxed text-[#8E8E98]">
                  Profit unlocks every 30 days. Principal locked until maturity. Early exit carries a flat{' '}
                  <strong className="text-[#F5C518]">{penaltyPctLabel} fee</strong>.
                </p>

                <button
                  type="submit"
                  disabled={busy}
                  className={`${GOLD_GRADIENT} flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-3 text-center font-display text-xs font-extrabold text-[#0A0A0C] shadow-[0_6px_22px_rgba(245,197,24,0.28)] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-60 sm:text-sm`}
                >
                  <span>
                    {busy ? 'Submitting...' : `Start Investment Plan - $${formatUsd(principalNum)} USDT`}
                  </span>
                  <span>↗</span>
                </button>
              </form>
            </section>

            {/* BOTTOM: Daily Profit History */}
            <section
              className={`${GV_CARD} order-4 min-w-0 p-4 sm:p-5 lg:order-none lg:row-start-2 lg:self-start`}
            >
              <div className="mb-3.5 flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">Daily Profit History</h3>
                <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  Live
                </span>
              </div>
              {dailyLogs.length === 0 ? (
                <div className="px-3 py-6 text-center text-xs text-[#A0A0AA]">
                  No daily profit payouts yet. Profits accrue every 24 hours.
                </div>
              ) : (
                <div className="space-y-3">
                  {dailyLogs.slice(0, 6).map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-2 border-b border-white/5 pb-2.5 last:border-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="font-display text-xs font-bold text-emerald-400">
                          +${formatUsd(Number(log.daily_amount || 0), 3)} USDT
                        </div>
                        <div className="mt-0.5 truncate text-[10px] text-[#A0A0AA]">
                          {log.package_code} Vault • {formatDateTime(log.credited_at)}
                        </div>
                      </div>
                      <span className="shrink-0 whitespace-nowrap rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                        Credited
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* ================= 3. BOTTOM FULL-WIDTH PORTFOLIO TABLE ================= */}
        <section className={`${GV_CARD} overflow-hidden`}>
          <div className="flex flex-col justify-between gap-3 border-b border-white/10 p-3.5 sm:flex-row sm:items-center sm:p-4">
            <div className="grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap sm:items-center sm:gap-2">
              {(
                [
                  ['ACTIVE', 'Active'],
                  ['COMPLETED', 'Completed'],
                  ['EMERGENCY_WITHDRAWN', 'Emergency'],
                  ['ALL', 'All'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`whitespace-nowrap rounded-lg px-2 py-1.5 text-center text-[11px] transition sm:px-3.5 sm:text-xs ${
                    statusFilter === key
                      ? 'bg-[#F5C518] font-bold text-[#0A0A0C]'
                      : 'border border-white/10 bg-[#141418] font-semibold text-[#A0A0AA] hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A0A0AA]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search plan or ID..."
                aria-label="Search plans"
                className="w-full rounded-lg border border-white/10 bg-[#0A0A0C] py-1.5 pl-9 pr-3 text-xs text-white placeholder-[#777] outline-none transition focus:border-[#F5C518]"
              />
            </div>
          </div>

          {/* Mobile / tablet card list */}
          <div className="lg:hidden">
            {loading ? (
              <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:p-4">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-52 animate-pulse rounded-xl border border-white/[0.07] bg-[#0A0A0E]"
                  />
                ))}
              </div>
            ) : filteredPositions.length === 0 ? (
              <div className="px-4 py-9 text-center text-xs text-[#A0A0AA]">
                {positions.length === 0
                  ? 'No investment plans yet. Start a plan with the Investment Calculator.'
                  : `No plans found for "${statusFilter === 'EMERGENCY_WITHDRAWN' ? 'Emergency' : statusFilter === 'ACTIVE' ? 'Active' : statusFilter === 'COMPLETED' ? 'Completed' : 'All'}".`}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:p-4">
                {filteredPositions.map((pos) => {
                  const monthlyUnit =
                    pos.monthly_profit ??
                    Number(((pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2));
                  const dailyUnit =
                    pos.daily_profit ?? (pos.principal_amount * (pos.annual_roi_pct / 100)) / 360;
                  const createdDate = new Date(pos.created_at);

                  return (
                    <div
                      key={pos.id}
                      className="rounded-xl border border-white/[0.07] bg-[#0A0A0E] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-display text-sm font-bold text-white">
                            {pos.duration_months} Months Vault
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 font-bold text-emerald-400">
                              +{pos.annual_roi_pct}% APR
                            </span>
                            <span className="break-all font-mono text-[9.5px] text-[#A0A0AA]">
                              {pos.id}
                            </span>
                          </div>
                        </div>
                        {renderPositionStatusBadge(pos)}
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-lg border border-white/[0.06] bg-[#0E0E13] p-3 text-[11px]">
                        <div className="min-w-0">
                          <div className="text-[9.5px] text-[#A0A0AA]">Principal</div>
                          <div className="mt-0.5 font-display font-bold text-white">
                            ${formatUsd(pos.principal_amount)}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9.5px] text-[#A0A0AA]">Subscribed</div>
                          <div className="mt-0.5 font-medium text-white/90">
                            {createdDate.toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </div>
                          <div className="text-[9.5px] text-[#A0A0AA]">
                            {createdDate.toLocaleTimeString('en-US', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9.5px] text-[#A0A0AA]">Daily / Monthly</div>
                          <div className="mt-0.5 font-semibold text-emerald-400">
                            +${formatDailyRate(dailyUnit)}/day
                          </div>
                          <div className="text-[9.5px] text-[#A0A0AA]">
                            +${formatUsd(monthlyUnit)}/mo
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9.5px] text-[#A0A0AA]">Paid Total</div>
                          <div className="mt-0.5 font-semibold text-white">
                            +${formatUsd(pos.total_profit_paid)}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9.5px] text-[#A0A0AA]">Profit Balance</div>
                          <div className="mt-0.5">{renderPositionProfit(pos)}</div>
                        </div>
                        <div className="col-span-2 min-w-0 border-t border-white/[0.06] pt-2.5">
                          <div className="mb-1 text-[9.5px] text-[#A0A0AA]">30d Cycle &amp; Term</div>
                          {renderPositionCycle(pos)}
                        </div>
                      </div>

                      <div className="mt-3">{renderPositionActions(pos, true)}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Desktop table */}
          <div className="hidden overflow-x-auto lg:block [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <table className="w-full min-w-[960px] text-left">
              <thead>
                <tr className="border-b border-white/10 bg-[#0A0A0C]/60 text-[11px] font-semibold text-[#A0A0AA]">
                  <th className="px-5 py-3">Vault &amp; Plan</th>
                  <th className="px-4 py-3">Subscribed</th>
                  <th className="px-4 py-3">Principal</th>
                  <th className="px-4 py-3">Daily / Monthly</th>
                  <th className="px-4 py-3">30d Cycle &amp; Term</th>
                  <th className="px-4 py-3">Profit Balance</th>
                  <th className="px-4 py-3">Paid Total</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-xs">
                {loading ? (
                  Array.from({ length: 3 }).map((_, idx) => (
                    <tr key={idx}>
                      <td colSpan={8} className="px-5 py-4">
                        <div className="h-7 w-full animate-pulse rounded bg-white/5" />
                      </td>
                    </tr>
                  ))
                ) : filteredPositions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-xs text-[#A0A0AA]">
                      {positions.length === 0
                        ? 'No investment plans yet. Start a plan with the Investment Calculator.'
                        : `No plans found for "${statusFilter === 'EMERGENCY_WITHDRAWN' ? 'Emergency' : statusFilter === 'ACTIVE' ? 'Active' : statusFilter === 'COMPLETED' ? 'Completed' : 'All'}".`}
                    </td>
                  </tr>
                ) : (
                  filteredPositions.map((pos) => {
                    const monthlyUnit =
                      pos.monthly_profit ??
                      Number(((pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2));
                    const dailyUnit =
                      pos.daily_profit ?? (pos.principal_amount * (pos.annual_roi_pct / 100)) / 360;
                    const createdDate = new Date(pos.created_at);

                    return (
                      <tr key={pos.id} className="transition hover:bg-white/[0.02]">
                        <td className="whitespace-nowrap px-5 py-3.5">
                          <div className="font-display font-bold text-white">
                            {pos.package_code} • {pos.annual_roi_pct}% APR
                          </div>
                          <div className="font-mono text-[10px] text-[#A0A0AA]">{pos.id}</div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5">
                          <div className="text-white/90">
                            {createdDate.toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric',
                            })}
                          </div>
                          <div className="text-[10px] text-[#A0A0AA]">
                            {createdDate.toLocaleTimeString('en-US', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5 font-display font-bold text-white">
                          ${formatUsd(pos.principal_amount)}
                        </td>

                        <td className="whitespace-nowrap px-4 py-3.5">
                          <div className="font-semibold text-emerald-400">
                            +${formatDailyRate(dailyUnit)}/day
                          </div>
                          <div className="text-[10px] text-[#A0A0AA]">
                            +${formatUsd(monthlyUnit)}/mo
                          </div>
                        </td>

                        <td className="min-w-[160px] px-4 py-3.5">{renderPositionCycle(pos)}</td>

                        <td className="px-4 py-3.5">{renderPositionProfit(pos)}</td>

                        <td className="whitespace-nowrap px-4 py-3.5 font-semibold text-white">
                          +${formatUsd(pos.total_profit_paid)}
                        </td>

                        <td className="whitespace-nowrap px-5 py-3.5 text-right">
                          {renderPositionActions(pos)}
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
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#F5C518]/40 bg-[#141418] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-6"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <span
                  className={`${GOLD_GRADIENT} inline-block rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-[#0A0A0C]`}
                >
                  {activePkg.months} Months Vault • {activePkg.roi}% APR
                </span>
                <h3
                  id="invest-modal-title"
                  className="mt-2 font-display text-lg font-bold text-white"
                >
                  Confirm Investment Plan
                </h3>
                <p className="mt-0.5 text-xs text-[#A0A0AA]">
                  Principal is 100% protected until maturity.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close"
                disabled={busy}
                onClick={() => setInvestModalOpen(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#1C1C24] text-[#A0A0AA] transition hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-5 space-y-2 rounded-xl border border-[#F5C518]/20 bg-[#0A0A0C] p-3.5 text-xs sm:p-4">
              <div className="flex justify-between gap-3">
                <span className="text-[#A0A0AA]">Investment Principal</span>
                <span className="shrink-0 font-bold text-white">${formatUsd(principalNum)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A0A0AA]">Daily Profit</span>
                <span className="shrink-0 font-semibold text-emerald-400">+${formatUsd(dailyPayout)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A0A0AA]">Monthly Profit</span>
                <span className="shrink-0 font-semibold text-[#F5C518]">+${formatUsd(monthlyPayout)}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A0A0AA]">Maturity Date</span>
                <span className="shrink-0 font-semibold text-white">{activeMaturityLabel}</span>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-2">
                <span className="font-semibold text-white">Maturity Return</span>
                <span className="shrink-0 font-display text-base font-extrabold text-[#F5C518]">
                  ${formatUsd(maturityTotal)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setInvestModalOpen(false)}
                className="rounded-xl border border-white/10 bg-[#1C1C24] py-2.5 text-xs font-bold text-white transition hover:border-white/30 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSubscribe}
                className={`${GOLD_GRADIENT} rounded-xl py-2.5 text-xs font-extrabold text-[#0A0A0C] transition hover:brightness-110 disabled:opacity-60`}
              >
                {busy ? 'Staking...' : 'Confirm & Stake'}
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
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto rounded-2xl border border-red-400/40 bg-[#141418] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-5">
            <div className="flex items-start gap-2.5 rounded-xl border border-red-400/30 bg-red-500/10 px-3.5 py-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <p className="text-[12px] leading-relaxed text-red-200/90">
                Warning: Early Exit closes this plan before maturity — a {penaltyPctLabel} penalty is deducted
                from your principal, and profit you already withdrew is recovered from your refund.
              </p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setEmergencyWarningTarget(null)}
                className="h-11 rounded-xl border border-white/10 bg-[#1C1C24] text-xs font-bold text-white transition hover:border-white/30 active:scale-[0.98]"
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
                className="h-11 rounded-xl border border-red-400/50 bg-red-500/20 text-xs font-bold text-red-400 transition hover:bg-red-500/30 active:scale-[0.98]"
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
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-red-400/40 bg-[#141418] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-6"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="inline-block rounded-full border border-red-400/30 bg-red-400/15 px-2.5 py-0.5 text-[10px] font-bold uppercase text-red-400">
                  Early Exit Penalty
                </span>
                <h3 id="exit-modal-title" className="mt-2 font-display text-lg font-bold text-white">
                  Confirm Early Exit
                </h3>
                <p className="mt-0.5 break-words text-xs text-[#A0A0AA]">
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
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#1C1C24] text-[#A0A0AA] transition hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {exitPreviewLoading ? (
              <div className="py-10 text-center text-xs text-[#A0A0AA]">
                Loading Early Exit preview...
              </div>
            ) : (
              <>
                <div
                  className={`mb-4 flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    modalExitEligible
                      ? 'border-emerald-400/30 bg-emerald-400/10 text-[#E2E2EA]'
                      : modalExitZero
                        ? 'border-[#F5C518]/30 bg-[rgba(245,197,24,0.14)] text-[#E2E2EA]'
                        : 'border-red-400/30 bg-red-500/10 text-[#E2E2EA]'
                  }`}
                >
                  {modalExitEligible ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  ) : (
                    <AlertTriangle
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        modalExitZero ? 'text-[#F5C518]' : 'text-red-400'
                      }`}
                    />
                  )}
                  <span className="leading-relaxed">
                    {modalExitBlocked ? (
                      <>
                        <strong className="mb-1 block text-red-400">
                          You are not eligible at the moment.
                        </strong>
                        {modalSettlement.message.replace(/^You are not eligible at the moment\.?\s*/, '')}
                      </>
                    ) : (
                      modalSettlement.message
                    )}
                  </span>
                </div>

                <div className="mb-5 space-y-2 rounded-xl border border-white/10 bg-[#0A0A0C] p-3.5 text-xs sm:p-4">
                  <div className="flex justify-between gap-3">
                    <span className="text-[#A0A0AA]">Principal</span>
                    <span className="shrink-0 font-semibold text-white">
                      ${formatUsd(modalSettlement.principal)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-red-400">
                    <span>Early Exit Penalty ({penaltyPctLabel})</span>
                    <span className="shrink-0 font-semibold">-${formatUsd(modalSettlement.penaltyAmount)}</span>
                  </div>
                  {modalSettlement.totalProfitWithdrawn > 0 && (
                    <div className="flex justify-between gap-3 text-red-400">
                      <span>Withdrawn Profit Recovered</span>
                      <span className="shrink-0 font-semibold">
                        -${formatUsd(modalSettlement.totalProfitWithdrawn)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 border-t border-white/10 pt-2">
                    <span className="font-semibold text-white">Net Payout to Wallet</span>
                    <span
                      className={`shrink-0 font-display text-base font-extrabold ${
                        modalSettlement.finalRefund < 0
                          ? 'text-red-400'
                          : modalSettlement.finalRefund === 0
                            ? 'text-[#A0A0AA]'
                            : 'text-emerald-400'
                      }`}
                    >
                      ${formatUsd(modalSettlement.finalRefund)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-white/10 pt-2 text-[10px] text-[#A0A0AA]">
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
                  <div className="mb-4 rounded-xl border border-[#F5C518]/30 bg-[rgba(245,197,24,0.14)] p-3 text-xs text-[#E2E2EA]">
                    An Early Exit request ({exitPreview.pending_request.id}) is already pending admin review.
                  </div>
                ) : modalExitBlocked ? (
                  <div className="mb-4 rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-center text-xs font-semibold tracking-wide text-red-400">
                    EXIT NOT ELIGIBLE
                  </div>
                ) : modalExitZero ? (
                  <div className="mb-4 rounded-xl border border-white/10 bg-[#0A0A0C] p-3 text-xs text-[#A0A0AA]">
                    This will be recorded as a zero-refund settlement. No payment will be processed and the
                    investment will be closed.
                  </div>
                ) : (
                  <div className="mb-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-xs text-[#D3C5AC]">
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
                    className="rounded-xl border border-white/10 bg-[#1C1C24] px-2 py-2.5 text-[11px] font-bold text-white transition hover:border-white/30 disabled:opacity-50 sm:text-xs"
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
                    className="whitespace-nowrap rounded-xl border border-red-400/50 bg-red-500/20 px-2 py-2.5 text-[11px] font-bold text-red-400 transition hover:bg-red-500/30 disabled:cursor-not-allowed disabled:opacity-50 sm:text-xs"
                  >
                    {emergencyBusy
                      ? 'Submitting...'
                      : modalExitZero
                        ? 'Record Zero-Refund'
                        : modalExitEligible
                          ? `Confirm Exit · $${formatUsd(modalSettlement.finalRefund)}`
                          : 'Not Eligible'}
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
            className="max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto rounded-2xl border border-[#F5C518]/40 bg-[#141418] p-4 shadow-[0_24px_70px_rgba(0,0,0,0.85)] sm:p-6"
          >
            <h3 id="move-modal-title" className="mb-1 font-display text-lg font-bold text-white">
              Move Claimable Profit
            </h3>
            <p className="mb-4 text-xs text-[#A0A0AA]">
              Transfer your unlocked profit balance to your USDT wallet with zero fees.
            </p>
            <div className="mb-5 flex items-center justify-between rounded-xl border border-[#F5C518]/20 bg-[#0A0A0C] p-4">
              <span className="text-xs text-[#A0A0AA]">Transfer Amount</span>
              <span className="font-display text-lg font-extrabold text-[#F5C518]">
                ${formatUsd(Number(user.claimable_balance || 0))}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={movingClaimable}
                onClick={() => setMoveModalOpen(false)}
                className="rounded-xl border border-white/10 bg-[#1C1C24] py-2.5 text-xs font-bold text-white transition hover:border-white/30 disabled:opacity-50"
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
                className={`${GOLD_GRADIENT} rounded-xl py-2.5 text-xs font-extrabold text-[#0A0A0C] transition hover:brightness-110 disabled:opacity-60`}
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
          className={`pointer-events-none fixed inset-x-3 bottom-24 z-[100] mx-auto flex max-w-[420px] items-start gap-2.5 rounded-xl border bg-[#1A1A22] px-4 py-3 text-xs font-semibold leading-relaxed text-white shadow-[0_12px_36px_rgba(0,0,0,0.85)] transition-all sm:inset-x-auto sm:bottom-6 sm:right-6 sm:mx-0 ${
            notice.type === 'ok' ? 'border-[#F5C518]/40' : 'border-red-400/50'
          }`}
        >
          <span
            className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
              notice.type === 'ok' ? 'bg-[#F5C518]' : 'bg-red-400'
            }`}
          />
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
};
