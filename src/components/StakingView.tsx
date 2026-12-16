import React, { useEffect, useMemo, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  Search,
  ShieldAlert,
  TrendingUp,
  Unlock,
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
import { MCard } from './mobile/MobileUI';

interface StakingViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
  onBack?: () => void;
  onNavigateFunding?: (mode?: 'DEPOSIT' | 'WITHDRAW') => void;
}

const PACKAGES = [
  {
    code: '6M' as const,
    label: '6 Months Term',
    audience: 'Short-term liquidity',
    roi: 18,
    months: 6,
    minUsd: 50,
  },
  {
    code: '12M' as const,
    label: '12 Months Term',
    audience: 'Balanced annual yield',
    roi: 20,
    months: 12,
    minUsd: 50,
  },
  {
    code: '24M' as const,
    label: '24 Months Term',
    audience: 'Extended compounding',
    roi: 22,
    months: 24,
    minUsd: 50,
  },
  {
    code: '36M' as const,
    label: '36 Months Term',
    audience: 'Maximum institutional APR',
    roi: 25,
    months: 36,
    minUsd: 50,
  },
];

const EXIT_PENALTY_RATE = 0.05;

type PositionFilter = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'EMERGENCY_WITHDRAWN';
type LedgerTab = 'POSITIONS' | 'DAILY_LOGS';

const formatDailyRate = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '0.00';
  return val < 0.1 ? val.toFixed(3) : formatUsd(val);
};

