import React, { useEffect, useMemo, useState } from 'react';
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
  PlatformSettings,
  StakingDailyLog,
  StakingPosition,
  StakingProfitSummary,
  UserProfile,
} from '../types';
import { MCard } from './mobile/MobileUI';

interface StakingViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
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

const EMERGENCY_PENALTY_RATE = 0.005;

type PositionFilter = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'EMERGENCY_WITHDRAWN';
type LedgerTab = 'POSITIONS' | 'DAILY_LOGS';

const formatDailyRate = (val: number): string => {
  if (!Number.isFinite(val) || val <= 0) return '0.00';
  return val < 0.1 ? val.toFixed(3) : formatUsd(val);
};

export const StakingView: React.FC<StakingViewProps> = ({ user, onRefresh }) => {
  const [positions, setPositions] = useState<StakingPosition[]>([]);
  const [dailyLogs, setDailyLogs] = useState<StakingDailyLog[]>([]);
  const [profitSummary, setProfitSummary] = useState<StakingProfitSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPkg, setSelectedPkg] = useState<'6M' | '12M' | '24M' | '36M'>('12M');
  const [amount, setAmount] = useState('1000');
  const [profitDestination, setProfitDestination] = useState<'MAIN' | 'CLAIMABLE'>('MAIN');
  const [ledgerTab, setLedgerTab] = useState<LedgerTab>('POSITIONS');
  const [mobileSection, setMobileSection] = useState<'NEW_PLAN' | 'ACTIVE_PLAN' | 'DAILY_PROFIT'>('NEW_PLAN');
  const [statusFilter, setStatusFilter] = useState<PositionFilter>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [claimingAll, setClaimingAll] = useState(false);
  const [emergencyTarget, setEmergencyTarget] = useState<StakingPosition | null>(null);
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [movingClaimable, setMovingClaimable] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [penaltyRate, setPenaltyRate] = useState(EMERGENCY_PENALTY_RATE);
  const [withdrawProfitSheetOpen, setWithdrawProfitSheetOpen] = useState(false);
  const [investmentReviewOpen, setInvestmentReviewOpen] = useState(false);
  useHistoryOverlay(withdrawProfitSheetOpen, () => setWithdrawProfitSheetOpen(false), 'staking-withdraw-profit');
  useHistoryOverlay(investmentReviewOpen, () => setInvestmentReviewOpen(false), 'staking-review');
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
      const [posRes, setRes] = await Promise.all([
        apiFetch<{
          positions: StakingPosition[];
          dailyLogs?: StakingDailyLog[];
          profitSummary?: StakingProfitSummary;
        }>('/api/staking/positions'),
        apiFetch<{ settings: PlatformSettings }>('/api/public/settings').catch(() => ({ settings: null as any })),
      ]);
      setPositions(Array.isArray(posRes.positions) ? posRes.positions : []);
      setDailyLogs(Array.isArray(posRes.dailyLogs) ? posRes.dailyLogs : []);
      if (posRes.profitSummary) setProfitSummary(posRes.profitSummary);
      if (setRes?.settings && typeof setRes.settings.stakingEmergencyPenaltyRate === 'number') {
        setPenaltyRate(setRes.settings.stakingEmergencyPenaltyRate);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPositions().catch(() => {});
  }, []);

  const penaltyPctLabel = `${Number((penaltyRate * 100).toFixed(2))}%`;
  const activePkg = PACKAGES.find((p) => p.code === selectedPkg)!;
  const principalNum = Math.max(0, Number(amount || 0));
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
      setNotice({ type: 'err', text: err.message || 'Staking subscription failed.' });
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

  const handleConfirmEmergencyPayout = async () => {
    if (!emergencyTarget) return;
    setNotice(null);
    setEmergencyBusy(true);
    try {
      const res = await apiFetch<{
        penaltyAmount: number;
        netPrincipalReturned: number;
        unlockedProfitPaid: number;
        totalPayout: number;
      }>(`/api/staking/positions/${emergencyTarget.id}/emergency-payout`, {
        method: 'POST',
      });
      setNotice({
        type: 'ok',
        text: `Emergency payout completed for ${emergencyTarget.id}. Credited $${formatUsd(res.totalPayout)} USDT to Main Balance after ${penaltyPctLabel} penalty (-$${formatUsd(res.penaltyAmount)})${
          res.unlockedProfitPaid > 0 ? ` including +$${formatUsd(res.unlockedProfitPaid)} unlocked profit.` : '.'
        }`,
      });
      setEmergencyTarget(null);
      await Promise.all([loadPositions(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message || 'Unable to process emergency payout.' });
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

  const modalPrincipal = Number(emergencyTarget?.principal_amount || 0);
  const modalPenalty = Number((emergencyTarget?.emergency_penalty_amount ?? modalPrincipal * penaltyRate).toFixed(2));
  const modalNetPrincipal = Number((emergencyTarget?.emergency_net_principal ?? modalPrincipal - modalPenalty).toFixed(2));
  const modalUnlockedProfit = Number(emergencyTarget?.claimable_profit || 0);
  const modalLockedDaily = Number(emergencyTarget?.locked_daily_profit || 0);
  const modalTotalPayout = Number((modalNetPrincipal + modalUnlockedProfit).toFixed(2));

  return (
    <div className="space-y-4">
      {/* Compact Stake overview */}
      <section className="hidden">
        <MCard highlighted className="!p-3">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[13px] font-medium text-[#94a3b8]">Active Staking Balance</span>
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

      {/* Staking vault overview */}
      <section className="hidden lg:block border-b border-[#262626] pb-4 text-[#E2E2EA]">
        <div className="space-y-4 p-4">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#F0B90B]/25 bg-[#F0B90B]/10 text-[#F0B90B]">
                <Layers className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-bold tracking-tight text-[#E2E2EA] sm:text-xl">
                    Nepefy Staking Vaults
                  </h1>
                  <span className="rounded-full border border-[#3FE397]/25 bg-[#3FE397]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#3FE397]">
                    USDT
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#9B8F79] sm:text-xs">
                  Fixed-term yield · Daily accrual to Profit Balance · 30-day monthly unlocks
                </p>
              </div>
            </div>

            <div className="flex items-stretch gap-2 sm:shrink-0">
              <div className="flex-1 rounded-md border border-[#262626] bg-[#0a0a0a] px-3 py-2 sm:flex-none">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#9B8F79]">Main</div>
                <div className="mt-0.5 font-mono-tabular text-xs font-bold text-[#E2E2EA]">
                  ${formatUsd(user.main_balance)}
                </div>
              </div>
              <div className="flex-1 rounded-md border border-[#F0B90B]/20 bg-[#F0B90B]/[0.06] px-3 py-2 sm:flex-none">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wide text-[#9B8F79]">
                      Claimable
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xs font-bold text-[#F0B90B]">
                      ${formatUsd(user.claimable_balance)}
                    </div>
                  </div>
                  {user.claimable_balance > 0 && (
                    <button
                      type="button"
                      onClick={handleMoveClaimableToMain}
                      disabled={movingClaimable}
                      className="shrink-0 rounded-md border border-[#F0B90B]/30 bg-[#F0B90B]/10 px-2 py-1 text-[10px] font-semibold text-[#F0B90B] transition-colors hover:bg-[#F0B90B]/20 disabled:opacity-60"
                    >
                      {movingClaimable ? 'Moving…' : 'Move'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Profit balance + vault metrics */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Profit balance */}
            <div className="relative order-1 flex flex-col justify-between gap-3 rounded-lg border border-[#262626] bg-[#0a0a0a] p-4 lg:order-2 lg:col-span-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9B8F79]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        portfolioMetrics.unlockedProfit > 0 ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'
                      }`}
                    />
                    Global Profit Balance
                  </div>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      portfolioMetrics.unlockedProfit > 0
                        ? 'border-[#3FE397]/25 bg-[#3FE397]/10 text-[#3FE397]'
                        : 'border-[#F0B90B]/25 bg-[#F0B90B]/10 text-[#F0B90B]'
                    }`}
                  >
                    {portfolioMetrics.unlockedProfit > 0 ? 'Ready' : 'Accruing'}
                  </span>
                </div>

                <div className="mt-1.5 font-mono-tabular text-3xl font-bold tracking-tight text-[#3FE397]">
                  ${formatUsd(portfolioMetrics.totalProfitBalance)}
                </div>

                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <div className="rounded-md border border-[#262626] bg-[#0d0d0d] px-2.5 py-1.5">
                    <div className="flex items-center gap-1 text-[10px] text-[#9B8F79]">
                      <Lock className="h-3 w-3 text-[#F0B90B]" />
                      Locked
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xs font-bold text-[#F0B90B]">
                      ${formatUsd(portfolioMetrics.lockedDailyProfit)}
                    </div>
                  </div>
                  <div className="rounded-md border border-[#262626] bg-[#0d0d0d] px-2.5 py-1.5">
                    <div className="flex items-center gap-1 text-[10px] text-[#9B8F79]">
                      <Unlock className="h-3 w-3 text-[#3FE397]" />
                      Unlocked
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xs font-bold text-[#3FE397]">
                      ${formatUsd(portfolioMetrics.unlockedProfit)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
                  onClick={handleClaimAllUnlocked}
                  className={`flex h-10 w-full items-center justify-center gap-2 rounded-md text-xs font-bold transition-colors ${
                    portfolioMetrics.unlockedProfit > 0
                      ? 'bg-[#3FE397] text-[#000000] hover:bg-[#5BEBA9]'
                      : 'cursor-not-allowed border border-[#1f1f1f] bg-white/[0.03] font-medium text-[#9B8F79]'
                  }`}
                >
                  {portfolioMetrics.unlockedProfit > 0 ? (
                    <>
                      <Unlock className="h-3.5 w-3.5" />
                      <span>
                        {claimingAll
                          ? 'Withdrawing Monthly Profit...'
                          : `Withdraw Monthly Profit (+$${formatUsd(portfolioMetrics.unlockedProfit)})`}
                      </span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      <span>
                        {portfolioMetrics.soonestUnlockDays > 0
                          ? `Next unlock in ${portfolioMetrics.soonestUnlockDays} day${
                              portfolioMetrics.soonestUnlockDays === 1 ? '' : 's'
                            }`
                          : 'Unlocks every 30 days'}
                      </span>
                    </>
                  )}
                </button>

                {portfolioMetrics.unlockedProfit <= 0 && portfolioMetrics.soonestUnlockDays > 0 && (
                  <div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#171717]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#F0B90B] to-[#3FE397] transition-[width] duration-500"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(
                              4,
                              ((30 - Math.min(29, portfolioMetrics.soonestUnlockDays)) / 30) * 100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[10px] font-mono-tabular text-[#9B8F79]">
                      <span>Day {Math.max(1, 30 - portfolioMetrics.soonestUnlockDays)} of 30</span>
                      <span className="text-[#F0B90B]">{portfolioMetrics.soonestUnlockDays}d left</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Vault metrics (Desktop) */}
            <div className="hidden lg:grid order-2 grid-cols-2 gap-2.5 sm:grid-cols-4 lg:order-1 lg:col-span-7 lg:grid-cols-2">
              {[
                {
                  label: 'Active Staked',
                  value: `$${formatUsd(portfolioMetrics.activePrincipal)}`,
                  meta: `${portfolioMetrics.activeCount} vault${portfolioMetrics.activeCount === 1 ? '' : 's'}`,
                  icon: Wallet,
                  iconClass: 'border-[#4A4D55]/40 bg-white/[0.04] text-[#C9CDD4]',
                  valueClass: 'text-[#E2E2EA]',
                },
                {
                  label: 'Daily Accrual',
                  value: `+$${formatDailyRate(portfolioMetrics.dailyRateTotal)}/d`,
                  meta: 'Daily at 12:00 AM',
                  icon: TrendingUp,
                  iconClass: 'border-[#3FE397]/25 bg-[#3FE397]/10 text-[#3FE397]',
                  valueClass: 'text-[#3FE397]',
                },
                {
                  label: 'Monthly Rate',
                  value: `+$${formatUsd(portfolioMetrics.monthlyRateTotal)}/mo`,
                  meta:
                    portfolioMetrics.readyCount > 0
                      ? `${portfolioMetrics.readyCount} ready to withdraw`
                      : portfolioMetrics.soonestUnlockDays > 0
                      ? `Unlock in ${portfolioMetrics.soonestUnlockDays}d`
                      : '30-day cycle',
                  icon: Calendar,
                  iconClass: 'border-[#F0B90B]/25 bg-[#F0B90B]/10 text-[#F0B90B]',
                  valueClass: 'text-[#F0B90B]',
                },
                {
                  label: 'Total Withdrawn',
                  value: `+$${formatUsd(portfolioMetrics.totalProfitPaid)}`,
                  meta: `${portfolioMetrics.totalMonthsPaid} payouts · ${penaltyPctLabel} exit`,
                  icon: CheckCircle2,
                  iconClass: 'border-[#4A4D55]/40 bg-white/[0.04] text-[#C9CDD4]',
                  valueClass: 'text-[#E2E2EA]',
                },
              ].map((metric) => {
                const Icon = metric.icon;
                return (
                  <div
                    key={metric.label}
                    className="rounded-md border border-[#262626] bg-[#0a0a0a] p-3"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-md border ${metric.iconClass}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="text-[10px] font-medium uppercase tracking-wide text-[#9B8F79]">
                        {metric.label}
                      </span>
                    </div>
                    <div
                      className={`mt-2 font-mono-tabular text-base font-bold leading-tight ${metric.valueClass}`}
                    >
                      {metric.value}
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#9B8F79]">{metric.meta}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {notice && (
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

      {/* Mobile 3-Tab Switcher (< 1024px) */}
      <div
        className="lg:hidden grid grid-cols-3 gap-1 bg-surface-low border border-outline-variant rounded-xl p-1"
        role="tablist"
        aria-label="Investment Plan Views"
      >
        {(
          [
            { key: 'NEW_PLAN', label: 'New Plan', ledger: null },
            { key: 'ACTIVE_PLAN', label: 'Active Plan', ledger: 'POSITIONS' },
            { key: 'DAILY_PROFIT', label: 'Daily Profit', ledger: 'DAILY_LOGS' },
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
              className={`py-2 px-3 rounded-lg text-[12px] leading-[16px] transition-all ${
                active
                  ? 'bg-primary-container text-on-primary-fixed font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface font-medium'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Mobile New Plan View (< 1024px) */}
      {mobileSection === 'NEW_PLAN' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (principalNum < 50) return;
            setNotice(null);
            setInvestmentReviewOpen(true);
          }}
          className="lg:hidden space-y-6"
        >
          {/* Simple Summary Card */}
          <section className="bg-surface-low border border-outline-variant rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[12px] leading-[16px] text-on-surface-variant">Your Balance</p>
                <p className="text-[20px] leading-[26px] font-bold tracking-[-0.015em] text-on-surface mt-0.5 font-mono-tabular">
                  ${formatUsd(user.main_balance)}
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 bg-secondary/15 text-secondary px-3 py-1.5 rounded-full shrink-0">
                <span
                  className="material-symbols-outlined text-base"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  verified_user
                </span>
                <span className="text-[12px] leading-[16px] font-medium">100% Safe</span>
              </div>
            </div>
            <div className="border-t border-outline-variant pt-2.5 flex items-center justify-between text-[11px] leading-[14px] text-on-surface-variant">
              <span>Available to Invest</span>
              <span>Min: $50 • 30-Day Unlock</span>
            </div>
          </section>

          {/* Choose Your Plan Section */}
          <section className="space-y-3">
            <h2 className="text-[15px] leading-[20px] font-semibold text-on-surface">Choose Your Plan</h2>
            <div className="grid grid-cols-2 gap-3">
              {PACKAGES.map((pkg) => {
                const active = pkg.code === selectedPkg;
                const termProfitPct = Number(((pkg.roi * pkg.months) / 12).toFixed(0));
                const metaMap: Record<typeof pkg.code, { icon: string; badge: string }> = {
                  '6M': { icon: 'schedule', badge: 'Short Term' },
                  '12M': { icon: 'calendar_month', badge: 'Most Popular' },
                  '24M': { icon: 'calendar_month', badge: 'High Growth' },
                  '36M': { icon: 'event_available', badge: 'Max Profit' },
                };
                const meta = metaMap[pkg.code];
                return (
                  <button
                    key={pkg.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedPkg(pkg.code)}
                    className={`relative text-left rounded-xl p-4 flex flex-col justify-between min-h-[128px] active:scale-95 transition-all duration-150 ${
                      active
                        ? 'bg-surface-container border-2 border-primary-container hover:bg-surface-high'
                        : 'bg-surface-low border border-outline-variant hover:bg-surface-container'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`material-symbols-outlined text-xl ${
                          active ? 'text-primary-container' : 'text-on-surface-variant'
                        }`}
                      >
                        {meta.icon}
                      </span>
                      {active && (
                        <span className="flex w-5 h-5 rounded-full bg-primary-container text-on-primary-container items-center justify-center">
                          <span className="material-symbols-outlined text-sm font-bold">check</span>
                        </span>
                      )}
                    </div>
                    <div className="mt-3">
                      <p className="text-[14px] leading-[20px] font-semibold tracking-[-0.01em] text-on-surface">
                        {pkg.months} Months
                      </p>
                      <p className="text-[14px] leading-[20px] font-semibold text-secondary mt-0.5">
                        +{termProfitPct}% Profit
                      </p>
                      <p
                        className={`text-[12px] leading-[16px] mt-1 ${
                          pkg.code === '12M' && active ? 'text-primary' : 'text-on-surface-variant'
                        }`}
                      >
                        {meta.badge}
                      </p>
                      <p className="text-[11px] leading-[14px] text-on-surface-variant mt-0.5 font-mono-tabular">
                        ~{(pkg.roi / 360).toFixed(3)}% / day
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Enter Amount Section */}
          <section className="space-y-3">
            <h2 className="text-[15px] leading-[20px] font-semibold text-on-surface">Enter Amount</h2>
            <div className="relative flex items-center bg-surface-container border border-outline-variant focus-within:border-primary-container rounded-lg h-14 px-4 transition-colors">
              <input
                aria-label="Investment amount in USDT"
                type="number"
                min="50"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-transparent border-0 p-0 text-[14px] leading-[20px] font-semibold font-mono-tabular text-on-surface focus:outline-none focus:ring-0"
              />
              <div className="flex items-center gap-3 shrink-0 ml-2">
                <span className="text-[14px] leading-[20px] font-semibold text-on-surface-variant">USDT</span>
                <button
                  type="button"
                  onClick={() => setAmount(String(Math.max(0, Math.floor(user.main_balance * 100) / 100)))}
                  className="text-[14px] leading-[20px] font-semibold text-primary-container hover:text-primary active:scale-95 transition-transform"
                >
                  MAX
                </button>
              </div>
            </div>

            {/* Quick-tap amount buttons */}
            <div className="grid grid-cols-4 gap-2">
              {[50, 100, 500, 1000].map((preset) => {
                const isSelected = Number(amount) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmount(String(preset))}
                    className={`h-10 rounded-lg border text-[14px] leading-[20px] font-semibold active:scale-95 transition-all ${
                      isSelected
                        ? 'bg-surface-container border-primary-container text-primary-container hover:bg-surface-high'
                        : 'bg-surface-low border-outline-variant text-on-surface hover:bg-surface-container'
                    }`}
                  >
                    ${preset.toLocaleString()}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Simple "Your Return" Preview Box */}
          <section className="bg-surface-low border border-outline-variant rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[14px] leading-[20px] text-on-surface-variant">Your Return</span>
              <span className="text-[12px] leading-[16px] font-medium bg-secondary/15 text-secondary px-2.5 py-1 rounded-full font-mono-tabular">
                +${formatUsd(totalYield)} Profit
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex-1 bg-surface-container rounded-lg p-3">
                <p className="text-[12px] leading-[16px] text-on-surface-variant">You Put</p>
                <p className="text-[14px] leading-[20px] font-semibold text-on-surface mt-0.5 font-mono-tabular">
                  ${formatUsd(principalNum)}
                </p>
              </div>
              <span className="material-symbols-outlined text-on-surface-variant shrink-0">arrow_forward</span>
              <div className="flex-1 bg-surface-container rounded-lg p-3">
                <p className="text-[12px] leading-[16px] text-on-surface-variant">You Get</p>
                <p className="text-[14px] leading-[20px] font-semibold text-secondary mt-0.5 font-mono-tabular">
                  ${formatUsd(maturityTotal)}
                </p>
              </div>
            </div>
            <div className="border-t border-outline-variant pt-3 grid grid-cols-2 gap-3">
              <div>
                <p className="text-[12px] leading-[16px] text-on-surface-variant">Daily Profit</p>
                <p className="text-[13px] leading-[18px] font-semibold text-secondary mt-0.5 font-mono-tabular">
                  +${formatDailyRate(dailyPayout)} / day
                </p>
              </div>
              <div>
                <p className="text-[12px] leading-[16px] text-on-surface-variant">Maturity Date</p>
                <p className="text-[13px] leading-[18px] font-semibold text-on-surface mt-0.5 tabular-nums">
                  {(() => {
                    const d = new Date();
                    d.setMonth(d.getMonth() + activePkg.months);
                    return d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' });
                  })()}
                </p>
              </div>
              <div>
                <p className="text-[12px] leading-[16px] text-on-surface-variant">Principal</p>
                <p className="text-[13px] leading-[18px] font-semibold text-on-surface mt-0.5">100% Protected</p>
              </div>
            </div>
          </section>

          {/* Primary CTA */}
          <section className="space-y-3 pt-1">
            <button
              type="submit"
              disabled={busy || principalNum < 50}
              className="w-full h-12 rounded-lg bg-primary-container text-on-primary-fixed text-[14px] leading-[20px] font-semibold flex items-center justify-center hover:bg-primary disabled:opacity-50 active:scale-95 transition-all duration-150"
            >
              {busy ? 'Starting Plan...' : 'Start Plan Now'}
            </button>
            <div className="flex items-center justify-center gap-1.5 text-on-surface-variant">
              <span
                className="material-symbols-outlined text-base text-secondary"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                lock
              </span>
              <span className="text-[12px] leading-[16px]">Safe &amp; Protected • Withdraw Anytime</span>
            </div>
          </section>
        </form>
      )}

      {/* Mobile Active Plan View (< 1024px) */}
      {mobileSection === 'ACTIVE_PLAN' && (
        <div className="lg:hidden flex flex-col gap-4">
          {/* 1. Summary Balance & Profit Card */}
          <section className="bg-surface-low border border-outline-variant rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-[14px] leading-[20px] text-on-surface-variant">Your Active Summary</span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-container/15 text-secondary text-[12px] leading-[16px] font-medium">
                <span
                  className="material-symbols-outlined text-[16px]"
                  style={{ fontVariationSettings: "'FILL' 1" }}
                >
                  verified_user
                </span>
                100% Safe
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="flex flex-col gap-1">
                <span className="text-[12px] leading-[16px] text-on-surface-variant">Total Invested</span>
                <span className="text-[20px] leading-[26px] font-bold tracking-[-0.015em] text-on-surface tabular-nums font-mono-tabular">
                  ${formatUsd(portfolioMetrics.activePrincipal)}
                </span>
              </div>
              <div className="flex flex-col gap-1 items-end text-right">
                <span className="text-[12px] leading-[16px] text-on-surface-variant">Total Profit Earned</span>
                <span className="text-[20px] leading-[26px] font-bold tracking-[-0.015em] text-secondary tabular-nums font-mono-tabular">
                  +${formatUsd(portfolioMetrics.totalProfitPaid + portfolioMetrics.totalProfitBalance)}
                </span>
              </div>
            </div>
          </section>

          {/* 2. Active Plan Cards */}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[14px] leading-[20px] font-semibold text-on-surface">
                Your Plans ({positions.filter((pos) => pos.status === 'ACTIVE').length})
              </h2>
              <span className="text-[12px] leading-[16px] text-on-surface-variant">Auto-earning daily</span>
            </div>

            {positions.filter((pos) => pos.status === 'ACTIVE').length === 0 ? (
              <div className="bg-surface-low border border-outline-variant rounded-xl p-6 text-center space-y-2">
                <p className="text-[14px] font-semibold text-on-surface">No active plans yet</p>
                <p className="text-[12px] text-on-surface-variant">
                  Start an investment plan to earn daily profits automatically.
                </p>
              </div>
            ) : (
              positions
                .filter((pos) => pos.status === 'ACTIVE')
                .map((pos) => {
                  const termProfitPct = Number(((pos.annual_roi_pct * pos.duration_months) / 12).toFixed(0));
                  const maturityReturn = Number(
                    (pos.principal_amount * (1 + (pos.annual_roi_pct / 100) * (pos.duration_months / 12))).toFixed(2)
                  );
                  const monthsPaid = Number(
                    pos.months_paid ?? Math.min(pos.duration_months, (pos.quarters_paid || 0) * 3)
                  );
                  const pctComplete = Math.min(100, Math.round((monthsPaid / Math.max(1, pos.duration_months)) * 100));
                  const monthsLeft = Math.max(0, pos.duration_months - monthsPaid);
                  const monthlyEst = Number(
                    (pos.monthly_profit ?? (pos.principal_amount * (pos.annual_roi_pct / 100)) / 12).toFixed(2)
                  );
                  const claimableAmt = Number(pos.claimable_profit || 0);
                  const canClaim = Boolean(pos.can_claim && claimableAmt > 0);
                  const isBusyClaim = claimingId === pos.id;

                  return (
                    <article
                      key={`mob-active-${pos.id}`}
                      className="bg-surface-low border border-outline-variant rounded-xl p-4 flex flex-col gap-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className="w-9 h-9 rounded-lg bg-primary-container/15 text-primary flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[20px]">
                              {pos.package_code === '6M' ? 'bolt' : 'calendar_month'}
                            </span>
                          </div>
                          <h3 className="text-[15px] leading-[20px] font-semibold text-on-surface">
                            {pos.duration_months} Months Plan
                          </h3>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-secondary-container/15 text-secondary text-[12px] leading-[16px] font-medium shrink-0">
                          +{termProfitPct}% Profit
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 bg-surface-container rounded-lg p-3">
                        <div className="flex flex-col gap-1">
                          <span className="text-[12px] leading-[16px] text-on-surface-variant">You Put</span>
                          <span className="text-[14px] leading-[20px] font-semibold text-on-surface tabular-nums font-mono-tabular">
                            ${formatUsd(pos.principal_amount)}
                          </span>
                        </div>
                        <div className="flex flex-col gap-1 items-end text-right">
                          <span className="text-[12px] leading-[16px] text-on-surface-variant">You Will Get</span>
                          <span className="text-[14px] leading-[20px] font-semibold text-secondary tabular-nums font-mono-tabular">
                            ${formatUsd(maturityReturn)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between text-[12px] leading-[16px]">
                          <span className="text-on-surface">
                            {monthsPaid} of {pos.duration_months} Months
                          </span>
                          <span className="text-primary font-medium">{pctComplete}% complete</span>
                        </div>
                        <div className="w-full h-2.5 bg-surface-highest rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary-container rounded-full transition-all"
                            style={{ width: `${pctComplete}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        {monthsLeft <= 1 && monthsPaid > 0 ? (
                          <div className="flex items-center gap-1.5 text-[12px] leading-[16px] text-on-surface-variant">
                            <span className="material-symbols-outlined text-[16px] text-primary">check_circle</span>
                            <span>
                              Status: <strong className="text-on-surface font-medium">Almost Done • 1 Month Left</strong>
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-[12px] leading-[16px] text-on-surface-variant">
                            <span className="material-symbols-outlined text-[16px] text-secondary">schedule</span>
                            <span>
                              Next Profit: <strong className="text-secondary font-medium">+${formatUsd(monthlyEst)}</strong>{' '}
                              {typeof pos.days_until_next_payout === 'number' && pos.days_until_next_payout > 0
                                ? `in ${pos.days_until_next_payout} days`
                                : 'soon'}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setEmergencyTarget(pos)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#ff3b3b]/12 border border-[#ff3b3b]/35 text-[#ff3b3b] hover:bg-[#ff3b3b]/20 text-[11px] font-semibold shrink-0 active:scale-95 transition-all"
                        >
                          <span className="material-symbols-outlined text-[13px]">warning</span>
                          <span>Early Exit</span>
                        </button>
                      </div>

                      {canClaim && (
                        <button
                          type="button"
                          disabled={isBusyClaim}
                          onClick={() => handleClaimMonthlyProfit(pos)}
                          className="w-full h-11 rounded-lg bg-surface-container border border-outline-variant text-[14px] leading-[20px] font-semibold text-on-surface hover:bg-surface-high disabled:opacity-50 active:scale-[0.98] transition-all"
                        >
                          {isBusyClaim ? 'Withdrawing...' : `Withdraw Profit (+$${formatUsd(claimableAmt)})`}
                        </button>
                      )}
                    </article>
                  );
                })
            )}
          </section>

          {/* 3. Bottom CTA */}
          <section className="flex flex-col items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setMobileSection('NEW_PLAN')}
              className="w-full h-12 rounded-lg bg-primary-container text-on-primary-fixed text-[14px] leading-[20px] font-bold flex items-center justify-center gap-1.5 hover:bg-primary active:scale-[0.98] transition-all"
            >
              + Start New Plan
            </button>
            <p className="text-[12px] leading-[16px] text-on-surface-variant flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[15px] text-secondary">lock</span>
              Safe &amp; Protected • Withdraw Anytime
            </p>
          </section>
        </div>
      )}

      {/* Mobile Daily Profit View (< 1024px) */}
      {mobileSection === 'DAILY_PROFIT' && (
        <div className="lg:hidden space-y-6">
          {/* Today's Profit Summary Card */}
          <section className="bg-surface-low border border-outline-variant/50 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[14px] leading-[20px] text-on-surface-variant font-medium">
                Today&apos;s Profit
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary/15 text-secondary text-[11px] leading-[14px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-secondary" />
                Auto-Credited
              </span>
            </div>

            <div className="space-y-1">
              <div className="text-[24px] leading-[30px] font-bold text-secondary tabular-nums tracking-[-0.02em] font-mono-tabular">
                +${formatDailyRate(portfolioMetrics.dailyRateTotal)}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px] leading-[16px] text-on-surface-variant">
                <span>
                  Total Daily Profit Earned:{' '}
                  <strong className="text-on-surface font-semibold tabular-nums font-mono-tabular">
                    +${formatUsd(portfolioMetrics.totalProfitPaid + portfolioMetrics.totalProfitBalance)}
                  </strong>
                </span>
                <span className="text-on-surface-variant">
                  From {portfolioMetrics.activeCount} Active Plan{portfolioMetrics.activeCount === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
              onClick={() => {
                setWithdrawProfitSheetOpen(true);
              }}
              className="w-full h-12 rounded-lg bg-primary-container text-on-primary-fixed text-[14px] leading-[20px] font-semibold flex items-center justify-center gap-2 hover:bg-primary disabled:opacity-50 active:scale-95 transition-transform duration-150"
            >
              <span className="material-symbols-outlined text-[20px]">account_balance_wallet</span>
              <span>
                {claimingAll
                  ? 'Withdrawing...'
                  : portfolioMetrics.unlockedProfit > 0
                    ? `Withdraw Profit (+$${formatUsd(portfolioMetrics.unlockedProfit)})`
                    : 'Withdraw Profit'}
              </span>
            </button>
          </section>

          {/* Recent Daily Profits */}
          <section className="space-y-3">
            <div className="flex items-baseline justify-between px-1">
              <h2 className="text-[14px] leading-[20px] font-semibold text-on-surface">Recent Daily Profits</h2>
              <span className="text-[12px] leading-[16px] text-on-surface-variant">Auto-added every day</span>
            </div>

            {groupedDailyLogs.length === 0 ? (
              <div className="bg-surface-low border border-outline-variant/40 rounded-xl p-6 text-center space-y-1.5">
                <p className="text-[14px] font-semibold text-on-surface">No daily profits yet</p>
                <p className="text-[12px] text-on-surface-variant">
                  Daily profits are auto-added every day once your plan is active.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {groupedDailyLogs.slice(0, 15).map((grp, idx) => {
                  const now = new Date();
                  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
                    now.getDate()
                  ).padStart(2, '0')}`;
                  const yest = new Date(now);
                  yest.setDate(now.getDate() - 1);
                  const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(
                    yest.getDate()
                  ).padStart(2, '0')}`;
                  const shortDate = grp.dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
                  const dayTitle =
                    grp.dayKey === todayKey
                      ? `Today (${shortDate})`
                      : grp.dayKey === yestKey
                        ? `Yesterday (${shortDate})`
                        : shortDate;
                  const planCount = grp.planIds.size;
                  const breakdownEntries = Object.entries(grp.byPkg);

                  return (
                    <div
                      key={grp.dayKey}
                      className="bg-surface-low border border-outline-variant/40 rounded-xl px-4 py-3 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-full bg-secondary/15 text-secondary flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-[20px]">trending_up</span>
                          </div>
                          <div>
                            <p className="text-[14px] leading-[20px] font-semibold text-on-surface">{dayTitle}</p>
                            <p className="text-[12px] leading-[16px] text-on-surface-variant">
                              From {planCount} Plan{planCount === 1 ? '' : 's'}
                            </p>
                          </div>
                        </div>
                        <span className="text-[14px] leading-[20px] font-semibold text-secondary tabular-nums font-mono-tabular">
                          +${formatDailyRate(grp.total)}
                        </span>
                      </div>

                      {idx === 0 && breakdownEntries.length > 0 && (
                        <div className="pt-2 border-t border-outline-variant/30 flex flex-wrap items-center justify-between gap-2 text-[12px] leading-[16px] text-on-surface-variant">
                          {breakdownEntries.map(([label, amt]) => (
                            <span key={label}>
                              {label}:{' '}
                              <span className="text-secondary tabular-nums font-mono-tabular">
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

          <div className="flex items-center justify-center gap-2 py-2 text-[12px] leading-[16px] text-on-surface-variant">
            <span className="material-symbols-outlined text-[16px] text-secondary">verified_user</span>
            <span>Safe &amp; Protected • Withdraw Anytime</span>
          </div>
        </div>
      )}

      {/* Plan selection and subscription */}
      <div className="hidden lg:grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Plan selection */}
        <div className="lg:col-span-8 lg:order-2 flex flex-col justify-between space-y-5">
          {/* Compact mobile term selector */}
          <div className="lg:hidden space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#E2E2EA]">Choose a staking plan</h2>
                <p className="mt-0.5 text-[10px] text-[#9B8F79]">Select a term to view its estimated returns</p>
              </div>
              <span className="shrink-0 text-[10px] text-[#9B8F79]">Min $50</span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {PACKAGES.map((pkg) => {
                const active = pkg.code === selectedPkg;
                return (
                  <button
                    key={pkg.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedPkg(pkg.code)}
                    className={`rounded-md border px-1.5 py-2 text-center transition-colors ${
                      active
                        ? 'border-[#F0B90B] bg-[#171717]'
                        : 'border-[#262626] bg-[#0a0a0a] hover:border-[#4A4D55]'
                    }`}
                  >
                    <span className={`block text-xs font-semibold ${active ? 'text-[#F0B90B]' : 'text-[#E2E2EA]'}`}>
                      {pkg.code}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-[#9B8F79]">{pkg.roi}% APR</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-3 border-b border-[#262626] pb-2 text-[10px] text-[#9B8F79]">
              <span>{activePkg.months} months · 30-day profit unlock</span>
              <span className="shrink-0 font-mono-tabular text-[#3FE397]">
                +${formatDailyRate(dailyPayout)}/day
              </span>
            </div>
          </div>

          <div className="hidden lg:block border border-[#262626] rounded-lg bg-[#0a0a0a] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[#262626]">
              <div>
                <h2 className="text-base font-semibold text-[#E2E2EA]">Select Fixed-Term Staking Plan</h2>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  Daily profit adds automatically to Profit Balance · Full cycle unlocks every 30 days
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-[#9B8F79]">USDT · Min $50.00</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {PACKAGES.map((pkg) => {
                const active = pkg.code === selectedPkg;
                const estMonthlyExact = (principalNum * (pkg.roi / 100)) / 12;
                const estMonthly = Number(estMonthlyExact.toFixed(2));
                const estDaily = estMonthlyExact / 30;
                return (
                  <button
                    key={pkg.code}
                    type="button"
                    onClick={() => setSelectedPkg(pkg.code)}
                    className={`text-left p-3.5 rounded-lg border transition-colors duration-150 ${
                      active
                        ? 'border-[#F0B90B] bg-[#171717] text-[#E2E2EA]'
                        : 'border-[#262626] bg-[#0d0d0d] text-[#E2E2EA] hover:border-[#4A4D55] hover:bg-[#171717]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#E2E2EA]">
                        {pkg.label}
                      </span>
                      <span
                        className={`text-xs font-mono-tabular font-bold ${
                          active ? 'text-[#F0B90B]' : 'text-[#9B8F79]'
                        }`}
                      >
                        {pkg.code}
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-baseline justify-between gap-2">
                      <div>
                        <span className={`text-3xl font-bold font-mono-tabular ${active ? 'text-[#F0B90B]' : 'text-[#E2E2EA]'}`}>
                          {pkg.roi}%
                        </span>
                        <span className="ml-1.5 text-xs text-[#9B8F79]">APR</span>
                      </div>
                      <div className="text-right font-mono-tabular">
                        <div className="text-sm font-bold text-[#3FE397]">
                          +${formatDailyRate(estDaily)}/day
                        </div>
                        <div className="text-xs text-[#9B8F79]">
                          +${formatUsd(estMonthly)}/mo
                        </div>
                      </div>
                    </div>

                    <div
                      className="mt-3 pt-2.5 border-t border-[#262626] flex items-center justify-between text-xs text-[#9B8F79]"
                    >
                      <span>{pkg.audience}</span>
                      <span className="font-mono-tabular">{pkg.months} monthly unlocks</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Staking rules stay available without pushing the subscribe form down. */}
          <details className="group overflow-hidden rounded-lg border border-[#262626] bg-[#0a0a0a]">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-xs">
              <span className="font-semibold text-[#E2E2EA]">How staking works</span>
              <span className="text-right text-[10px] text-[#9B8F79]">
                Daily accrual · 30-day unlock · {penaltyPctLabel} early exit
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#9B8F79] transition-transform group-open:rotate-180" />
            </summary>
            <div className="grid grid-cols-1 divide-y divide-[#262626] border-t border-[#262626] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="p-3 space-y-1">
              <div className="text-xs font-semibold text-[#E2E2EA]">01. Daily Profit Accrual</div>
              <p className="text-xs text-[#9B8F79] leading-relaxed">
                Every night at 12:00 AM, daily APR yield is added automatically to your global Profit Balance across all vaults.
              </p>
            </div>
            <div className="p-3 space-y-1">
              <div className="text-xs font-semibold text-[#E2E2EA]">02. Monthly Unlock Rule</div>
              <p className="text-xs text-[#9B8F79] leading-relaxed">
                Daily staking rewards stay visible in Profit Balance (locked mid-month) and unlock for withdrawal every 30 days.
              </p>
            </div>
            <div className="p-3 space-y-1">
              <div className="text-xs font-semibold text-[#E2E2EA]">03. Instant Exit Policy</div>
              <p className="text-xs text-[#9B8F79] leading-relaxed">
                Need principal before term maturity? Trigger Emergency Payout anytime with a flat {penaltyPctLabel} exit fee.
              </p>
            </div>
            </div>
          </details>
        </div>

        {/* Subscribe form */}
        <form
          onSubmit={handleSubscribe}
          className="lg:col-span-4 lg:order-1 lg:sticky lg:top-20 border border-[#262626] rounded-lg bg-[#0a0a0a] p-3.5 lg:p-4 flex flex-col justify-between space-y-4"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3.5 border-b border-[#262626]">
              <div>
                <h2 className="text-base font-semibold text-[#E2E2EA]">
                  Subscribe · {activePkg.code} Vault
                </h2>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  {activePkg.roi}% fixed APR · {activePkg.months} monthly unlocks
                </p>
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[#F0B90B]">
                {activePkg.months} Months
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="stake-amount-input" className="font-medium text-[#D3C5AC]">
                  Stake Amount (USDT)
                </label>
                <span className="text-[#3FE397] font-semibold font-mono-tabular">
                  Avail: ${formatUsd(user.main_balance)}
                </span>
              </div>

              <input
                id="stake-amount-input"
                type="number"
                min="50"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-11 px-3.5 text-base font-semibold font-mono-tabular bg-[#171717] border border-[#262626] text-[#E2E2EA] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />

            </div>

            {/* Clean Hairline Yield & Policy Breakdown */}
            <div className="border-t border-[#262626] pt-3 divide-y divide-[#262626] text-xs">
              <div className="py-2 flex justify-between items-center">
                <span className="text-[#9B8F79]">Subscription Date</span>
                <span className="font-mono-tabular font-medium text-[#E2E2EA]">
                  {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · First accrual +24h
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#9B8F79]">Daily Profit (to Profit Balance)</span>
                <span className="font-mono-tabular font-bold text-[#3FE397]">
                  +${formatDailyRate(dailyPayout)} / day
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#9B8F79]">Monthly Unlock (Every 30 days)</span>
                <span className="font-mono-tabular font-bold text-[#F0B90B]">
                  +${formatUsd(monthlyPayout)} / mo
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#9B8F79]">Total Term Profit ({activePkg.months} mo)</span>
                <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                  +${formatUsd(totalYield)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#9B8F79]">Maturity Total Return</span>
                <span className="font-mono-tabular font-bold text-[#E2E2EA]">
                  ${formatUsd(maturityTotal)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#9B8F79]">Emergency Exit ({penaltyPctLabel} Fee)</span>
                <span className="font-mono-tabular text-[#F0B90B] font-medium">
                  -${formatUsd(previewEmergencyPenalty)} fee → ${formatUsd(previewEmergencyNet)} net
                </span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || principalNum < 50}
            className="w-full h-11 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <span>
              {busy ? 'Locking Allocation...' : `Confirm & Stake $${formatUsd(principalNum)} USDT`}
            </span>
            {!busy && <ArrowUpRight className="w-4 h-4" />}
          </button>
        </form>
      </div>

      {/* Vault positions and profit history */}
      <section className="hidden lg:block space-y-3">
        <div className="rounded-lg border border-[#262626] bg-[#0a0a0a] p-3">
          <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[#E2E2EA]">Vault activity</h2>
              <p className="mt-0.5 text-[10px] text-[#9B8F79]">Manage positions and profit history</p>
            </div>
            <div
              role="tablist"
              aria-label="Staking activity"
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
                  aria-label="Search staking positions"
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
                    ? 'No staking positions yet. Subscribe above to receive daily staking rewards.'
                    : 'No staking positions match the selected filter.'}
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
                            onClick={() => setEmergencyTarget(pos)}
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
                          ? 'No staking positions yet. Subscribe above to receive daily staking rewards.'
                          : 'No staking positions match the selected filter.'}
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
                                  onClick={() => setEmergencyTarget(pos)}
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
                    setNotice({ type: 'err', text: err.message || 'Staking subscription failed.' });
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

      {emergencyTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0a0a0a] border border-[#262626] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#262626] bg-[#ff3b3b]/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#ff3b3b]/20 text-[#ff3b3b] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#E2E2EA]">Emergency Vault Payout</h3>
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
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F0B90B]/10 border border-[#F0B90B]/30 text-[#E2E2EA]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#F0B90B]" />
                <span>
                  Withdrawing principal before term maturity closes the vault permanently and deducts a{' '}
                  <strong>{penaltyPctLabel} emergency exit penalty</strong> from your locked principal.
                  {modalLockedDaily > 0
                    ? ` Mid-month locked daily profit (+$${formatUsd(modalLockedDaily)}) is forfeited if exited before Day 30.`
                    : ''}
                </span>
              </div>

              <div className="border border-[#262626] rounded-lg bg-[#171717] p-4 space-y-2.5">
                <div className="flex justify-between">
                  <span className="text-[#9B8F79]">Locked Principal</span>
                  <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                    ${formatUsd(modalPrincipal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#9B8F79]">Emergency Penalty ({penaltyPctLabel})</span>
                  <span className="font-mono-tabular font-semibold text-[#ff3b3b]">
                    -${formatUsd(modalPenalty)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#9B8F79]">Net Principal Returned</span>
                  <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                    ${formatUsd(modalNetPrincipal)}
                  </span>
                </div>
                {modalUnlockedProfit > 0 && (
                  <div className="flex justify-between">
                    <span className="text-[#9B8F79]">
                      Unlocked Monthly Profit ({emergencyTarget.claimable_months} mo)
                    </span>
                    <span className="font-mono-tabular font-semibold text-[#3FE397]">
                      +${formatUsd(modalUnlockedProfit)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center border-t border-[#262626] pt-2.5 text-sm">
                  <span className="font-semibold text-[#E2E2EA] flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[#F0B90B]" />
                    Credited to Main Balance
                  </span>
                  <span className="font-mono-tabular font-bold text-[#F0B90B]">
                    ${formatUsd(modalTotalPayout)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={emergencyBusy}
                  onClick={() => setEmergencyTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#D3C5AC] bg-[#171717] border border-[#262626] hover:bg-[#262626] hover:text-[#E2E2EA] rounded-lg"
                >
                  Keep Staking
                </button>
                <button
                  type="button"
                  disabled={emergencyBusy}
                  onClick={handleConfirmEmergencyPayout}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#ff3b3b] hover:bg-[#d92d2d] disabled:opacity-60 rounded-lg"
                >
                  {emergencyBusy ? 'Processing...' : `Confirm Emergency Payout ($${formatUsd(modalTotalPayout)})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
