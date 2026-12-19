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
  const [amount, setAmount] = useState('0.00');
  const [profitDestination, setProfitDestination] = useState<'MAIN' | 'CLAIMABLE'>('MAIN');
  const [mobileSection, setMobileSection] = useState<
    'OVERVIEW' | 'NEW_PLAN' | 'ACTIVE_PLAN' | 'DAILY_PROFIT'
  >('OVERVIEW');
  const [hubTab, setHubTab] = useState<'PLANS' | 'VAULTS' | 'RULES'>('PLANS');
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
    <div className="space-y-3 bg-black text-[#e2e2ea]">
      {/* Compact Stake overview */}
      <section className="hidden">
        <MCard highlighted className="!p-3">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[13px] font-medium text-[#94a3b8]">Active Yield Hub Balance</span>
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

      {/* ---- Page header ---- */}
      <section className="pb-1 text-[#E2E2EA]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-[22px] leading-[28px] font-bold tracking-tight text-[#E2E2EA]">
              Yield Hub
            </h1>
            <p className="mt-1 max-w-xl text-[12px] text-[#9B8F79]">
              Fixed-yield USDT vaults with daily profit accruals, 30-day unlocks, and 100% principal protection.
            </p>
          </div>
          <span className="rounded-full border border-[#262626] bg-[#0a0a0a] px-3 py-1 text-[11px] font-semibold text-[#D3C5AC]">
            Up to {Math.max(...PACKAGES.map((p) => p.roi))}% APR
          </span>
        </div>
      </section>

      {/* ---- Portfolio summary (2x2 / 4 cols) ---- */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#16161D] to-[#121218] p-3.5">
          <div className="mb-1 flex items-center justify-between gap-1">
            <span className="truncate text-[11px] font-medium text-[#A0A0AA]">Available Balance</span>
            <span className="whitespace-nowrap rounded bg-[#3FE397]/10 px-1.5 py-0.5 text-[9px] font-bold text-[#3FE397]">USDT</span>
          </div>
          <div className="truncate font-display text-[17px] font-bold leading-tight text-[#3FE397]">
            ${formatUsd(user.main_balance)}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-[10px] text-[#7A7A86]">
              Claimable ${formatUsd(user.claimable_balance)}
            </span>
            {Number(user.claimable_balance || 0) > 0 && (
              <button
                type="button"
                onClick={handleMoveClaimableToMain}
                disabled={movingClaimable}
                className="whitespace-nowrap rounded border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-1.5 py-0.5 text-[9px] font-bold text-[#F0B90B] disabled:opacity-50"
              >
                {movingClaimable ? '…' : 'Move'}
              </button>
            )}
          </div>
        </div>

        <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#F0B90B]/40 bg-gradient-to-br from-[#211C0D] via-[#141418] to-[#101014] p-3.5">
          <div className="mb-1 flex items-center justify-between gap-1">
            <span className="truncate text-[11px] font-semibold text-[#F0B90B]">Daily Profit</span>
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#3FE397]" />
          </div>
          <div className="truncate font-display text-[17px] font-bold leading-tight text-white">
            ${formatUsd(portfolioMetrics.unlockedProfit)}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleClaimAllUnlocked}
              disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
              className="flex-1 whitespace-nowrap rounded-lg bg-gradient-to-r from-[#FFD700] via-[#F0B90B] to-[#D4A017] px-2 py-1 text-[10px] font-bold text-[#0A0A0C] disabled:opacity-50"
            >
              {claimingAll ? 'Claiming…' : 'Claim'}
            </button>
            <span className="truncate text-[9px] text-[#A0A0AA]">Locked ${formatUsd(portfolioMetrics.lockedDailyProfit)}</span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#16161D] to-[#121218] p-3.5">
          <div className="mb-1 flex items-center justify-between gap-1">
            <span className="truncate text-[11px] font-medium text-[#A0A0AA]">Total Staked</span>
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#F0B90B]" />
          </div>
          <div className="truncate font-display text-[17px] font-bold leading-tight text-white">
            ${formatUsd(portfolioMetrics.activePrincipal)}
          </div>
          <div className="mt-1.5 text-[10px] text-[#F0B90B]/90">Locked Principal</div>
        </div>

        <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#16161D] to-[#121218] p-3.5">
          <div className="mb-1 flex items-center justify-between gap-1">
            <span className="truncate text-[11px] font-medium text-[#A0A0AA]">Active Vaults</span>
            <span className="rounded-full border border-[#F0B90B]/25 bg-[#F0B90B]/10 px-1.5 py-0.5 text-[9px] font-bold text-[#F0B90B]">
              {portfolioMetrics.activeCount}
            </span>
          </div>
          <div className="truncate font-display text-[17px] font-bold leading-tight text-white">
            {portfolioMetrics.activeCount} {portfolioMetrics.activeCount === 1 ? 'Vault' : 'Vaults'}
          </div>
          <div className="mt-1.5 truncate text-[10px] text-[#3FE397]">
            {portfolioMetrics.soonestUnlockDays > 0
              ? `${portfolioMetrics.soonestUnlockDays}d to next unlock`
              : 'Unlocks every 30 days'}
          </div>
        </div>
      </section>

      {/* ---- Hub tabs: Plans · Vaults · Rules ---- */}
      <div className="grid grid-cols-3 gap-1 rounded-2xl border border-[#262626] bg-[#0a0a0a] p-1" role="tablist" aria-label="Yield Hub sections">
        {(
          [
            { key: 'PLANS', label: 'Yield Plans' },
            { key: 'VAULTS', label: 'My Vaults' },
            { key: 'RULES', label: 'Rules & Info' },
          ] as const
        ).map((t) => {
          const active = hubTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setHubTab(t.key)}
              className={`flex items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2 py-2 text-[11px] font-bold transition-all ${
                active
                  ? 'bg-gradient-to-r from-[#FFD700] via-[#F0B90B] to-[#D4A017] text-[#0A0A0C] shadow-sm'
                  : 'text-[#A0A0AA] hover:text-white'
              }`}
            >
              {t.label}
              {t.key === 'VAULTS' && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold leading-none ${
                    active ? 'bg-[#0A0A0C]/15 text-[#0A0A0C]' : 'bg-[#F0B90B]/15 text-[#F0B90B]'
                  }`}
                >
                  {activePlans.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {hubTab === 'PLANS' && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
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
          {/* 2. Investment Calculator & Amount Card */}
          <form
            onSubmit={handleSubscribe}
            className="flex-1 flex flex-col gap-3 bg-[#0a0a0a] border border-[#262626] rounded-xl p-4"
          >
            {/* Header: title + available balance */}
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#E2E2EA]">Investment Calculator</h2>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#262626] bg-[#0d0d0d] px-2.5 py-1 text-[10px] font-semibold text-[#9B8F79]">
                <Wallet className="w-3 h-3 text-[#F0B90B]" />
                <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(user.main_balance)}</span>
                USDT
              </span>
            </div>

            {/* Amount + quick presets */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="stake-amount-input" className="text-[11px] font-medium text-[#9B8F79]">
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
                  className="w-full h-12 pl-3.5 pr-24 rounded-lg bg-[#171717] border border-[#262626] text-[#E2E2EA] text-base font-semibold font-mono-tabular focus:outline-none focus:border-[#F0B90B] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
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
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {[100, 500, 1000, 5000].map((preset) => {
                  const isSel = Number(amount) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setAmount(String(preset))}
                      className={`h-8 rounded-lg border text-[11px] font-medium transition-colors font-mono-tabular ${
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

            {/* Plan facts */}
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Selected Plan', value: `${activePkg.months} Months`, tone: 'text-[#E2E2EA]' },
                {
                  label: 'Maturity Date',
                  value: (() => {
                    const d = new Date();
                    d.setMonth(d.getMonth() + activePkg.months);
                    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                  })(),
                  tone: 'text-[#E2E2EA]',
                },
                { label: 'Daily Profit', value: `+$${formatDailyRate(dailyPayout)}`, tone: 'text-[#3FE397]' },
                { label: 'Monthly Unlock', value: `+$${formatUsd(monthlyPayout)}`, tone: 'text-[#F0B90B]' },
              ].map((fact) => (
                <div key={fact.label} className="rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 py-2">
                  <div className="text-[10px] leading-[13px] text-[#9B8F79]">{fact.label}</div>
                  <div className={`mt-0.5 truncate text-xs font-semibold font-mono-tabular ${fact.tone}`}>
                    {fact.value}
                  </div>
                </div>
              ))}
            </div>

            {/* Return summary */}
            <div className="rounded-xl border border-[#F0B90B]/25 bg-gradient-to-b from-[#171307] to-[#0d0d0d] p-3.5">
              <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[#262626]">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#9B8F79]">You Invest</div>
                  <div className="truncate text-lg font-bold text-[#E2E2EA] font-mono-tabular">
                    ${formatUsd(principalNum)}
                  </div>
                </div>
                <ArrowUpRight className="w-4 h-4 text-[#F0B90B] shrink-0" />
                <div className="min-w-0 text-right">
                  <div className="text-[11px] text-[#9B8F79]">Total Return</div>
                  <div className="truncate text-lg font-bold text-[#E2E2EA] font-mono-tabular">
                    ${formatUsd(maturityTotal)}
                  </div>
                  <div className="truncate text-[10px] font-semibold text-[#3FE397] font-mono-tabular">
                    +${formatUsd(totalYield)} Profit
                  </div>
                </div>
              </div>

              <div className="pt-2.5">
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
            </div>

            <p className="text-[10px] leading-[14px] text-[#9B8F79]">
              Profit unlocks every 30 days · Principal locked until {activePkg.months}M maturity · Capital returns
              with the final unlock.
            </p>

            <button
              type="submit"
              disabled={busy || principalNum < activePkg.minUsd}
              className="mt-auto w-full h-10 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold transition-colors flex items-center justify-center gap-2"
            >
              <span>
                {busy ? 'Starting Plan...' : `Start Investment Plan · $${formatUsd(principalNum)} USDT`}
              </span>
              <ArrowUpRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {hubTab === 'VAULTS' && (
        <div className="space-y-4">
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
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {activePlans.slice(0, 4).map((pos) => {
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
                        <span className="text-xs text-[#9B8F79]">Yield Hub Principal</span>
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
      {/* Vault positions */}
      <section id="desktop-vault-activity" className="block">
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
      </section>
        </div>
      )}

      {hubTab === 'RULES' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[#262626] bg-[#0a0a0a] p-4">
            <h3 className="mb-3 font-display text-sm font-bold text-[#F0B90B]">Tier Comparison</h3>
            <div className="overflow-x-auto no-scrollbar">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-white/10 text-[#A0A0AA]">
                    <th className="pb-2 font-semibold">Duration</th>
                    <th className="pb-2 font-semibold">APR</th>
                    <th className="pb-2 font-semibold">Min Deposit</th>
                    <th className="pb-2 text-right font-semibold">Early Exit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-[#E2E2EA]">
                  {PACKAGES.map((pkg) => (
                    <tr key={pkg.code}>
                      <td className="whitespace-nowrap py-2.5 font-semibold">{pkg.months} Months</td>
                      <td className="py-2.5 font-bold text-[#F0B90B]">{pkg.roi}%</td>
                      <td className="py-2.5 font-mono-tabular">${pkg.minUsd}</td>
                      <td className="py-2.5 text-right font-semibold text-[#ff6b6b]">{penaltyPctLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#262626] bg-[#0a0a0a] p-4">
            <h3 className="font-display text-sm font-bold text-white">Key Vault Rules</h3>
            <ul className="space-y-2.5 text-xs leading-relaxed text-[#B4B4BE]">
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F0B90B]" />
                <span>
                  <strong className="text-white">Daily Profit Accrual:</strong> Active vaults earn yield every day
                  into your Daily Profit Balance. Tap <strong className="text-[#F0B90B]">Claim</strong> to transfer
                  unlocked earnings to your Available Balance.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3FE397]" />
                <span>
                  <strong className="text-white">Maturity Payout:</strong> When a vault completes its term, your
                  full principal plus return unlocks with zero fees.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff6b6b]" />
                <span>
                  <strong className="text-white">{penaltyPctLabel} Early Exit Penalty:</strong> Redeeming before
                  maturity deducts a flat <strong className="text-[#ff6b6b]">{penaltyPctLabel}</strong> penalty from
                  principal and forfeits unmatured vault profit.
                </span>
              </li>
            </ul>
            <button
              type="button"
              onClick={() => setHelpSheetOpen(true)}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] px-4 text-xs font-semibold text-[#D3C5AC] transition-colors hover:border-[#F0B90B]/50 hover:text-[#F0B90B]"
            >
              Open full plan guide
            </button>
          </div>
        </div>
      )}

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
                    setNotice({ type: 'err', text: err.message || 'Yield Hub subscription failed.' });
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
                      Keep in Yield Hub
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