export const StakingView: React.FC<StakingViewProps> = ({ user, onRefresh, onBack, onNavigateFunding }) => {
  const [positions, setPositions] = useState<StakingPosition[]>([]);
  const [dailyLogs, setDailyLogs] = useState<StakingDailyLog[]>([]);
  const [profitSummary, setProfitSummary] = useState<StakingProfitSummary | null>(null);
  const [profitLedger, setProfitLedger] = useState<
    { id: string; entry_type: string; amount: number; balance_after: number; description: string; created_at: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [selectedPkg, setSelectedPkg] = useState<'6M' | '12M' | '24M' | '36M'>('12M');
  const [amount, setAmount] = useState('1000');
  const [profitDestination, setProfitDestination] = useState<'MAIN' | 'CLAIMABLE'>('MAIN');
  const [ledgerTab, setLedgerTab] = useState<LedgerTab>('POSITIONS');
  const [mobileSection, setMobileSection] = useState<
    'OVERVIEW' | 'NEW_PLAN' | 'ACTIVE_PLAN' | 'DAILY_PROFIT'
  >('OVERVIEW');
  const [profitRange, setProfitRange] = useState<'ALL' | '7D' | '30D'>('ALL');
  const [helpSheetOpen, setHelpSheetOpen] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [mobilePlanFilter, setMobilePlanFilter] = useState<'ACTIVE' | 'MATURITY' | 'COMPLETED'>('ACTIVE');
  const [statusFilter, setStatusFilter] = useState<PositionFilter>('ACTIVE');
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
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [penaltyRate, setPenaltyRate] = useState(EXIT_PENALTY_RATE);
  const [withdrawProfitSheetOpen, setWithdrawProfitSheetOpen] = useState(false);
  const [investmentReviewOpen, setInvestmentReviewOpen] = useState(false);
  useHistoryOverlay(withdrawProfitSheetOpen, () => setWithdrawProfitSheetOpen(false), 'staking-withdraw-profit');
  useHistoryOverlay(investmentReviewOpen, () => setInvestmentReviewOpen(false), 'staking-review');
  useHistoryOverlay(helpSheetOpen, () => setHelpSheetOpen(false), 'staking-help');
  const [subTermsAccepted, setSubTermsAccepted] = useState(true);
  const [investmentSuccessReceipt, setInvestmentSuccessReceipt] = useState<{
    refId: string;
    months: number;
    amount: number;
    maturityTotal: number;
    profitPct: number;
  } | null>(null);

  const loadPositions = async () => {
    try {
      const posRes = await apiFetch<{
        positions: StakingPosition[];
        dailyLogs?: StakingDailyLog[];
        profitSummary?: StakingProfitSummary;
        profitLedger?: {
          id: string;
          entry_type: string;
          amount: number;
          balance_after: number;
          description: string;
          created_at: string;
        }[];
      }>('/api/staking/positions');
      setPositions(Array.isArray(posRes.positions) ? posRes.positions : []);
      setDailyLogs(Array.isArray(posRes.dailyLogs) ? posRes.dailyLogs : []);
      if (posRes.profitSummary) setProfitSummary(posRes.profitSummary);
      setProfitLedger(Array.isArray(posRes.profitLedger) ? posRes.profitLedger : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPositions().catch(() => {});
  }, []);

  useEffect(() => {
    const root = document.getElementById('root');
    if (root) root.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [mobileSection]);

  // Refresh the "Next Credit" countdown once a minute.
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const penaltyPctLabel = `${Number((penaltyRate * 100).toFixed(2))}%`;
  const activePkg = PACKAGES.find((p) => p.code === selectedPkg)!;
  const principalNum = Math.max(0, Number(amount || 0));
  const maxStakeAmount = Math.max(0, Math.floor(user.main_balance * 100) / 100);
  const monthlyPayoutExact = (principalNum * (activePkg.roi / 100)) / 12;
  const monthlyPayout = Number(monthlyPayoutExact.toFixed(2));
  const dailyPayout = monthlyPayoutExact / 30;
  const totalYield = Number((monthlyPayoutExact * activePkg.months).toFixed(2));
  const maturityTotal = Number((principalNum + totalYield).toFixed(2));
  const previewEmergencyPenalty = Number((principalNum * penaltyRate).toFixed(2));
  const previewEmergencyNet = Number((principalNum - previewEmergencyPenalty).toFixed(2));

  const portfolioMetrics = useMemo(() => {
    const activePositions = positions.filter((p) => p.status === 'ACTIVE');
    const activePrincipal = activePositions.reduce((sum, p) => sum + Number(p.principal_amount || 0), 0);
    const totalProfitPaid = positions.reduce((sum, p) => sum + Number(p.total_profit_paid || 0), 0);
    const totalMonthsPaid = positions.reduce(
      (sum, p) => sum + Number(p.months_paid ?? Math.min(p.duration_months, (p.quarters_paid || 0) * 3)),
      0
    );
    const totalAccruedBalance =
      profitSummary?.totalProfitBalance ??
      Number(
        activePositions
          .reduce((sum, p) => sum + Number(p.accrued_profit || 0), 0)
          .toFixed(2)
      );
    const unlockedProfit =
      profitSummary?.unlockedWithdrawableProfit ??
      Number(activePositions.reduce((sum, p) => sum + Number(p.claimable_profit || 0), 0).toFixed(2));
    const lockedDailyProfit =
      profitSummary?.lockedDailyProfit ??
      Number(Math.max(0, totalAccruedBalance - unlockedProfit).toFixed(2));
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
    const readyCount = activePositions.filter((p) => p.can_claim && Number(p.claimable_profit || 0) > 0).length;
    const nextDaysList = activePositions
      .map((p) => Number(p.days_until_next_payout || 0))
      .filter((d) => d > 0);
    const soonestUnlockDays = nextDaysList.length > 0 ? Math.min(...nextDaysList) : 0;

    return {
      activeCount: activePositions.length,
      activePrincipal: Number(activePrincipal.toFixed(2)),
      totalProfitPaid: Number(totalProfitPaid.toFixed(2)),
      totalMonthsPaid,
      totalProfitBalance: Number((user.profit_balance ?? totalAccruedBalance).toFixed(2)),
      unlockedProfit,
      lockedDailyProfit,
      dailyRateTotal,
      monthlyRateTotal: Number(monthlyRateTotal.toFixed(2)),
      readyCount,
      soonestUnlockDays,
    };
  }, [positions, profitSummary, user.profit_balance]);

  const groupedDailyLogs = useMemo(() => {
    const map = new Map<
      string,
      {
        dayKey: string;
        dateObj: Date;
        total: number;
        planIds: Set<string>;
        byPkg: Record<string, number>;
      }
    >();
    for (const log of dailyLogs) {
      const dt = new Date(log.credited_at);
      if (Number.isNaN(dt.getTime())) continue;
      const y = dt.getFullYear();
      const m = String(dt.getMonth() + 1).padStart(2, '0');
      const d = String(dt.getDate()).padStart(2, '0');
      const key = `${y}-${m}-${d}`;
      let entry = map.get(key);
      if (!entry) {
        entry = { dayKey: key, dateObj: dt, total: 0, planIds: new Set(), byPkg: {} };
        map.set(key, entry);
      }
      const amt = Number(log.daily_amount || 0);
      entry.total += amt;
      entry.planIds.add(log.position_id);
      const pkgLabel = `${log.package_code.replace('M', '')} Months Plan`;
      entry.byPkg[pkgLabel] = (entry.byPkg[pkgLabel] || 0) + amt;
    }
    return Array.from(map.values()).sort((a, b) => b.dayKey.localeCompare(a.dayKey));
  }, [dailyLogs]);

  const activePlans = useMemo(() => positions.filter((p) => p.status === 'ACTIVE'), [positions]);

  const mobilePlanList = useMemo(() => {
    if (mobilePlanFilter === 'COMPLETED') {
      return positions.filter(
        (p) =>
          p.status === 'COMPLETED' ||
          p.status === 'MATURED' ||
          p.status === 'EMERGENCY_WITHDRAWN' ||
          p.status === 'EXIT_SETTLED' ||
          p.status === 'EXIT_REJECTED'
      );
    }
    const active = positions.filter((p) => p.status === 'ACTIVE' || p.status === 'EXIT_REQUESTED');
    if (mobilePlanFilter === 'MATURITY') {
      return active.filter((p) => {
        const monthsPaid = p.months_paid ?? Math.min(p.duration_months, (p.quarters_paid || 0) * 3);
        return p.duration_months - monthsPaid <= 1;
      });
    }
    return active;
  }, [positions, mobilePlanFilter]);

  const totalProfitAllTime = Number(
    (portfolioMetrics.totalProfitPaid + portfolioMetrics.lockedDailyProfit).toFixed(2)
  );

  const todayProfit = useMemo(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    return Number(
      dailyLogs
        .filter((log) => {
          const dt = new Date(log.credited_at);
          if (Number.isNaN(dt.getTime())) return false;
          return (
            `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
              dt.getDate()
            ).padStart(2, '0')}` === key
          );
        })
        .reduce((sum, log) => sum + Number(log.daily_amount || 0), 0)
        .toFixed(2)
    );
  }, [dailyLogs]);

  const yieldSeries = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const log of dailyLogs) {
      const dt = new Date(log.credited_at);
      if (Number.isNaN(dt.getTime())) continue;
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      buckets.set(key, (buckets.get(key) || 0) + Number(log.daily_amount || 0));
    }

    const series: Array<{ key: string; label: string; dateLabel: string; total: number }> = [];
    for (let offset = 6; offset >= 0; offset -= 1) {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - offset);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      series.push({
        key,
        label: d.toLocaleDateString('en-US', { weekday: 'narrow' }),
        dateLabel: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        total: Number((buckets.get(key) || 0).toFixed(2)),
      });
    }
    return series;
  }, [dailyLogs]);

  const last7Total = Number(yieldSeries.reduce((sum, d) => sum + d.total, 0).toFixed(2));
  const maxYieldBar = Math.max(...yieldSeries.map((d) => d.total), 0);
  const avgDailyProfit = Number((last7Total / 7).toFixed(2));

  const last30Total = useMemo(() => {
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - 29);
    return Number(
      dailyLogs
        .reduce((sum, log) => {
          const dt = new Date(log.credited_at);
          if (Number.isNaN(dt.getTime())) return sum;
          const day = new Date(dt);
          day.setHours(0, 0, 0, 0);
          return day >= cutoff ? sum + Number(log.daily_amount || 0) : sum;
        }, 0)
        .toFixed(2)
    );
  }, [dailyLogs]);

  const projectedMaturityProfit = useMemo(
    () =>
      Number(
        activePlans
          .reduce((sum, plan) => {
            const monthly = Number(
              plan.monthly_profit ??
                (Number(plan.principal_amount || 0) * Number(plan.annual_roi_pct || 0)) / 1200
            );
            return sum + monthly * Math.max(1, Number(plan.duration_months || 0));
          }, 0)
          .toFixed(2)
      ),
    [activePlans]
  );

  const vipTier =
    portfolioMetrics.activePrincipal >= 5000
      ? 3
      : portfolioMetrics.activePrincipal >= 500
        ? 2
        : 1;
  const sevenDayPct =
    portfolioMetrics.activePrincipal > 0
      ? Number(((last7Total / portfolioMetrics.activePrincipal) * 100).toFixed(2))
      : 0;
  const dailyProgress =
    portfolioMetrics.dailyRateTotal > 0
      ? Math.min(100, Math.max(0, (todayProfit / portfolioMetrics.dailyRateTotal) * 100))
      : 0;
  const monthlyProgress =
    portfolioMetrics.monthlyRateTotal > 0
      ? Math.min(100, Math.max(0, (last30Total / portfolioMetrics.monthlyRateTotal) * 100))
      : 0;

  const nextCreditLabel = useMemo(() => {
    const now = new Date(nowTick);
    const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0);
    const diffMinutes = Math.max(0, Math.floor((next - nowTick) / 60_000));
    if (diffMinutes <= 0) return 'Now';
    const hours = Math.floor(diffMinutes / 60);
    const minutes = diffMinutes % 60;
    return `in ${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`;
  }, [nowTick]);

  const filteredDailyLogs = useMemo(() => {
    if (profitRange === 'ALL') return groupedDailyLogs;
    const days = profitRange === '7D' ? 7 : 30;
    const cutoff = new Date();
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - (days - 1));
    return groupedDailyLogs.filter((grp) => grp.dateObj >= cutoff);
  }, [groupedDailyLogs, profitRange]);

  const filteredPositions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return positions.filter((p) => {
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (q) {
        const matchesId = p.id.toLowerCase().includes(q);
        const matchesPkg = p.package_code.toLowerCase().includes(q);
        if (!matchesId && !matchesPkg) return false;
      }
      return true;
    });
  }, [positions, statusFilter, searchQuery]);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      await apiFetch('/api/staking/subscribe', {
        method: 'POST',
        body: JSON.stringify({ package_code: selectedPkg, amount: principalNum }),
      });
      setNotice({
        type: 'ok',
        text: `Subscribed $${formatUsd(principalNum)} USDT into ${selectedPkg} (${activePkg.roi}% APR) vault. Daily profits accrue to Profit Balance every 24h and unlock monthly.`,
      });
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Stake subscription failed.' });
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
        text: `Withdrew +$${formatUsd(res.totalCredited)} unlocked profit across ${res.vaultsProcessed} vault(s) to ${destLabel}. Locked daily profits stay accruing in Profit Balance.`,
      });
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'No unlocked monthly profit available yet.' });
    } finally {
      setClaimingAll(false);
    }
  };

  // Emergency Exit-এর প্রথম ধাপ: লাল warning popup দেখানো হয়; confirm করলেই আসল modal খোলে।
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
      setNotice({ type: 'err', text: err.message || 'Unable to load the Emergency Exit preview.' });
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
              'Emergency Exit request submitted. Your refund will be processed after admin approval.',
      });
      setEmergencyTarget(null);
      setExitPreview(null);
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      const settlement = (err as any)?.payload?.settlement as StakingExitSettlement | undefined;
      if (settlement) setExitPreview({ settlement });
      setNotice({ type: 'err', text: err.message || 'Unable to submit the Emergency Exit request.' });
      await Promise.all([loadPositions(), onRefresh()]);
    } finally {
      setEmergencyBusy(false);
    }
  };

  const handleMoveClaimableToMain = async () => {
    setNotice(null);
    setMovingClaimable(true);
    try {
      const res = await apiFetch<{ claimedAmount: number }>('/api/wallet/claim', { method: 'POST' });
      setNotice({
        type: 'ok',
        text: `Moved $${formatUsd(res.claimedAmount)} USDT from Claimable Wallet to Main Balance.`,
      });
      await onRefresh();
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Unable to move claimable funds.' });
    } finally {
      setMovingClaimable(false);
    }
  };

  const modalSettlement: StakingExitSettlement =
    exitPreview?.settlement ??
    (() => {
      const principal = Number(emergencyTarget?.principal_amount || 0);
      const withdrawn = Number(emergencyTarget?.total_profit_withdrawn || 0);
      const penalty = Number((principal * EXIT_PENALTY_RATE).toFixed(2));
      const afterPenalty = Number((principal - penalty).toFixed(2));
      const finalRefund = Number((afterPenalty - withdrawn).toFixed(2));
      return {
        principal,
        penaltyRate: EXIT_PENALTY_RATE,
        penaltyAmount: penalty,
        balanceAfterPenalty: afterPenalty,
        totalProfitWithdrawn: withdrawn,
        finalRefund,
        lockInMonths: Number(emergencyTarget?.min_lockin_months || 0),
        lockInComplete: Boolean(emergencyTarget?.lockin_complete),
        lockInEndsAt: emergencyTarget?.lockin_end_at || null,
        eligibility:
          emergencyTarget?.exit_eligibility ??
          (!emergencyTarget?.lockin_complete ? 'LOCKIN_BLOCKED' : finalRefund < 0 ? 'NEGATIVE' : finalRefund === 0 ? 'ZERO' : 'ELIGIBLE'),
        message: emergencyTarget?.exit_message || '',
      } as StakingExitSettlement;
    })();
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

  return (
    <div className="space-y-4 bg-black text-[#e2e2ea]">
      {/* Compact Stake overview */}
      <section className="hidden">
        <MCard highlighted className="!p-3">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[13px] font-medium text-[#94a3b8]">Active Stake Balance</span>
            <span className="shrink-0 rounded-md border border-[#F0B90B]/25 bg-[#F0B90B]/10 px-2 py-1 text-[10px] font-semibold text-[#F0B90B]">
              Up to {Math.max(...PACKAGES.map((p) => p.roi))}% APR
            </span>
          </div>

          <div className="mt-1 font-mono-tabular text-2xl font-bold leading-none tracking-tight text-[#f8fafc]">
            ${formatUsd(portfolioMetrics.activePrincipal)}
            <span className="ml-1.5 text-sm font-semibold text-[#94a3b8]">USDT</span>
          </div>

          <div className="mt-1 text-xs text-[#94a3b8]">
            {portfolioMetrics.activeCount} active vault{portfolioMetrics.activeCount === 1 ? '' : 's'}
            <span className="mx-1.5 text-[#64748b]">·</span>
            Profit Balance:{' '}
            <span className="font-mono-tabular font-semibold text-[#3fe397]">
              ${formatUsd(portfolioMetrics.totalProfitBalance)} USDT
            </span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#1f1f1f] pt-2">
            <div>
              <div className="text-[10px] text-[#94a3b8]">Locked</div>
              <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-[#f0b90b]">
                ${formatUsd(portfolioMetrics.lockedDailyProfit)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#94a3b8]">Unlocked</div>
              <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-[#3fe397]">
                ${formatUsd(portfolioMetrics.unlockedProfit)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[#94a3b8]">Est. monthly</div>
              <div className="mt-0.5 font-mono-tabular text-xs font-semibold text-[#3fe397]">
                +${formatUsd(portfolioMetrics.monthlyRateTotal)}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
            onClick={handleClaimAllUnlocked}
            className={`mt-3 flex min-h-[40px] w-full items-center justify-center rounded-md px-3 text-[13px] font-bold transition-colors ${
              portfolioMetrics.unlockedProfit > 0
                ? 'bg-[#00C77E] text-white hover:bg-[#00A96B]'
                : 'border border-[#262626] bg-[#111111] text-[#94a3b8]'
            }`}
          >
            {claimingAll
              ? 'Withdrawing monthly profit…'
              : portfolioMetrics.unlockedProfit > 0
                ? `Withdraw Profit · $${formatUsd(portfolioMetrics.unlockedProfit)}`
                : portfolioMetrics.soonestUnlockDays > 0
                  ? `Unlocks in ${portfolioMetrics.soonestUnlockDays}d`
                  : 'Unlocks every 30 days'}
          </button>
        </MCard>
      </section>

      {/* Desktop Investment Plans Header & Live Summary Pills (>= 1024px) */}
      <section className="hidden lg:block pb-2 text-[#E2E2EA]">
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#0a0a0a] border border-[#262626] mb-3">
              <span className="w-2 h-2 rounded-full bg-[#3FE397]" />
              <span className="text-[11px] font-medium text-[#D3C5AC]">Fixed-Yield USDT Vaults</span>
            </div>
            <h1 className="text-[28px] leading-[34px] font-bold tracking-tight text-[#E2E2EA]">
              Investment Plans
            </h1>
            <p className="mt-1.5 text-sm text-[#9B8F79] max-w-2xl">
              Fixed-yield USDT vaults with daily profit accruals, 30-day unlocks, and 100% principal protection.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#0a0a0a] border border-[#262626]">
              <Wallet className="w-4 h-4 text-[#F0B90B] shrink-0" />
              <div>
                <div className="text-[11px] text-[#9B8F79]">Active Staked</div>
                <div className="text-sm font-bold text-[#E2E2EA] font-mono-tabular">
                  ${formatUsd(portfolioMetrics.activePrincipal)}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#0a0a0a] border border-[#262626]">
              <TrendingUp className="w-4 h-4 text-[#3FE397] shrink-0" />
              <div>
                <div className="text-[11px] text-[#9B8F79]">Profit Balance</div>
                <div className="text-sm font-bold text-[#3FE397] font-mono-tabular">
                  +${formatUsd(portfolioMetrics.totalProfitBalance)}
                </div>
              </div>
            </div>

            {user.claimable_balance > 0 && (
              <div className="flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#F0B90B]/10 border border-[#F0B90B]/30">
                <div>
                  <div className="text-[11px] text-[#D3C5AC]">Claimable</div>
                  <div className="text-sm font-bold text-[#F0B90B] font-mono-tabular">
                    ${formatUsd(user.claimable_balance)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleMoveClaimableToMain}
                  disabled={movingClaimable}
                  className="rounded-lg bg-[#F0B90B] px-2.5 py-1 text-[11px] font-bold text-[#111319] hover:bg-[#FFD87F] disabled:opacity-60"
                >
                  {movingClaimable ? 'Moving…' : 'Move'}
                </button>
              </div>
            )}

            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#0a0a0a] border border-[#262626]">
              <ShieldAlert className="w-4 h-4 text-[#3FE397] shrink-0" />
              <div>
                <div className="text-[11px] text-[#9B8F79]">Principal Protection</div>
                <div className="text-sm font-bold text-[#3FE397]">100% Protected</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Error popup (project-wide): wrong message উপরে banner নয়, popup box-এ */}
      <ErrorPopupModal
        open={notice?.type === 'err'}
        message={notice?.text || ''}
        onClose={() => setNotice(null)}
      />
      {notice && notice.type === 'ok' && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
              : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b]'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile investment page (< 1024px) */}
      <div className="lg:hidden space-y-4">
        {/* Welcome + tier */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[12px] leading-[16px] text-[#a9a49a]">Welcome Back!</p>
            <h1 className="mt-0.5 truncate font-display text-[22px] leading-[28px] font-bold tracking-tight text-[#f2f3f7]">
              {user.full_name || 'Investor'}
            </h1>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#262626] bg-black px-2.5 py-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#3fe397] animate-pulse" />
            <span className="text-[11px] leading-[14px] font-semibold text-[#3fe397]">VIP Tier {vipTier}</span>
          </span>
        </div>

        {/* 4-tab switcher */}
        <div
          className="no-scrollbar flex items-center gap-0.5 overflow-x-auto rounded-xl border border-[#262626] bg-black p-1"
          role="tablist"
          aria-label="Investment Plan Views"
        >
          {(
            [
              { key: 'OVERVIEW', label: 'Overview', icon: 'grid_view', ledger: null },
              { key: 'NEW_PLAN', label: 'Open Plan', icon: 'add_circle', ledger: null },
              { key: 'ACTIVE_PLAN', label: 'Active Plan', icon: 'savings', ledger: 'POSITIONS' },
              { key: 'DAILY_PROFIT', label: 'Daily Profit', icon: 'bolt', ledger: 'DAILY_LOGS' },
            ] as const
          ).map((tab) => {
            const active = mobileSection === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setMobileSection(tab.key);
                  if (tab.ledger) setLedgerTab(tab.ledger);
                }}
                className={`flex min-w-fit flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 py-2.5 text-[12px] leading-[16px] font-semibold transition-all ${
                  active
                    ? 'bg-[#f0b90b] text-[#111319] shadow-sm'
                    : 'text-[#d3c5ac] hover:text-[#f2f3f7]'
                }`}
              >
                <span aria-hidden="true" className="material-symbols-outlined shrink-0 text-[14px]">
                  {tab.icon}
                </span>
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Overview */}
        {mobileSection === 'OVERVIEW' && (
          <div className="space-y-4">
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-[18px] leading-[24px] font-semibold text-[#f2f3f7]">
                  Investment Summary
                </h2>
                <span className="text-[11px] leading-[14px] font-semibold text-[#3fe397]">Live Sync</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {[
                  {
                    label: 'Total Investment',
                    value: `$${formatUsd(portfolioMetrics.activePrincipal)}`,
                    icon: 'account_balance',
                    tone: 'text-[#f0b90b]',
                    valueTone: 'text-[#f2f3f7]',
                  },
                  {
                    label: 'Total Earned Profit',
                    value: `+$${formatUsd(totalProfitAllTime)}`,
                    icon: 'payments',
                    tone: 'text-[#3fe397]',
                    valueTone: 'text-[#3fe397]',
                  },
                  {
                    label: "Today's Profit",
                    value: `+$${formatUsd(todayProfit)}`,
                    icon: 'bolt',
                    tone: 'text-[#3fe397]',
                    valueTone: 'text-[#3fe397]',
                  },
                  {
                    label: 'Total Withdrawn',
                    value: `$${formatUsd(portfolioMetrics.totalProfitPaid)}`,
                    icon: 'outbox',
                    tone: 'text-[#a9a49a]',
                    valueTone: 'text-[#f2f3f7]',
                  },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="rounded-xl border border-[#262626] bg-black p-3.5"
                  >
                    <div className="flex items-center gap-1.5 text-[#a9a49a]">
                      <span className={`material-symbols-outlined text-[16px] ${card.tone}`}>{card.icon}</span>
                      <span className="text-[11px] leading-[14px]">{card.label}</span>
                    </div>
                    <p className={`mt-1.5 font-display text-[18px] leading-[24px] font-bold tabular-nums ${card.valueTone}`}>
                      {card.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl border border-[#262626] bg-black p-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#262626] bg-[#171717] text-[#f0b90b]">
                    <span className="material-symbols-outlined text-[18px]">savings</span>
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] leading-[14px] text-[#a9a49a]">Available Balance</p>
                    <p className="font-display text-[16px] leading-[22px] font-semibold tabular-nums text-[#f2f3f7]">
                      ${formatUsd(user.main_balance)}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full border border-[#262626] bg-[#171717] px-2.5 py-1 text-[11px] leading-[14px] font-semibold text-[#f0b90b]">
                  Ready
                </span>
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-display text-[18px] leading-[24px] font-semibold text-[#f2f3f7]">
                Profit &amp; Earnings
              </h2>
              <div className="space-y-4 rounded-xl border border-[#262626] bg-black p-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] leading-[14px] text-[#a9a49a]">7-Day Yield Performance</p>
                    <p className="font-display text-[24px] leading-[30px] font-bold tabular-nums text-[#3fe397]">
                      +${formatUsd(last7Total)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[#3fe397]/15 px-3 py-1.5 text-[12px] leading-[16px] font-bold tabular-nums text-[#3fe397]">
                    +{sevenDayPct.toFixed(2)}%
                  </span>
                </div>

                <div className="relative pt-1">
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 top-1 flex flex-col justify-between">
                    <span className="border-t border-dashed border-[#262626]" />
                    <span className="border-t border-dashed border-[#262626]" />
                  </div>
                  <div className="relative flex h-32 w-full items-end gap-1.5">
                    {yieldSeries.map((day, idx) => {
                      const barHeight =
                        maxYieldBar > 0 ? Math.max(8, Math.round((day.total / maxYieldBar) * 96)) : 8;
                      const isLast = idx === yieldSeries.length - 1;
                      return (
                        <div
                          key={`overview-bar-${day.key}`}
                          className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                          title={`${day.dateLabel} · +$${formatDailyRate(day.total)}`}
                        >
                          {day.total > 0 && (
                            <span
                              className={
                                isLast
                                  ? 'whitespace-nowrap rounded-md bg-[#f0b90b] px-1.5 py-0.5 text-[10px] leading-[14px] font-bold tabular-nums text-[#111319]'
                                  : 'whitespace-nowrap text-[10px] leading-[14px] font-bold tabular-nums text-[#3fe397]'
                              }
                            >
                              +${formatDailyRate(day.total)}
                            </span>
                          )}
                          <div
                            className={`w-[70%] rounded-t-md transition-all ${
                              isLast
                                ? 'bg-[#f0b90b] shadow-[0_0_12px_rgba(240,185,11,0.35)]'
                                : day.total > 0
                                  ? 'bg-[#3fe397]/75'
                                  : 'bg-[#171717]'
                            }`}
                            style={{ height: `${barHeight}px` }}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-1.5 px-0.5 text-center text-[10px] leading-[14px] tabular-nums text-[#a9a49a]">
                  {yieldSeries.map((day, idx) => (
                    <span
                      key={`overview-date-${day.key}`}
                      className={idx === yieldSeries.length - 1 ? 'font-semibold text-[#f2f3f7]' : undefined}
                    >
                      {idx === yieldSeries.length - 1 ? 'Today' : day.dateLabel}
                    </span>
                  ))}
                </div>

                <div className="space-y-3 pt-1">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[12px] leading-[16px]">
                      <span className="text-[#a9a49a]">Daily Profit</span>
                      <span className="font-display text-[15px] font-semibold tabular-nums text-[#3fe397]">
                        +${formatDailyRate(portfolioMetrics.dailyRateTotal)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#171717]">
                      <div
                        className="h-full rounded-full bg-[#3fe397] transition-[width] duration-500"
                        style={{ width: `${dailyProgress}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between text-[12px] leading-[16px]">
                      <span className="text-[#a9a49a]">Monthly Profit</span>
                      <span className="font-display text-[15px] font-semibold tabular-nums text-[#f2f3f7]">
                        +${formatUsd(portfolioMetrics.monthlyRateTotal)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#171717]">
                      <div
                        className="h-full rounded-full bg-[#f0b90b] transition-[width] duration-500"
                        style={{ width: `${monthlyProgress}%` }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <div className="rounded-lg border border-[#262626] bg-[#0a0a0a] p-2.5">
                      <p className="text-[11px] leading-[14px] text-[#a9a49a]">Total Profit</p>
                      <p className="font-display text-[15px] leading-[20px] font-semibold tabular-nums text-[#3fe397]">
                        +${formatUsd(totalProfitAllTime)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-[#262626] bg-[#0a0a0a] p-2.5">
                      <p className="text-[11px] leading-[14px] text-[#a9a49a]">Maturity Profit</p>
                      <p className="font-display text-[15px] leading-[20px] font-semibold tabular-nums text-[#f2f3f7]">
                        +${formatUsd(projectedMaturityProfit)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Open Plan */}
        {mobileSection === 'NEW_PLAN' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (principalNum < activePkg.minUsd) return;
              setNotice(null);
              setInvestmentReviewOpen(true);
            }}
            className="space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-[18px] leading-[24px] font-semibold text-[#f2f3f7]">
                  Open New Plan
                </h2>
                <p className="text-[11px] leading-[14px] text-[#a9a49a]">Lock USDT and earn profit daily</p>
              </div>
              <span className="shrink-0 text-[11px] leading-[14px] font-semibold text-[#f0b90b]">
                4 Tiers Available
              </span>
            </div>

            <div className="space-y-4 rounded-xl border border-[#262626] bg-black p-4">
              <div>
                <p className="mb-2 text-[12px] leading-[16px] font-medium text-[#a9a49a]">
                  Select Plan Duration
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {PACKAGES.map((pkg) => {
                    const active = pkg.code === selectedPkg;
                    return (
                      <button
                        key={pkg.code}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedPkg(pkg.code)}
                        className={`rounded-lg border p-3 text-left transition-all active:scale-95 ${
                          active
                            ? 'border-[#f0b90b] bg-[#f0b90b]/20'
                            : 'border-[#262626] bg-[#0a0a0a] hover:bg-[#262626]'
                        }`}
                      >
                        <p className="font-display text-[16px] leading-[20px] font-semibold text-[#f2f3f7]">
                          {pkg.months}M
                        </p>
                        <p className="mt-0.5 text-[11px] leading-[14px] font-semibold tabular-nums text-[#3fe397]">
                          {pkg.roi}% APY
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="stake-mobile-amount"
                  className="mb-1 block text-[12px] leading-[16px] font-medium text-[#a9a49a]"
                >
                  Investment Amount (USD)
                </label>
                <div className="relative flex h-14 items-center rounded-lg border border-[#262626] bg-black transition-colors focus-within:border-[#f0b90b]">
                  <span className="pl-3 text-[15px] font-semibold text-[#a9a49a]">$</span>
                  <input
                    id="stake-mobile-amount"
                    aria-label="Investment amount in USDT"
                    type="number"
                    min={activePkg.minUsd}
                    step="any"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full border-0 bg-transparent px-1.5 py-2.5 text-[16px] leading-[22px] font-semibold font-mono-tabular tabular-nums text-[#f2f3f7] placeholder:text-[#6c6a63] focus:outline-none focus:ring-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <span className="pr-3 text-[11px] font-semibold text-[#a9a49a]">USDT</span>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px] leading-[14px] text-[#a9a49a]">
                    Available: ${formatUsd(user.main_balance)} · Min ${activePkg.minUsd}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAmount(String(maxStakeAmount))}
                    className="text-[11px] leading-[14px] font-semibold text-[#f0b90b] active:scale-95"
                  >
                    MAX
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {[100, 500, 1000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmount(String(preset))}
                      className={`h-8 rounded-full border text-[11px] leading-[14px] font-medium transition-all active:scale-95 ${
                        Number(amount) === preset
                          ? 'border-[#f0b90b] bg-[#f0b90b]/15 text-[#f0b90b]'
                          : 'border-[#262626] bg-[#0a0a0a] text-[#d3c5ac] hover:text-[#f2f3f7]'
                      }`}
                    >
                      ${preset.toLocaleString()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-[#262626] bg-[#0a0a0a] p-3">
                <div className="flex items-center justify-between text-[12px] leading-[16px]">
                  <span className="text-[#a9a49a]">Estimated Daily Profit</span>
                  <span className="font-semibold tabular-nums text-[#3fe397]">
                    +${formatDailyRate(dailyPayout)} / day
                  </span>
                </div>
                <div className="flex items-center justify-between text-[12px] leading-[16px]">
                  <span className="text-[#a9a49a]">Monthly Profit</span>
                  <span className="font-semibold tabular-nums text-[#3fe397]">
                    +${formatUsd(monthlyPayout)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[#262626] pt-2 text-[12px] leading-[16px]">
                  <span className="text-[#a9a49a]">Total Return at Maturity</span>
                  <span className="font-semibold tabular-nums text-[#f2f3f7]">
                    ${formatUsd(maturityTotal)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || principalNum < activePkg.minUsd}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#f0b90b] text-[14px] leading-[20px] font-semibold text-[#111319] shadow-md transition-all hover:brightness-105 disabled:opacity-50 active:scale-95"
              >
                <span>{busy ? 'Opening Plan...' : 'Open Plan Now'}</span>
                {!busy && <span className="material-symbols-outlined text-[18px]">arrow_forward</span>}
              </button>
            </div>

            <p className="flex items-center justify-center gap-1.5 text-[11px] leading-[14px] text-[#a9a49a]">
              <span className="material-symbols-outlined text-[14px] text-[#3fe397]">verified_user</span>
              Profit accrues daily · Withdrawals unlock every 30 days
            </p>
          </form>
        )}

        {/* Active Plan */}
        {mobileSection === 'ACTIVE_PLAN' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-[18px] leading-[24px] font-semibold text-[#f2f3f7]">
                  Active Plans
                </h2>
                <p className="text-[11px] leading-[14px] text-[#a9a49a]">
                  ${formatUsd(portfolioMetrics.activePrincipal)} invested
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#3fe397]/15 px-2.5 py-1 text-[11px] leading-[14px] font-semibold text-[#3fe397]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#3fe397]" />
                {activePlans.length} Active
              </span>
            </div>

            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
              {(
                [
                  { key: 'ACTIVE', label: 'Active Plans' },
                  { key: 'MATURITY', label: 'Maturity' },
                  { key: 'COMPLETED', label: 'Completed' },
                ] as const
              ).map((filter) => {
                const active = mobilePlanFilter === filter.key;
                return (
                  <button
                    key={filter.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMobilePlanFilter(filter.key)}
                    className={`h-8 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[11px] leading-[14px] font-semibold transition-all active:scale-95 ${
                      active
                        ? 'bg-[#f0b90b] text-[#111319]'
                        : 'border border-[#262626] bg-black text-[#d3c5ac] hover:text-[#f2f3f7]'
                    }`}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>

            {mobilePlanList.length === 0 ? (
              <div className="space-y-3 rounded-xl border border-[#262626] bg-black p-6 text-center">
                <span className="material-symbols-outlined text-[32px] text-[#a9a49a]">savings</span>
                <div>
                  <p className="text-[14px] leading-[20px] font-semibold text-[#f2f3f7]">
                    {mobilePlanFilter === 'COMPLETED'
                      ? 'No completed plans yet'
                      : mobilePlanFilter === 'MATURITY'
                        ? 'No plans maturing soon'
                        : 'No active plans yet'}
                  </p>
                  <p className="mt-1 text-[12px] leading-[16px] text-[#a9a49a]">
                    {mobilePlanFilter === 'COMPLETED'
                      ? 'Matured and early-exited vaults will appear here.'
                      : mobilePlanFilter === 'MATURITY'
                        ? 'Vaults with one month or less remaining show up here.'
                        : 'Start an investment plan to earn daily profits automatically.'}
                  </p>
                </div>
                {mobilePlanFilter !== 'COMPLETED' && (
                  <button
                    type="button"
                    onClick={() => setMobileSection('NEW_PLAN')}
                    className="h-10 w-full rounded-full bg-[#f0b90b] text-[12px] font-bold text-[#111319] transition-all active:scale-95"
                  >
                    Open a Plan
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {mobilePlanList.map((pos) => {
                  const isActive = pos.status === 'ACTIVE';
                  const isCompleted = pos.status === 'MATURED' || pos.status === 'COMPLETED';
                  const isExited =
                    pos.status === 'EMERGENCY_WITHDRAWN' ||
                    pos.status === 'EXIT_SETTLED' ||
                    pos.status === 'EXIT_REJECTED';
                  const isExitPending = pos.status === 'EXIT_REQUESTED';
                  const startMs = new Date(pos.created_at).getTime();
                  const maturityMs = Number.isNaN(startMs)
                    ? NaN
                    : new Date(
                        new Date(startMs).setMonth(new Date(startMs).getMonth() + Math.max(1, pos.duration_months))
                      ).getTime();
                  const elapsedPct =
                    Number.isNaN(startMs) || Number.isNaN(maturityMs) || maturityMs <= startMs
                      ? 0
                      : Math.min(
                          100,
                          Math.max(0, Math.round(((Date.now() - startMs) / (maturityMs - startMs)) * 100))
                        );
                  const pctComplete = isCompleted ? 100 : elapsedPct;
                  const profitEarned = Number(
                    (Number(pos.total_profit_paid || 0) + Number(pos.accrued_profit || 0)).toFixed(2)
                  );
                  const claimableAmt = Number(pos.claimable_profit || 0);
                  const daysLeft = Number(pos.days_until_next_payout || 0);
                  const maturityDate = new Date(pos.created_at);
                  maturityDate.setMonth(maturityDate.getMonth() + pos.duration_months);
                  const maturityLabel = Number.isNaN(maturityDate.getTime())
                    ? '—'
                    : maturityDate.toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      });
                  const vaultName =
                    pos.duration_months >= 24
                      ? 'Wealth Vault'
                      : pos.duration_months <= 6
                        ? 'Starter Vault'
                        : 'Growth Vault';
                  const isBusyClaim = claimingId === pos.id;

                  return (
                    <article
                      key={`mob-active-${pos.id}`}
                      className="space-y-3 rounded-xl border border-[#262626] bg-black p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-[16px] leading-[22px] font-semibold text-[#f2f3f7]">
                            {pos.duration_months}-Month {vaultName}
                          </h3>
                          <p className="mt-0.5 truncate font-mono-tabular text-[10px] leading-[14px] tabular-nums text-[#a9a49a]">
                            ID: #{pos.id.slice(0, 8).toUpperCase()}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] leading-[14px] font-medium ${
                            isActive
                              ? 'bg-[#3fe397]/15 text-[#3fe397]'
                              : isExitPending
                                ? 'bg-[#f0b90b]/15 text-[#f0b90b]'
                                : isCompleted
                                  ? 'bg-[#3fe397]/15 text-[#3fe397]'
                                  : 'bg-[#ff3b3b]/15 text-[#ff3b3b]'
                          }`}
                        >
                          {isActive ? 'Active' : isExitPending ? 'Exit Pending' : isCompleted ? 'Matured' : 'Exited'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 border-y border-[#262626] py-3 text-[12px] leading-[16px]">
                        <div>
                          <p className="text-[#a9a49a]">Investment Amount</p>
                          <p className="mt-0.5 font-display text-[15px] font-semibold tabular-nums text-[#f2f3f7]">
                            ${formatUsd(pos.principal_amount)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#a9a49a]">Profit Earned</p>
                          <p className="mt-0.5 font-display text-[15px] font-semibold tabular-nums text-[#3fe397]">
                            +${formatUsd(profitEarned)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#a9a49a]">Monthly Profit</p>
                          <p className="mt-0.5 font-display text-[14px] font-semibold tabular-nums text-[#3fe397]">
                            +$
                            {formatUsd(
                              Number(
                                pos.monthly_profit ||
                                  (Number(pos.principal_amount || 0) * Number(pos.annual_roi_pct || 0)) / 1200
                              )
                            )}
                          </p>
                        </div>
                        <div>
                          <p className="text-[#a9a49a]">Maturity Date</p>
                          <p className="mt-0.5 text-[13px] font-medium tabular-nums text-[#f2f3f7]">{maturityLabel}</p>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] leading-[14px] text-[#a9a49a]">Term Progress</span>
                          <span className="font-mono-tabular text-[11px] leading-[14px] font-semibold tabular-nums text-[#f0b90b]">
                            {pctComplete}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#171717]">
                          <div
                            className="h-full rounded-full bg-[#f0b90b] transition-[width] duration-500"
                            style={{ width: `${pctComplete}%` }}
                          />
                        </div>
                      </div>

                      {isActive ? (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusyClaim}
                            onClick={() => {
                              if (claimableAmt > 0) {
                                handleClaimMonthlyProfit(pos);
                              } else {
                                setNotice({
                                  type: 'ok',
                                  text:
                                    daysLeft > 0
                                      ? `Your next monthly profit credit unlocks in ${daysLeft} day${
                                          daysLeft === 1 ? '' : 's'
                                        }. Profit is credited to your Profit Wallet on each monthly anniversary.`
                                      : 'No profit is available to withdraw yet. Profit is credited monthly.',
                                });
                              }
                            }}
                            className="h-10 rounded-full bg-[#f0b90b] text-[12px] leading-[16px] font-semibold text-[#111319] transition-all hover:brightness-105 disabled:opacity-50 active:scale-95"
                          >
                            {isBusyClaim ? 'Withdrawing...' : 'Withdraw Profit'}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEmergencyExit(pos)}
                            className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-[#ff3b3b]/40 bg-[#ff3b3b]/10 text-[12px] leading-[16px] font-semibold text-[#ff6b6b] transition-all hover:bg-[#ff3b3b]/20 active:scale-95"
                          >
                            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                              warning
                            </span>
                            Emergency Exit
                          </button>
                        </div>
                      ) : isExitPending ? (
                        <p className="rounded-lg border border-[#f0b90b]/30 bg-[#f0b90b]/10 px-3 py-2.5 text-[11px] leading-[15px] text-[#f0b90b]">
                          Emergency Exit request pending admin approval. Your settlement will be credited after review.
                        </p>
                      ) : (
                        <p className="pt-1 text-[11px] leading-[14px] text-[#a9a49a]">
                          {isCompleted
                            ? 'Principal returned · Investment matured with no penalty'
                            : isExited
                              ? `Closed via Emergency Exit · Final refund $${formatUsd(Number(pos.exit_final_refund || 0))}`
                              : 'Principal returned after early exit'}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {mobilePlanFilter !== 'COMPLETED' && (
              <button
                type="button"
                onClick={() => setMobileSection('NEW_PLAN')}
                className="flex h-11 w-full items-center justify-center rounded-full border border-[#262626] bg-black text-[13px] font-semibold text-[#f2f3f7] transition-all active:scale-95"
              >
                + Start New Plan
              </button>
            )}
          </div>
        )}

        {/* Daily Profit */}
        {mobileSection === 'DAILY_PROFIT' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-[18px] leading-[24px] font-semibold text-[#f2f3f7]">
                  Daily Profit
                </h2>
                <p className="text-[11px] leading-[14px] text-[#a9a49a]">Credited automatically every day</p>
              </div>
              <span className="shrink-0 rounded-full bg-[#3fe397]/15 px-2.5 py-1 text-[11px] leading-[14px] font-semibold text-[#3fe397]">
                Auto-Credit
              </span>
            </div>

            <section className="space-y-4 rounded-xl border border-[#262626] bg-black p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] leading-[14px] text-[#a9a49a]">Today&apos;s Earned Profit</p>
                  <p className="font-display text-[28px] leading-[34px] font-bold tabular-nums text-[#3fe397]">
                    +${formatDailyRate(todayProfit)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] leading-[14px] text-[#a9a49a]">Available to Withdraw</p>
                  <p className="font-display text-[16px] leading-[22px] font-semibold tabular-nums text-[#f2f3f7]">
                    ${formatUsd(portfolioMetrics.unlockedProfit)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-[#262626] pt-3">
                <div className="rounded-lg bg-[#0a0a0a] p-2.5">
                  <p className="text-[10px] leading-[14px] text-[#a9a49a]">7D Profit</p>
                  <p className="mt-0.5 font-mono-tabular text-[13px] leading-[18px] font-bold tabular-nums text-[#3fe397]">
                    +${formatUsd(last7Total)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#0a0a0a] p-2.5">
                  <p className="text-[10px] leading-[14px] text-[#a9a49a]">30D Profit</p>
                  <p className="mt-0.5 font-mono-tabular text-[13px] leading-[18px] font-bold tabular-nums text-[#3fe397]">
                    +${formatUsd(last30Total)}
                  </p>
                </div>
                <div className="rounded-lg bg-[#0a0a0a] p-2.5">
                  <p className="text-[10px] leading-[14px] text-[#a9a49a]">Next Credit</p>
                  <p className="mt-0.5 font-mono-tabular text-[12px] leading-[18px] font-semibold tabular-nums text-[#f2f3f7]">
                    {nextCreditLabel}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
                onClick={() => setWithdrawProfitSheetOpen(true)}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#f0b90b] text-[13px] leading-[18px] font-bold text-[#111319] shadow-md transition-all hover:brightness-105 disabled:opacity-50 active:scale-95"
              >
                <span className="material-symbols-outlined text-[18px]">account_balance_wallet</span>
                <span>
                  {claimingAll
                    ? 'Withdrawing...'
                    : portfolioMetrics.unlockedProfit > 0
                      ? `Withdraw Profit (+$${formatUsd(portfolioMetrics.unlockedProfit)})`
                      : portfolioMetrics.soonestUnlockDays > 0
                        ? `Unlocks in ${portfolioMetrics.soonestUnlockDays} day${
                            portfolioMetrics.soonestUnlockDays === 1 ? '' : 's'
                          }`
                        : 'Withdraw Profit'}
                </span>
              </button>
            </section>

            <section className="space-y-4 rounded-xl border border-[#262626] bg-black p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-display text-[17px] leading-[24px] font-bold text-[#f2f3f7]">
                    7-Day Profit Trend
                  </h2>
                  <p className="mt-1 text-[12px] leading-[16px] text-[#d3c5ac]">
                    Daily profit progression • Avg +${formatDailyRate(avgDailyProfit)}/day
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center rounded-full bg-[#3fe397]/15 px-3 py-1.5 text-[12px] leading-[16px] font-bold tabular-nums text-[#3fe397]">
                  +${formatUsd(last7Total)}
                </span>
              </div>

              <div className="relative pt-3">
                <div className="pointer-events-none absolute inset-x-0 bottom-0 top-3 flex flex-col justify-between">
                  <span className="border-t border-dashed border-[#262626]" />
                  <span className="border-t border-dashed border-[#262626]" />
                </div>
                <div className="relative flex h-32 items-end gap-1.5">
                  {yieldSeries.map((day, idx) => {
                    const isLast = idx === yieldSeries.length - 1;
                    const barHeight =
                      maxYieldBar > 0 ? Math.max(8, Math.round((day.total / maxYieldBar) * 96)) : 8;
                    return (
                      <div
                        key={day.key}
                        className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                        title={`${day.dateLabel} · +$${formatDailyRate(day.total)}`}
                      >
                        {day.total > 0 && (
                          <span
                            className={
                              isLast
                                ? 'whitespace-nowrap rounded-md bg-[#f0b90b] px-1.5 py-0.5 text-[10px] leading-[14px] font-bold tabular-nums text-[#111319]'
                                : 'whitespace-nowrap text-[10px] leading-[14px] font-bold tabular-nums text-[#3fe397]'
                            }
                          >
                            +${formatDailyRate(day.total)}
                          </span>
                        )}
                        <div
                          className={`w-[70%] rounded-t-md transition-all ${
                            isLast
                              ? 'bg-[#f0b90b] shadow-[0_0_12px_rgba(240,185,11,0.35)]'
                              : day.total > 0
                                ? 'bg-[#3fe397]/75'
                                : 'bg-[#171717]'
                          }`}
                          style={{ height: `${barHeight}px` }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1.5 px-0.5 text-center text-[10px] leading-[14px] tabular-nums text-[#a9a49a]">
                {yieldSeries.map((day, idx) => (
                  <span
                    key={`date-${day.key}`}
                    className={idx === yieldSeries.length - 1 ? 'font-semibold text-[#f2f3f7]' : undefined}
                  >
                    {idx === yieldSeries.length - 1 ? 'Today' : day.dateLabel}
                  </span>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <div className="flex items-baseline justify-between px-1">
                <h2 className="font-display text-[16px] leading-[22px] font-semibold text-[#f2f3f7]">
                  Plan-wise Daily Breakdown
                </h2>
                <span className="text-[11px] leading-[14px] text-[#a9a49a]">
                  {activePlans.length} Active Plan{activePlans.length === 1 ? '' : 's'}
                </span>
              </div>

              {activePlans.length === 0 ? (
                <div className="space-y-2 rounded-xl border border-[#262626] bg-black p-5 text-center">
                  <p className="text-[14px] leading-[20px] font-semibold text-[#f2f3f7]">No active plans yet</p>
                  <p className="text-[12px] leading-[16px] text-[#a9a49a]">
                    Start an investment plan to earn daily profits automatically.
                  </p>
                  <button
                    type="button"
                    onClick={() => setMobileSection('NEW_PLAN')}
                    className="mt-1 h-10 w-full rounded-full bg-[#f0b90b] text-[12px] font-bold text-[#111319] transition-all active:scale-95"
                  >
                    Start New Plan
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {activePlans.map((plan) => {
                    const planDaily = Number(
                      plan.daily_profit ??
                        (Number(plan.principal_amount || 0) * (Number(plan.annual_roi_pct || 0) / 100)) / 360
                    );
                    return (
                      <div
                        key={plan.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#262626] bg-black px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="text-[14px] leading-[20px] font-semibold text-[#f2f3f7]">
                            {plan.duration_months} Months Plan
                          </p>
                          <p className="mt-0.5 text-[11px] leading-[14px] text-[#a9a49a]">
                            ${formatUsd(plan.principal_amount)} invested • {Number(plan.annual_roi_pct || 0)}% APY
                          </p>
                        </div>
                        <span className="shrink-0 font-mono-tabular text-[13px] leading-[18px] font-semibold tabular-nums text-[#3fe397]">
                          +${formatDailyRate(planDaily)} / day
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="space-y-3">
              <div className="flex items-baseline justify-between px-1">
                <h2 className="font-display text-[16px] leading-[22px] font-semibold text-[#f2f3f7]">
                  Recent Daily Profits
                </h2>
                <span className="text-[11px] leading-[14px] text-[#a9a49a]">Auto-added every day</span>
              </div>

              <div className="flex items-center gap-2 px-1">
                {(
                  [
                    { key: 'ALL', label: 'All' },
                    { key: '7D', label: '7 Days' },
                    { key: '30D', label: '30 Days' },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    aria-pressed={profitRange === chip.key}
                    onClick={() => setProfitRange(chip.key)}
                    className={`rounded-full px-3 py-1 text-[11px] leading-[14px] font-semibold transition-colors ${
                      profitRange === chip.key
                        ? 'bg-[#f0b90b] text-[#111319]'
                        : 'border border-[#262626] bg-black text-[#d3c5ac] hover:text-[#f2f3f7]'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {filteredDailyLogs.length === 0 ? (
                <div className="space-y-1.5 rounded-xl border border-[#262626] bg-black p-6 text-center">
                  <p className="text-[14px] font-semibold text-[#f2f3f7]">No daily profits yet</p>
                  <p className="text-[12px] text-[#a9a49a]">
                    Daily profits are auto-added every day once your plan is active.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredDailyLogs.slice(0, 30).map((grp, grpIndex) => {
                    const now = new Date();
                    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
                      2,
                      '0'
                    )}-${String(now.getDate()).padStart(2, '0')}`;
                    const yest = new Date(now);
                    yest.setDate(now.getDate() - 1);
                    const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(
                      2,
                      '0'
                    )}-${String(yest.getDate()).padStart(2, '0')}`;
                    const shortDate = grp.dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                    const dayLabel =
                      grp.dayKey === todayKey
                        ? `Today (${shortDate})`
                        : grp.dayKey === yestKey
                          ? `Yesterday (${shortDate})`
                          : shortDate;
                    const planCount = grp.planIds.size;
                    const breakdown = Object.entries(grp.byPkg);

                    return (
                      <div
                        key={grp.dayKey}
                        className="space-y-3 rounded-xl border border-[#262626] bg-black p-4"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#3fe397]/15 text-[#3fe397]">
                              <span className="material-symbols-outlined text-[20px]">trending_up</span>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[14px] leading-[20px] font-semibold text-[#f2f3f7]">{dayLabel}</p>
                              <p className="truncate text-[11px] leading-[14px] text-[#a9a49a]">
                                From {planCount} Plan{planCount === 1 ? '' : 's'} • 00:00 UTC
                              </p>
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="block font-mono-tabular text-[14px] leading-[20px] font-semibold tabular-nums text-[#3fe397]">
                              +${formatDailyRate(grp.total)}
                            </span>
                            <span className="mt-0.5 inline-flex items-center rounded-full bg-[#3fe397]/15 px-2 py-0.5 text-[10px] leading-[14px] font-medium text-[#3fe397]">
                              Credited
                            </span>
                          </div>
                        </div>

                        {grpIndex === 0 && breakdown.length > 0 && (
                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#262626] pt-2 text-[11px] leading-[14px] text-[#a9a49a]">
                            {breakdown.map(([pkgLabel, amt]) => (
                              <span key={`${grp.dayKey}-${pkgLabel}`}>
                                {pkgLabel}:{' '}
                                <span className="font-semibold tabular-nums text-[#3fe397]">
                                  +${formatDailyRate(amt)}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <p className="flex items-center justify-center gap-1.5 pb-1 text-[11px] leading-[14px] text-[#a9a49a]">
              <span className="material-symbols-outlined text-[15px] text-[#3fe397]">verified_user</span>
              Safe &amp; Protected • Profit unlocks every 30 days
            </p>
          </div>
        )}
      </div>

      {/* Desktop 2-Column Workspace (~65% Left / ~35% Right) */}
      <div className="hidden lg:grid grid-cols-12 gap-5 items-stretch">
        {/* Left Column: Plan Selection (2x2) & Investment Calculator (8 cols) */}
        <div className="col-span-8 flex flex-col gap-5">
          {/* 1. Choose Your Investment Plan (2x2 Grid) */}
          <section className="bg-[#0a0a0a] border border-[#262626] rounded-xl p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h2 className="text-lg font-semibold text-[#E2E2EA]">Choose Your Investment Plan</h2>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  Select a lock-up duration to preview daily returns and maturity date.
                </p>
              </div>
              <span className="text-xs font-medium text-[#D3C5AC] bg-[#0d0d0d] px-3 py-1 rounded-full border border-[#262626]">
                USDT Vaults
              </span>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {PACKAGES.map((pkg) => {
                const active = pkg.code === selectedPkg;
                const termProfitPct = Number(((pkg.roi * pkg.months) / 12).toFixed(0));
                const dailyRatePct = (pkg.roi / 360).toFixed(3);
                const badgeMap: Record<typeof pkg.code, string> = {
                  '6M': 'Short Term',
                  '12M': 'Most Popular',
                  '24M': 'High Growth',
                  '36M': 'Max Profit',
                };
                const badge = badgeMap[pkg.code];

                return (
                  <button
                    key={pkg.code}
                    type="button"
                    onClick={() => setSelectedPkg(pkg.code)}
                    className={`text-left p-5 rounded-xl transition-all duration-150 relative group ${
                      active
                        ? 'bg-[#171717] border-2 border-[#F0B90B]'
                        : 'bg-[#0d0d0d] border border-[#262626] hover:border-[#9B8F79]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-base font-semibold text-[#E2E2EA]">{pkg.months} Months Vault</span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          active
                            ? 'bg-[#F0B90B] text-[#111319]'
                            : 'bg-[#171717] text-[#D3C5AC]'
                        }`}
                      >
                        {badge}
                      </span>
                    </div>

                    <div className="flex items-baseline gap-2 mb-3">
                      <span
                        className={`text-[30px] leading-[36px] font-bold font-mono-tabular ${
                          active ? 'text-[#FFD87F]' : 'text-[#3FE397]'
                        }`}
                      >
                        +{termProfitPct}%
                      </span>
                      <span className={`text-sm font-semibold ${active ? 'text-[#FFD87F]' : 'text-[#3FE397]'}`}>
                        Profit ({pkg.roi}% APR)
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs mb-3 pt-2.5 border-t border-[#262626]/70">
                      <div className="text-[#9B8F79]">Min Investment</div>
                      <div className="text-right text-[#E2E2EA] font-medium font-mono-tabular">${pkg.minUsd}+</div>
                      <div className="text-[#9B8F79]">Payout Cycle</div>
                      <div className="text-right text-[#E2E2EA] font-medium">Daily · 30d Unlock</div>
                      <div className="text-[#9B8F79]">Principal</div>
                      <div className="text-right text-[#3FE397] font-medium">100% Protected</div>
                      <div className="text-[#9B8F79]">Early Exit Rule</div>
                      <div className="text-right text-[#E2E2EA] font-medium font-mono-tabular">{penaltyPctLabel} Fee</div>
                    </div>

                    <div className="flex items-center justify-between text-[#9B8F79] text-xs pt-3 border-t border-[#262626]">
                      <span>{badge} • ~{dailyRatePct}% / day</span>
                      {active ? (
                        <CheckCircle2 className="w-4 h-4 text-[#F0B90B]" />
                      ) : (
                        <ArrowUpRight className="w-4 h-4 text-[#9B8F79] group-hover:text-[#E2E2EA]" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Investment Calculator & Amount Card (Compact) */}
          <form
            onSubmit={handleSubscribe}
            className="flex-1 flex flex-col justify-between bg-[#0a0a0a] border border-[#262626] rounded-xl p-4"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="text-base font-semibold text-[#E2E2EA]">Investment Calculator &amp; Amount</h2>
                <div className="flex items-center gap-1.5 text-xs text-[#9B8F79]">
                  <Wallet className="w-3.5 h-3.5 text-[#F0B90B]" />
                  <span>Available:</span>
                  <span className="text-xs font-semibold text-[#E2E2EA] font-mono-tabular">
                    ${formatUsd(user.main_balance)} USDT
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-12 gap-4 items-stretch mb-3.5">
                {/* Left: Investment Calculator */}
                <div className="col-span-5 flex flex-col gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="stake-amount-input"
                        className="text-[11px] font-medium text-[#9B8F79]"
                      >
                        Investment Amount
                      </label>
                      <span className="text-[10px] text-[#9B8F79] font-mono-tabular">
                        Min ${formatUsd(activePkg.minUsd)}
                      </span>
                    </div>
                    <div className="relative flex items-center">
                      <input
                        id="stake-amount-input"
                        aria-label="Investment Amount (USDT)"
                        type="number"
                        min={activePkg.minUsd}
                        step="0.01"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="w-full h-11 pl-3.5 pr-24 rounded-lg bg-[#171717] border border-[#262626] text-[#E2E2EA] text-sm font-semibold font-mono-tabular focus:outline-none focus:border-[#F0B90B] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <div className="absolute right-2.5 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAmount(String(maxStakeAmount))}
                          className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-semibold hover:bg-[#F0B90B]/25 transition-colors"
                        >
                          MAX
                        </button>
                        <span className="text-[11px] font-medium text-[#9B8F79]">USDT</span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-medium text-[#9B8F79] mb-1.5">Quick Amount</div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[100, 500, 1000, 5000].map((preset) => {
                        const isSel = Number(amount) === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setAmount(String(preset))}
                            className={`h-9 rounded-lg border text-xs font-medium transition-colors font-mono-tabular ${
                              isSel
                                ? 'bg-[#171717] border-[#F0B90B] text-[#F0B90B]'
                                : 'bg-[#0d0d0d] border-[#262626] text-[#D3C5AC] hover:border-[#F0B90B] hover:text-[#F0B90B]'
                            }`}
                          >
                            ${preset >= 1000 ? `${preset / 1000}k` : preset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-auto rounded-lg bg-[#0d0d0d] border border-[#262626] px-3 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#9B8F79]">Profit Unlocks</span>
                      <span className="font-semibold text-[#3FE397]">Every 30 days</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-[#9B8F79]">Principal Lock</span>
                      <span className="font-semibold text-[#E2E2EA]">
                        Until {activePkg.months}M maturity
                      </span>
                    </div>
                    <div className="pt-1.5 border-t border-[#262626] text-[10px] text-[#9B8F79]">
                      Capital is returned with the final unlock.
                    </div>
                  </div>
                </div>

                {/* Right: Return Summary */}
                <div className="col-span-7 rounded-lg bg-[#0d0d0d] border border-[#262626] p-3.5 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-4 pb-2.5 border-b border-[#262626]">
                    <div>
                      <div className="text-[11px] text-[#9B8F79]">You Invest</div>
                      <div className="text-lg font-bold text-[#E2E2EA] font-mono-tabular">
                        ${formatUsd(principalNum)}
                      </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-[#F0B90B] shrink-0" />
                    <div className="text-right">
                      <div className="text-[11px] text-[#9B8F79]">Total Return</div>
                      <div className="flex items-baseline justify-end gap-1.5">
                        <span className="text-lg font-bold text-[#E2E2EA] font-mono-tabular">
                          ${formatUsd(maturityTotal)}
                        </span>
                        <span className="text-xs font-semibold text-[#3FE397] font-mono-tabular">
                          (+${formatUsd(totalYield)} Profit)
                        </span>
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#9B8F79] mb-1.5">
                      <span>Principal + Profit</span>
                      <span>{activePkg.months}M term</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-[#171717] overflow-hidden flex gap-0.5">
                      <div
                        className="h-full bg-[#F0B90B]"
                        style={{
                          width: `${maturityTotal > 0 ? (principalNum / maturityTotal) * 100 : 0}%`,
                        }}
                      />
                      <div
                        className="h-full bg-[#3FE397]"
                        style={{
                          width: `${maturityTotal > 0 ? (totalYield / maturityTotal) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-[10px] text-[#9B8F79] font-mono-tabular">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B]" />
                        Principal ${formatUsd(principalNum)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#3FE397]" />
                        Profit ${formatUsd(totalYield)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
                    <div>
                      <div className="text-[10px] text-[#9B8F79]">Selected Plan</div>
                      <div className="text-xs font-semibold text-[#E2E2EA] mt-0.5">
                        {activePkg.months} Months Vault
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#9B8F79]">Maturity Date</div>
                      <div className="text-xs font-semibold text-[#E2E2EA] mt-0.5">
                        {(() => {
                          const d = new Date();
                          d.setMonth(d.getMonth() + activePkg.months);
                          return d.toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          });
                        })()}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#9B8F79]">Daily Profit</div>
                      <div className="text-xs font-semibold text-[#3FE397] font-mono-tabular mt-0.5">
                        +${formatDailyRate(dailyPayout)} / day
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#9B8F79]">Monthly Unlock</div>
                      <div className="text-xs font-semibold text-[#F0B90B] font-mono-tabular mt-0.5">
                        +${formatUsd(monthlyPayout)} / mo
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || principalNum < activePkg.minUsd}
              className="w-full h-10 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold transition-colors flex items-center justify-center gap-2"
            >
              <span>
                {busy ? 'Starting Plan...' : `Start Investment Plan · $${formatUsd(principalNum)} USDT`}
              </span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Right Column: My Active Plans & Daily Profit History (4 cols) */}
        <div className="col-span-4 flex flex-col gap-5">
          {/* 1. My Active Plans */}
          <section className="bg-[#0a0a0a] border border-[#262626] rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-[#E2E2EA]">
                My Active Plans ({activePlans.length})
              </h2>
              <span className="px-2.5 py-0.5 rounded-full bg-[#3FE397]/15 text-[#3FE397] text-[11px] font-semibold">
                {activePlans.length > 0 ? 'Active' : 'None'}
              </span>
            </div>

            {activePlans.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#0d0d0d] border border-[#262626] text-center space-y-2">
                <p className="text-sm font-semibold text-[#E2E2EA]">No active investment plans</p>
                <p className="text-xs text-[#9B8F79]">
                  Select a vault plan on the left to start earning daily profits.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {activePlans.slice(0, 3).map((pos) => {
                  const pct =
                    pos.duration_months > 0
                      ? Math.min(100, Math.round((Number(pos.months_paid || 0) / pos.duration_months) * 100))
                      : 0;
                  const canClaim = Boolean(pos.can_claim) && Number(pos.claimable_profit || 0) > 0;
                  const isBusyClaim = claimingId === pos.id;

                  return (
                    <div key={`desk-act-${pos.id}`} className="p-4 rounded-xl bg-[#0d0d0d] border border-[#262626]">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-semibold text-[#E2E2EA]">
                          {pos.duration_months} Months Vault
                        </span>
                        <span className="px-2 py-0.5 rounded bg-[#3FE397]/15 text-[#3FE397] text-[11px] font-semibold font-mono-tabular">
                          +{pos.annual_roi_pct}% APR
                        </span>
                      </div>

                      <div className="flex items-baseline justify-between mb-3">
                        <span className="text-xs text-[#9B8F79]">Staked Principal</span>
                        <span className="text-sm font-bold text-[#E2E2EA] font-mono-tabular">
                          ${formatUsd(pos.principal_amount)} USDT
                        </span>
                      </div>

                      <div className="mb-3">
                        <div className="flex items-center justify-between text-[11px] text-[#9B8F79] mb-1.5">
                          <span>Progress: {pct}%</span>
                          <span className="font-mono-tabular">
                            {pos.months_paid || 0} / {pos.duration_months} Months
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[#171717] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#F0B90B] transition-all"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs text-[#9B8F79] mb-4">
                        <span>Next Payout</span>
                        <span className="text-[#F0B90B] font-medium font-mono-tabular">
                          {typeof pos.days_until_next_payout === 'number' && pos.days_until_next_payout > 0
                            ? `${pos.days_until_next_payout}d left`
                            : canClaim
                              ? 'Ready Now'
                              : '30d cycle'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          disabled={!canClaim || isBusyClaim}
                          onClick={() => handleClaimMonthlyProfit(pos)}
                          className="h-9 rounded-lg bg-[#00C77E] text-[#002111] text-xs font-semibold hover:opacity-90 disabled:opacity-45 transition-opacity"
                        >
                          {isBusyClaim ? 'Withdrawing...' : 'Withdraw Profit'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEmergencyExit(pos)}
                          className="h-9 rounded-lg bg-[#F6465D]/12 border border-[#F6465D]/35 text-[#F6465D] text-xs font-semibold hover:bg-[#F6465D]/20 transition-colors"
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

          {/* 2. Daily Profit History */}
          <section className="flex-1 flex flex-col bg-[#0a0a0a] border border-[#262626] rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-[#E2E2EA]">Daily Profit History</h2>
              <button
                type="button"
                onClick={() => {
                  setLedgerTab('DAILY_LOGS');
                  document.getElementById('desktop-vault-activity')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-xs font-medium text-[#F0B90B] hover:underline"
              >
                View All
              </button>
            </div>

            {dailyLogs.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#9B8F79]">
                No daily profit payouts yet. Profits accrue every 24 hours.
              </div>
            ) : (
              <div className="divide-y divide-[#262626]">
                {dailyLogs.slice(0, 5).map((log) => (
                  <div key={`desk-log-${log.id}`} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#3FE397] font-mono-tabular">
                        +${formatDailyRate(Number(log.daily_amount || 0))} USDT
                      </div>
                      <div className="text-xs text-[#9B8F79] truncate">
                        {log.package_code} Vault • {formatDateTime(log.credited_at)}
                      </div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#3FE397]/15 text-[#3FE397] text-[11px] font-medium shrink-0">
                      Credited
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Vault positions and profit history */}
      <section id="desktop-vault-activity" className="hidden lg:block space-y-3">
        <div className="rounded-lg border border-[#262626] bg-[#0a0a0a] p-3">
          <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#E2E2EA]">Vault activity</h2>
              <p className="mt-0.5 text-[10px] text-[#9B8F79]">Manage positions and profit history</p>
            </div>
            <div
              role="tablist"
              aria-label="Stake activity"
              className="grid w-full grid-cols-2 gap-1 rounded-md border border-[#262626] bg-[#000000] p-1 md:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={ledgerTab === 'POSITIONS'}
                onClick={() => setLedgerTab('POSITIONS')}
                className={`min-h-9 rounded px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  ledgerTab === 'POSITIONS'
                    ? 'bg-[#171717] text-[#F0B90B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Vault positions <span className="ml-1 text-[10px] opacity-75">({positions.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ledgerTab === 'DAILY_LOGS'}
                onClick={() => setLedgerTab('DAILY_LOGS')}
                className={`min-h-9 rounded px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                  ledgerTab === 'DAILY_LOGS'
                    ? 'bg-[#171717] text-[#F0B90B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Profit history <span className="ml-1 text-[10px] opacity-75">({dailyLogs.length})</span>
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#262626] pt-2.5">
            <span className="whitespace-nowrap text-[11px] font-medium text-[#9B8F79]">Monthly profit goes to</span>
            <div className="flex items-center rounded-md border border-[#262626] bg-[#000000] p-1">
              <button
                type="button"
                onClick={() => setProfitDestination('MAIN')}
                className={`min-h-8 rounded px-3 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  profitDestination === 'MAIN'
                    ? 'bg-[#171717] text-[#F0B90B] font-semibold'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Main Balance
              </button>
              <button
                type="button"
                onClick={() => setProfitDestination('CLAIMABLE')}
                className={`min-h-8 rounded px-3 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  profitDestination === 'CLAIMABLE'
                    ? 'bg-[#171717] text-[#F0B90B] font-semibold'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Claimable
              </button>
            </div>
          </div>
        </div>

        {ledgerTab === 'POSITIONS' ? (
          <div className="overflow-hidden rounded-lg border border-[#262626] bg-[#0a0a0a]">
            <div className="grid grid-cols-1 gap-2.5 border-b border-[#262626] bg-[#0d0d0d] p-3 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center">
              <div className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-[#262626] bg-[#000000] p-1">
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
                    className={`min-h-8 rounded px-2.5 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === key
                        ? 'bg-[#171717] text-[#F0B90B] font-semibold'
                        : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className={`${positions.length > 4 ? 'block' : 'hidden sm:block'} relative w-full min-w-0`}>
                <Search className="w-3.5 h-3.5 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search plan or ID..."
                  aria-label="Search stake positions"
                  className="h-10 w-full rounded-md border border-[#262626] bg-[#171717] pl-8 pr-3 text-xs text-[#E2E2EA] placeholder-[#9B8F79] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
            </div>

            {/* Mobile Card List (< 768px) */}
            <div className="md:hidden divide-y divide-[#1f1f1f]">
              {loading ? (
                Array.from({ length: 2 }).map((_, idx) => (
                    <div key={idx} className="p-3.5">
                    <div className="h-24 rounded-md bg-[#171717] animate-pulse" />
                  </div>
                ))
              ) : filteredPositions.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                  {positions.length === 0
                    ? 'No stake positions yet. Subscribe above to receive daily stake rewards.'
                    : 'No stake positions match the selected filter.'}
                </div>
              ) : (
                filteredPositions.map((pos) => {
                  const monthlyUnit =
                    pos.monthly_profit ?? Number(((pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2));
                  const dailyUnit =
                    pos.daily_profit ?? (pos.principal_amount * (pos.annual_roi_pct / 100)) / 360;
                  const monthsPaid =
                    pos.months_paid ?? Math.min(pos.duration_months, (pos.quarters_paid || 0) * 3);
                  const cycleDay = pos.cycle_day ?? 0;
                  const cyclePct = Math.min(100, Math.round((cycleDay / 30) * 100));
                  const accruedProfit = Number(pos.accrued_profit || 0);
                  const canClaim = Boolean(pos.can_claim && (pos.claimable_profit || 0) > 0);
                  const isEmergency = pos.status === 'EMERGENCY_WITHDRAWN';
                  const isCompleted = pos.status === 'COMPLETED';
                  const daysLeft = pos.days_until_next_payout ?? 0;

                  return (
                    <div key={`mob-${pos.id}`} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-[#E2E2EA]">
                            {pos.package_code} · {pos.annual_roi_pct}% APR
                          </div>
                          <div className="text-xs font-mono-tabular text-[#9B8F79]">
                            {new Date(pos.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · {monthsPaid}/{pos.duration_months} mo
                          </div>
                        </div>
                        <div className="text-right font-mono-tabular">
                          <div className="text-sm font-bold text-[#E2E2EA]">${formatUsd(pos.principal_amount)}</div>
                          <div className="text-xs font-semibold text-[#3FE397]">+${formatDailyRate(dailyUnit)}/day</div>
                        </div>
                      </div>

                      {!isCompleted && !isEmergency ? (
                        <div className="space-y-1.5">
                          <div className="h-1.5 w-full bg-[#171717] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${canClaim ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'}`}
                              style={{ width: `${cyclePct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs font-mono-tabular text-[#9B8F79]">
                            <span>Day {cycleDay}/30 · {canClaim ? 'Unlocked' : `${daysLeft}d left`}</span>
                            <span className={canClaim ? 'text-[#3FE397] font-semibold' : 'text-[#F0B90B] font-semibold'}>
                              Profit +${formatUsd(canClaim ? pos.claimable_profit || 0 : accruedProfit)}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between text-xs font-semibold">
                          {isCompleted ? (
                            <span className="inline-flex items-center gap-1 text-[#3FE397]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Matured
                            </span>
                          ) : (
                            <span className="text-[#F0B90B]">Exited early (-{penaltyPctLabel})</span>
                          )}
                          <span className="font-mono-tabular text-[#E2E2EA]">Paid +${formatUsd(pos.total_profit_paid)}</span>
                        </div>
                      )}

                      {!isCompleted && !isEmergency && (
                        <div className="grid grid-cols-2 gap-2">
                          {canClaim ? (
                            <button
                              type="button"
                              onClick={() => handleClaimMonthlyProfit(pos)}
                              disabled={claimingId === pos.id}
                              className="min-h-[40px] rounded-md bg-[#00C77E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#00A96B] disabled:opacity-60"
                            >
                              {claimingId === pos.id ? 'Withdrawing...' : `Withdraw +$${formatUsd(pos.claimable_profit || monthlyUnit)}`}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled
                              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-md border border-[#262626] bg-[#171717] px-3 py-2 text-xs font-medium text-[#9B8F79] cursor-not-allowed"
                            >
                              <Lock className="w-3 h-3" />
                              <span>{daysLeft > 0 ? `Locked (${daysLeft}d)` : 'Locked (30d)'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEmergencyExit(pos)}
                            className="min-h-[40px] rounded-md border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 px-3 py-2 text-xs font-semibold text-[#ff3b3b]"
                          >
                            Emergency Payout
                          </button>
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
                    <th className="py-3 px-4 whitespace-nowrap">Vault &amp; Plan</th>
                    <th className="py-3 px-4 whitespace-nowrap">Subscribed</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Principal</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Daily / Monthly</th>
                    <th className="py-3 px-4 whitespace-nowrap">30d Cycle &amp; Term</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Profit Balance</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Paid Total</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#262626] text-xs">
                  {loading ? (
                    Array.from({ length: 3 }).map((_, idx) => (
                      <tr key={idx}>
                        <td colSpan={8} className="py-4 px-4">
                          <div className="h-5 bg-[#171717] rounded animate-pulse w-full" />
                        </td>
                      </tr>
                    ))
                  ) : filteredPositions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center text-[#9B8F79]">
                        {positions.length === 0
                          ? 'No stake positions yet. Subscribe above to receive daily stake rewards.'
                          : 'No stake positions match the selected filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredPositions.map((pos) => {
                      const monthlyUnit =
                        pos.monthly_profit ?? Number(((pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2));
                      const dailyUnit =
                        pos.daily_profit ?? (pos.principal_amount * (pos.annual_roi_pct / 100)) / 360;
                      const monthsPaid =
                        pos.months_paid ?? Math.min(pos.duration_months, (pos.quarters_paid || 0) * 3);
                      const cycleDay = pos.cycle_day ?? 0;
                      const cyclePct = Math.min(100, Math.round((cycleDay / 30) * 100));
                      const accruedProfit = Number(pos.accrued_profit || 0);
                      const lockedDaily = Number(pos.locked_daily_profit ?? accruedProfit);
                      const canClaim = Boolean(pos.can_claim && (pos.claimable_profit || 0) > 0);
                      const isEmergency = pos.status === 'EMERGENCY_WITHDRAWN';
                      const isCompleted = pos.status === 'COMPLETED';
                      const daysLeft = pos.days_until_next_payout ?? 0;

                      return (
                        <tr key={pos.id} className="hover:bg-[#171717]/70 transition-colors">
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-semibold text-[#E2E2EA]">
                              {pos.package_code} · {pos.annual_roi_pct}% APR
                            </div>
                            <div className="text-[#9B8F79] font-mono-tabular text-xs">{pos.id}</div>
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap font-mono-tabular text-[#D3C5AC]">
                            <div>
                              {new Date(pos.created_at).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </div>
                            <div className="text-xs text-[#9B8F79]">
                              {new Date(pos.created_at).toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                            ${formatUsd(pos.principal_amount)}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                            <div className="font-semibold text-[#3FE397]">+${formatDailyRate(dailyUnit)}/day</div>
                            <div className="text-xs text-[#9B8F79]">+${formatUsd(monthlyUnit)}/mo</div>
                          </td>

                          <td className="py-3.5 px-4 min-w-[165px]">
                            {isCompleted ? (
                              <div className="inline-flex items-center gap-1 text-[#3FE397] font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  Matured ({monthsPaid}/{pos.duration_months} mo)
                                </span>
                              </div>
                            ) : isEmergency ? (
                              <div className="text-[#F0B90B] font-medium">
                                Exited early ({monthsPaid}/{pos.duration_months} mo)
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center justify-between text-xs font-mono-tabular text-[#D3C5AC] mb-1">
                                  <span>
                                    Cycle: Day {cycleDay}/30
                                  </span>
                                  <span>
                                    {monthsPaid}/{pos.duration_months} mo
                                  </span>
                                </div>
                                <div className="h-1.5 w-full bg-[#0d0d0d] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${canClaim ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'}`}
                                    style={{ width: `${cyclePct}%` }}
                                  />
                                </div>
                                <div className="mt-1 text-xs text-[#9B8F79] font-mono-tabular flex items-center gap-1">
                                  <Calendar className="w-3 h-3" />
                                  {canClaim
                                    ? `Unlocked (${pos.claimable_months} mo ready)`
                                    : `Unlocks in ${daysLeft}d (${formatDateTime(pos.next_payout_at).split(',')[0]})`}
                                </div>
                              </>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                            {pos.status !== 'ACTIVE' ? (
                              <span className="text-[#9B8F79]">$0.00</span>
                            ) : canClaim ? (
                              <div>
                                <div className="font-bold text-[#3FE397]">
                                  +${formatUsd(pos.claimable_profit || 0)}
                                </div>
                                <div className="text-xs text-[#3FE397]">
                                  Unlocked{lockedDaily > 0 ? ` · +$${formatUsd(lockedDaily)} locked` : ''}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="font-semibold text-[#F0B90B]">
                                  +${formatUsd(accruedProfit)}
                                </div>
                                <div className="text-xs text-[#9B8F79] inline-flex items-center gap-1 justify-end">
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Locked until Day 30</span>
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                            +${formatUsd(pos.total_profit_paid)}
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {isCompleted ? (
                              <span className="font-semibold text-[#3FE397]">Principal Returned</span>
                            ) : isEmergency ? (
                              <span className="font-medium text-[#F0B90B]">
                                Exited (-{penaltyPctLabel})
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-2 justify-end">
                                {canClaim ? (
                                  <button
                                    type="button"
                                    onClick={() => handleClaimMonthlyProfit(pos)}
                                    disabled={claimingId === pos.id}
                                    className="px-3 py-1.5 bg-[#00C77E] hover:bg-[#00A96B] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                                  >
                                    {claimingId === pos.id
                                      ? 'Withdrawing...'
                                      : `Withdraw +$${formatUsd(pos.claimable_profit || monthlyUnit)}`}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled
                                    title="Daily profits accumulate visibly in Profit Balance and unlock for withdrawal every 30 days."
                                    className="px-3 py-1.5 bg-[#171717] text-[#9B8F79] border border-[#262626] text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-not-allowed whitespace-nowrap shrink-0"
                                  >
                                    <Lock className="w-3 h-3" />
                                    <span>{daysLeft > 0 ? `Locked (${daysLeft}d)` : 'Locked (30d)'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEmergencyExit(pos)}
                                  className="px-3 py-1.5 border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 hover:bg-[#ff3b3b]/20 text-[#ff3b3b] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
                                >
                                  Emergency Payout
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-[#262626] bg-[#0a0a0a]">
            <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#D3C5AC]">
                <TrendingUp className="w-3.5 h-3.5 text-[#3FE397]" />
                <span>Daily profit accrual credited automatically at 12:00 AM into your Profit Balance</span>
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[#3FE397]">
                Profit Balance: ${formatUsd(portfolioMetrics.totalProfitBalance)}
              </span>
            </div>

            {/* Mobile Daily Profit Cards (< 768px) */}
            <div className="md:hidden divide-y divide-[#1f1f1f]">
              {dailyLogs.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                  <div className="inline-flex flex-col items-center gap-1.5">
                    <Clock className="w-5 h-5 text-[#9B8F79]" />
                    <span>No daily profit accruals logged yet. Daily profits credit automatically at 12:00 AM after subscribing to a vault.</span>
                  </div>
                </div>
              ) : (
                dailyLogs.map((log) => (
                  <div key={`mob-log-${log.id}`} className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#E2E2EA]">
                        {log.package_code} · Day {log.day_number}
                      </div>
                      <div className="text-xs font-mono-tabular text-[#9B8F79] truncate">
                        {formatDateTime(log.credited_at)}
                      </div>
                      <div className="text-xs text-[#9B8F79] mt-0.5">
                        {log.day_number % 30 === 0 ? '30d Cycle Unlocked' : 'Locked until Day 30'}
                      </div>
                    </div>
                    <div className="text-right font-mono-tabular shrink-0">
                      <div className="text-sm font-bold text-[#3FE397]">+${formatUsd(log.daily_amount)}</div>
                      <div className="text-xs text-[#D3C5AC]">Bal ${formatUsd(log.total_accrued)}</div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                    <th className="py-3 px-4 whitespace-nowrap">Credited At</th>
                    <th className="py-3 px-4 whitespace-nowrap">Vault &amp; Plan</th>
                    <th className="py-3 px-4 whitespace-nowrap">Day #</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Daily Profit Added</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Vault Profit Balance</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Withdrawal Rule</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#262626] text-xs">
                  {dailyLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 px-4 text-center text-[#9B8F79]">
                        <div className="inline-flex flex-col items-center gap-1.5">
                          <Clock className="w-5 h-5 text-[#9B8F79]" />
                          <span>
                            No daily profit accruals logged yet. Daily profits credit automatically at 12:00 AM after subscribing to a vault.
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    dailyLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#171717]/70 transition-colors">
                        <td className="py-3 px-4 font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                          {formatDateTime(log.credited_at)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="font-semibold text-[#E2E2EA]">{log.package_code}</span>{' '}
                          <span className="text-[#9B8F79] font-mono-tabular">· {log.position_id}</span>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-[#D3C5AC] whitespace-nowrap">
                          Day {log.day_number}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#3FE397] whitespace-nowrap">
                          +${formatUsd(log.daily_amount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                          ${formatUsd(log.total_accrued)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span className="text-[#9B8F79]">
                            {log.day_number % 30 === 0 ? '30d Cycle Unlocked' : 'Locked until Day 30'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* MOBILE INVESTMENT PLAN HELP SHEET (< 1024px) */}
      {helpSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end justify-center"
          onClick={() => setHelpSheetOpen(false)}
        >
          <div className="fixed inset-0 bg-surface-lowest/75 backdrop-blur-[2px]" />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="staking-help-title"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-md mx-auto bg-surface-low rounded-t-2xl border-t border-surface-variant shadow-2xl flex flex-col max-h-[85vh] overflow-y-auto"
          >
            <div className="pt-3 pb-2 px-4 flex flex-col items-center sticky top-0 bg-surface-low z-10">
              <div className="w-10 h-1 rounded-full bg-surface-variant mb-3" />
              <div className="w-full flex items-center justify-between">
                <div className="w-9" />
                <h2 id="staking-help-title" className="text-[16px] leading-[22px] font-bold text-on-surface">
                  Investment Plan
                </h2>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setHelpSheetOpen(false)}
                  className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-high active:scale-95 transition-all"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
            </div>

            <div className="px-5 pb-8 space-y-4">
              <p className="text-[12px] leading-[18px] text-on-surface-variant">
                Pick a fixed-term plan and earn daily profit on your staked USDT. Everything below is automatic.
              </p>
              <ul className="space-y-2.5 text-[12px] leading-[18px] text-on-surface-variant">
                <li className="flex gap-2">
                  <span className="material-symbols-outlined text-[16px] text-secondary">check_circle</span>
                  <span>Daily profit is credited to your Profit Balance automatically at 00:00 UTC.</span>
                </li>
                <li className="flex gap-2">
                  <span className="material-symbols-outlined text-[16px] text-secondary">check_circle</span>
                  <span>Accrued profit unlocks for withdrawal every 30 days.</span>
                </li>
                <li className="flex gap-2">
                  <span className="material-symbols-outlined text-[16px] text-secondary">check_circle</span>
                  <span>Your principal returns to the Main Wallet when the plan matures.</span>
                </li>
                <li className="flex gap-2">
                  <span className="material-symbols-outlined text-[16px] text-secondary">check_circle</span>
                  <span>Emergency exit refunds principal minus the 5% penalty and any profit already withdrawn.</span>
                </li>
              </ul>
              <button
                type="button"
                onClick={() => setHelpSheetOpen(false)}
                className="h-11 w-full rounded-lg bg-primary-container text-[13px] font-bold text-on-primary-fixed active:scale-95 transition-all"
              >
                Got it
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Emergency Payout Confirmation Modal (0.5% Penalty) */}
      {/* MOBILE WITHDRAW PROFIT BOTTOM-SHEET MODAL (< 1024px) */}
      {withdrawProfitSheetOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex items-end justify-center"
          onClick={() => setWithdrawProfitSheetOpen(false)}
        >
          <div className="fixed inset-0 bg-surface-lowest/75 backdrop-blur-[2px]" />
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="withdraw-profit-modal-title"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-md mx-auto bg-surface-low rounded-t-2xl border-t border-surface-variant shadow-2xl flex flex-col max-h-[85vh] overflow-y-auto"
          >
            {/* 1. Top Handle Bar & Header */}
            <div className="pt-3 pb-2 px-4 flex flex-col items-center sticky top-0 bg-surface-low z-10">
              <div className="w-10 h-1 rounded-full bg-surface-variant mb-3" />
              <div className="w-full flex items-center justify-between">
                <div className="w-9" />
                <h2
                  id="withdraw-profit-modal-title"
                  className="text-[16px] leading-[22px] font-bold text-on-surface"
                >
                  Withdraw Profit
                </h2>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setWithdrawProfitSheetOpen(false)}
                  className="w-9 h-9 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-high active:scale-95 transition-all"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="px-4 pb-6 pt-2 space-y-5">
              {/* 2. Available Profit Card */}
              <div className="bg-surface-container rounded-xl p-4 border border-surface-variant flex items-center justify-between gap-2">
                <div>
                  <p className="text-[12px] leading-[16px] text-on-surface-variant">Available Profit to Withdraw</p>
                  <div className="flex items-baseline gap-1.5 mt-1">
                    <span className="text-[24px] leading-[30px] font-bold text-secondary tabular-nums font-mono-tabular">
                      +${formatUsd(portfolioMetrics.unlockedProfit)}
                    </span>
                    <span className="text-[14px] leading-[20px] font-semibold text-on-surface-variant">USDT</span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary/15 text-secondary text-[11px] leading-[14px] font-medium whitespace-nowrap shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                  Ready Anytime
                </span>
              </div>

              {/* 3. Unlocked Payout Breakdown */}
              <div className="bg-surface-container rounded-xl p-3.5 border border-surface-variant/70 flex items-center justify-between text-[12px]">
                <span className="text-on-surface-variant">Ready Vaults</span>
                <span className="font-semibold text-on-surface tabular-nums">
                  {portfolioMetrics.readyCount} {portfolioMetrics.readyCount === 1 ? 'Vault' : 'Vaults'} Unlocked
                </span>
              </div>

              {/* 4. Where to Send (Destination) */}
              <div className="space-y-2">
                <p className="text-[14px] font-semibold text-on-surface">Where to Send</p>
                <div className="bg-surface-container rounded-xl p-3.5 border border-primary-container/60 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-surface-high flex items-center justify-center text-primary-container shrink-0">
                      <span className="material-symbols-outlined">account_balance_wallet</span>
                    </div>
                    <div>
                      <p className="text-[14px] leading-[20px] font-semibold text-on-surface">Main Wallet (USDT)</p>
                      <p className="text-[12px] leading-[16px] text-secondary mt-0.5">Instant • Free (0 Fee)</p>
                    </div>
                  </div>
                  <div className="w-6 h-6 rounded-full bg-primary-container flex items-center justify-center text-on-primary-fixed shrink-0">
                    <span className="material-symbols-outlined text-[16px] font-bold">check</span>
                  </div>
                </div>
              </div>

              {/* 5. Summary Box */}
              <div className="bg-surface-container rounded-xl p-4 border border-surface-variant space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[14px] text-on-surface-variant">You Will Receive</span>
                  <span className="text-[15px] leading-[20px] font-bold text-secondary tabular-nums font-mono-tabular">
                    ${formatUsd(portfolioMetrics.unlockedProfit)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[14px] text-on-surface-variant">Fee</span>
                  <span className="text-[14px] font-semibold text-secondary">Free ($0.00)</span>
                </div>
              </div>

              {/* 6. Primary Action */}
              <div className="pt-1 space-y-3">
                <button
                  type="button"
                  disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
                  onClick={async () => {
                    setProfitDestination('MAIN');
                    await handleClaimAllUnlocked();
                    setWithdrawProfitSheetOpen(false);
                  }}
                  className="w-full h-12 rounded-lg bg-primary-container text-on-primary-fixed text-[14px] font-bold flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  {claimingAll ? 'Withdrawing Profit...' : 'Confirm & Withdraw Profit'}
                </button>
                <div className="flex items-center justify-center gap-1.5 text-on-surface-variant">
                  <span className="material-symbols-outlined text-[16px] text-secondary">verified_user</span>
                  <span className="text-[12px] leading-[16px]">Safe &amp; Protected • Instant Transfer</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* MOBILE INVESTMENT SUBMISSION OVERLAY (< 1024px) */}
      {investmentReviewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Investment Submission"
          className="lg:hidden fixed inset-0 z-50 bg-surface text-on-surface flex flex-col overflow-hidden"
        >
          <header className="shrink-0 flex justify-between items-center w-full px-4 py-3 bg-surface border-b border-outline-variant/40">
            <button
              type="button"
              aria-label="Back"
              onClick={() => setInvestmentReviewOpen(false)}
              className="w-10 h-10 -ml-2 rounded-full flex items-center justify-center text-on-surface hover:bg-surface-container active:scale-95 transition-transform"
            >
              <span className="material-symbols-outlined">arrow_back</span>
            </button>
            <h2 className="text-[15px] leading-[20px] font-semibold text-on-surface tracking-tight">
              Investment Submission
            </h2>
            <button
              type="button"
              aria-label="Help"
              onClick={() =>
                setNotice({
                  type: 'ok',
                  text: 'Confirm your plan details and submit to lock your USDT allocation.',
                })
              }
              className="w-10 h-10 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface active:scale-95 transition-transform"
            >
              <span className="material-symbols-outlined">help_outline</span>
            </button>
          </header>

          <div className="flex-1 overflow-y-auto w-full max-w-md mx-auto px-4 py-5 flex flex-col gap-5 pb-10">
            {/* Plan & Allocation Hero Card */}
            <section className="bg-surface-low border border-outline-variant rounded-xl p-4 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-xl bg-primary-container/15 border border-primary-container/30 flex items-center justify-center shrink-0 text-primary-container">
                    <span
                      className="material-symbols-outlined text-2xl"
                      style={{ fontVariationSettings: "'FILL' 1" }}
                    >
                      trending_up
                    </span>
                  </div>
                  <div>
                    <p className="text-[12px] text-on-surface-variant">Selected Plan</p>
                    <h3 className="text-[15px] leading-[20px] font-semibold text-on-surface">
                      {activePkg.months}-Month Plan
                    </h3>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 bg-secondary/15 text-secondary px-2.5 py-1 rounded-full text-[12px] font-medium shrink-0 tabular-nums">
                  +{Number(((activePkg.roi * activePkg.months) / 12).toFixed(0))}% Profit
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="bg-surface-container rounded-lg p-3 border border-outline-variant/50">
                  <p className="text-[12px] text-on-surface-variant">You Invest</p>
                  <p className="text-[14px] leading-[20px] font-semibold text-on-surface mt-0.5 tabular-nums font-mono-tabular">
                    ${formatUsd(principalNum)}
                  </p>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">USDT</p>
                </div>
                <div className="bg-surface-container rounded-lg p-3 border border-secondary/30">
                  <p className="text-[12px] text-on-surface-variant">Maturity Payout</p>
                  <p className="text-[14px] leading-[20px] font-semibold text-secondary mt-0.5 tabular-nums font-mono-tabular">
                    ${formatUsd(maturityTotal)}
                  </p>
                  <p className="text-[11px] text-secondary mt-0.5 tabular-nums font-mono-tabular">
                    +${formatUsd(totalYield)} Profit
                  </p>
                </div>
              </div>
            </section>

            {/* Order Summary */}
            <section className="bg-surface-low border border-outline-variant rounded-xl p-4 flex flex-col gap-3">
              <h3 className="text-[14px] leading-[20px] font-semibold text-on-surface">Order Summary</h3>
              <div className="flex flex-col gap-2 text-[12px]">
                <div className="flex items-center justify-between py-1 border-b border-outline-variant/40">
                  <span className="text-on-surface-variant">Funding Source</span>
                  <span className="font-medium text-on-surface tabular-nums font-mono-tabular">
                    Main Wallet (${formatUsd(user.main_balance)})
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-outline-variant/40">
                  <span className="text-on-surface-variant">Duration</span>
                  <span className="font-medium text-on-surface tabular-nums">
                    {activePkg.months} Months ({activePkg.months * 30} Days)
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-outline-variant/40">
                  <span className="text-on-surface-variant">Estimated Daily Profit</span>
                  <span className="font-medium text-secondary tabular-nums font-mono-tabular">
                    +${formatDailyRate(dailyPayout)} / day
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 border-b border-outline-variant/40">
                  <span className="text-on-surface-variant">Maturity Date</span>
                  <span className="font-medium text-on-surface tabular-nums">
                    {(() => {
                      const d = new Date();
                      d.setMonth(d.getMonth() + activePkg.months);
                      return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
                    })()}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1">
                  <span className="text-on-surface-variant">Platform Fee</span>
                  <span className="font-medium text-secondary">0.00 USDT (Free)</span>
                </div>
              </div>
            </section>

            {/* Vault Schedule & Authorization */}
            <div className="bg-surface-low border border-outline-variant rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between text-[12px] pb-2.5 border-b border-outline-variant/40">
                <span className="text-on-surface-variant">Payout Cycle</span>
                <span className="font-semibold text-on-surface">Daily Accrual · 30-Day Unlock</span>
              </div>
              <div className="flex items-center justify-between text-[12px] pb-2.5 border-b border-outline-variant/40">
                <span className="text-on-surface-variant">Account Security</span>
                <span className={`font-semibold ${user.two_fa_enabled ? 'text-secondary' : 'text-primary'}`}>
                  {user.two_fa_enabled ? '2FA Protected Session' : 'Session Authorized'}
                </span>
              </div>

              {/* Terms Agreement */}
              <label className="flex items-start gap-3 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={subTermsAccepted}
                  onChange={(e) => setSubTermsAccepted(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-outline-variant bg-surface-container text-primary-container focus:ring-primary-container"
                />
                <span className="text-[12px] text-on-surface-variant">
                  I confirm this <strong className="text-on-surface tabular-nums">${formatUsd(principalNum)} USDT</strong>{' '}
                  allocation and agree to the {activePkg.months}-month lock-in terms.
                </span>
              </label>
            </div>

            {/* Primary CTA Section */}
            <section className="flex flex-col gap-3 pt-1">
              <button
                type="button"
                disabled={busy || !subTermsAccepted || principalNum < 50 || principalNum > user.main_balance}
                onClick={async () => {
                  setNotice(null);
                  setBusy(true);
                  try {
                    const subRes = await apiFetch<{ position?: { id?: string } }>('/api/staking/subscribe', {
                      method: 'POST',
                      body: JSON.stringify({ package_code: selectedPkg, amount: principalNum }),
                    });
                    const profitPct = Number(((activePkg.roi * activePkg.months) / 12).toFixed(0));
                    setInvestmentReviewOpen(false);
                    setInvestmentSuccessReceipt({
                      refId: subRes?.position?.id || `STK-${Date.now().toString().slice(-6)}`,
                      months: activePkg.months,
                      amount: principalNum,
                      maturityTotal,
                      profitPct,
                    });
                    await Promise.all([loadPositions(), onRefresh()]);
                  } catch (err: any) {
                    setNotice({ type: 'err', text: err.message || 'Stake subscription failed.' });
                    setInvestmentReviewOpen(false);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full h-12 rounded-lg bg-primary-container text-on-primary-fixed text-[14px] font-semibold flex items-center justify-center gap-2 hover:bg-primary active:scale-95 transition-all disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-xl">check_circle</span>
                <span>
                  {busy
                    ? 'Submitting Investment...'
                    : principalNum > user.main_balance
                      ? 'Insufficient Main Balance'
                      : `Submit $${formatUsd(principalNum)} Investment`}
                </span>
              </button>
              <div className="flex items-center justify-center gap-1.5 text-on-surface-variant">
                <span
                  className="material-symbols-outlined text-base text-secondary"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  verified_user
                </span>
                <span className="text-[12px]">Protected by Nepefy Vault • Instant Allocation</span>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* MOBILE INVESTMENT SUBMITTED CONFIRMATION MODAL (< 1024px) */}
      {investmentSuccessReceipt && (
        <div
          role="dialog"
          aria-modal="true"
          className="lg:hidden fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-background/85"
        >
          <div className="w-full max-w-md bg-surface-container rounded-t-2xl sm:rounded-2xl border border-outline-variant p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-outline-variant/50 pb-3">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-secondary" />
                <span className="text-[11px] text-secondary uppercase tracking-wider font-medium">
                  Allocation Confirmed
                </span>
              </div>
              <button
                type="button"
                aria-label="Close confirmation"
                onClick={() => setInvestmentSuccessReceipt(null)}
                className="w-8 h-8 rounded-full bg-surface-high text-on-surface-variant hover:text-on-surface flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-lg">close</span>
              </button>
            </div>

            <div className="flex flex-col items-center text-center gap-2 py-2">
              <div className="w-14 h-14 rounded-full bg-secondary/15 border border-secondary/30 flex items-center justify-center text-secondary">
                <span
                  className="material-symbols-outlined text-3xl"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  task_alt
                </span>
              </div>
              <h2 className="text-[14px] leading-[20px] font-semibold text-on-surface">Investment Submitted!</h2>
              <p className="text-[12px] text-on-surface-variant max-w-xs">
                Your {investmentSuccessReceipt.months}-Month plan is now active. Daily profits will begin accruing in
                24 hours.
              </p>
            </div>

            <div className="bg-surface-low rounded-xl p-3.5 border border-outline-variant/50 flex flex-col gap-2 text-[12px]">
              <div className="flex items-center justify-between">
                <span className="text-on-surface-variant">Reference ID</span>
                <span className="font-medium text-on-surface tabular-nums font-mono">
                  {investmentSuccessReceipt.refId}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-on-surface-variant">Invested Amount</span>
                <span className="font-medium text-primary tabular-nums font-mono-tabular">
                  ${formatUsd(investmentSuccessReceipt.amount)} USDT
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-on-surface-variant">Projected Return</span>
                <span className="font-medium text-secondary tabular-nums font-mono-tabular">
                  ${formatUsd(investmentSuccessReceipt.maturityTotal)} USDT (+{investmentSuccessReceipt.profitPct}%)
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setInvestmentSuccessReceipt(null);
                  setMobileSection('ACTIVE_PLAN');
                }}
                className="w-full h-12 rounded-lg bg-primary-container text-on-primary-fixed text-[14px] font-semibold flex items-center justify-center hover:bg-primary active:scale-95 transition-all"
              >
                View Active Plan
              </button>
              <button
                type="button"
                onClick={() => setInvestmentSuccessReceipt(null)}
                className="w-full py-2.5 text-on-surface-variant hover:text-on-surface text-[12px] font-medium text-center"
              >
                Back to Investment Plans
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Emergency Exit warning — click করলে প্রথমে এটা দেখাবে, Continue করলেই আসল modal খুলবে */}
      {emergencyWarningTarget && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          role="alertdialog"
          aria-modal="true"
          aria-label="Emergency Exit warning"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEmergencyWarningTarget(null);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#262626] bg-[#0a0a0a] p-4 shadow-2xl">
            <div className="flex items-start gap-2.5 rounded-lg border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 px-3.5 py-3">
              <span aria-hidden="true" className="material-symbols-outlined mt-[1px] shrink-0 text-[20px] text-[#ff6b6b]">
                warning
              </span>
              <p className="text-[13px] leading-[19px] text-[#ff8a8a]">
                Warning: Emergency Exit closes this plan before maturity — a {penaltyPctLabel} penalty is deducted
                from your principal, and profit you already withdrew is recovered from your refund.
              </p>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setEmergencyWarningTarget(null)}
                className="h-11 rounded-xl border border-[#262626] bg-[#171717] text-[13px] font-semibold text-[#f2f3f7] transition-all hover:bg-[#262626] active:scale-95"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const pos = emergencyWarningTarget;
                  setEmergencyWarningTarget(null);
                  if (pos) void openEmergencyExitConfirmed(pos);
                }}
                className="h-11 rounded-xl bg-[#ff3b3b] text-[13px] font-bold text-white transition-all hover:bg-[#ff5252] active:scale-95"
              >
                Continue Exit
              </button>
            </div>
          </div>
        </div>
      )}

      {emergencyTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0a0a0a] border border-[#262626] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#262626] bg-[#ff3b3b]/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#ff3b3b]/20 text-[#ff3b3b] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#E2E2EA]">Emergency Exit</h3>
                  <p className="text-xs text-[#9B8F79] font-mono-tabular">
                    {emergencyTarget.id} · {emergencyTarget.package_code} ({emergencyTarget.annual_roi_pct}% APR) · Subscribed{' '}
                    {formatDateTime(emergencyTarget.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !emergencyBusy && setEmergencyTarget(null)}
                className="p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {exitPreviewLoading ? (
                <div className="py-8 text-center text-[#9B8F79]">Loading Emergency Exit preview…</div>
              ) : (
                <>
                  <div
                    className={`flex items-start gap-2.5 p-3 rounded-lg border ${
                      modalExitEligible
                        ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#E2E2EA]'
                        : modalExitZero
                          ? 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#E2E2EA]'
                          : 'bg-[#ff3b3b]/10 border-[#ff3b3b]/30 text-[#E2E2EA]'
                    }`}
                  >
                    {modalExitEligible ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#3FE397]" />
                    ) : (
                      <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${modalExitZero ? 'text-[#F0B90B]' : 'text-[#ff3b3b]'}`} />
                    )}
                    <span className="leading-relaxed">
                      {modalExitBlocked ? (
                        <>
                          <strong className="block text-[#ff3b3b] mb-1">You are not eligible at the moment.</strong>
                          {modalSettlement.message.replace(/^You are not eligible at the moment\.?\s*/, '')}
                        </>
                      ) : (
                        modalSettlement.message
                      )}
                    </span>
                  </div>

                  <div className="border border-[#262626] rounded-lg bg-[#171717] p-4 space-y-2.5">
                    <div className="flex justify-between">
                      <span className="text-[#9B8F79]">Original Principal</span>
                      <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                        ${formatUsd(modalSettlement.principal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9B8F79]">Early Exit Penalty (5% of principal)</span>
                      <span className="font-mono-tabular font-semibold text-[#ff3b3b]">
                        -${formatUsd(modalSettlement.penaltyAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9B8F79]">Balance After Penalty</span>
                      <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                        ${formatUsd(modalSettlement.balanceAfterPenalty)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#9B8F79]">Withdrawn Profit Recovered</span>
                      <span className="font-mono-tabular font-semibold text-[#ff3b3b]">
                        -${formatUsd(modalSettlement.totalProfitWithdrawn)}
                      </span>
                    </div>
                    <div className="flex justify-between items-center border-t border-[#262626] pt-2.5 text-sm">
                      <span className="font-semibold text-[#E2E2EA] flex items-center gap-1.5">
                        <Wallet className="w-4 h-4 text-[#F0B90B]" />
                        Final Refund
                      </span>
                      <span
                        className={`font-mono-tabular font-bold ${
                          modalSettlement.finalRefund < 0
                            ? 'text-[#ff3b3b]'
                            : modalSettlement.finalRefund === 0
                              ? 'text-[#9B8F79]'
                              : 'text-[#3FE397]'
                        }`}
                      >
                        ${formatUsd(modalSettlement.finalRefund)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 text-[11px] text-[#9B8F79]">
                    <span>
                      Lock-in: {modalSettlement.lockInMonths} month{modalSettlement.lockInMonths === 1 ? '' : 's'}
                    </span>
                    <span className="font-mono-tabular">
                      {modalSettlement.lockInComplete ? 'Lock-in complete' : `Unlocks ${modalLockInEndLabel}`}
                    </span>
                  </div>

                  {exitPreview?.pending_request ? (
                    <div className="rounded-lg border border-[#F0B90B]/30 bg-[#F0B90B]/10 p-3 text-[#E2E2EA]">
                      An Emergency Exit request ({exitPreview.pending_request.id}) is already pending admin review.
                    </div>
                  ) : modalExitBlocked ? (
                    <div className="rounded-lg border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 p-3 font-semibold text-[#ff3b3b] text-center tracking-wide">
                      EXIT NOT ELIGIBLE
                    </div>
                  ) : modalExitZero ? (
                    <div className="rounded-lg border border-[#262626] bg-[#171717] p-3 text-[#9B8F79]">
                      This will be recorded as a zero-refund settlement. No payment will be processed and the investment will be closed.
                    </div>
                  ) : (
                    <div className="rounded-lg border border-[#3FE397]/30 bg-[#3FE397]/10 p-3 text-[#D3C5AC]">
                      Confirming will submit an Emergency Exit request. The ${formatUsd(modalSettlement.finalRefund)} refund is credited
                      to your Main Balance after admin approval.
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={emergencyBusy}
                      onClick={() => setEmergencyTarget(null)}
                      className="px-4 py-2 text-xs font-medium text-[#D3C5AC] bg-[#171717] border border-[#262626] hover:bg-[#262626] hover:text-[#E2E2EA] rounded-lg"
                    >
                      Keep Staked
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
                      className={`px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed rounded-lg ${
                        modalExitEligible ? 'bg-[#ff3b3b] hover:bg-[#d92d2d]' : 'bg-[#9B8F79]/60 hover:bg-[#9B8F79]/70'
                      }`}
                    >
                      {emergencyBusy
                        ? 'Submitting…'
                        : modalExitZero
                          ? 'Record Zero-Refund Settlement'
                          : modalExitEligible
                            ? `Confirm & Request Exit ($${formatUsd(modalSettlement.finalRefund)})`
                            : 'Not Eligible'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
