import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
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
import {
  MButton,
  MCard,
  MCoinAvatar,
  MSectionHeader,
  MSegmentedTabs,
  MStatusPill,
} from './mobile/MobileUI';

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

  const setPresetPercent = (pct: number) => {
    const available = Math.max(0, Number(user.main_balance || 0));
    const computed = Math.floor(available * pct * 100) / 100;
    setAmount(computed > 0 ? String(computed) : '50');
  };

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
    <div className="space-y-6">
      {/* Mobile earn summary (< lg) */}
      <section className="lg:hidden">
        <MCard highlighted className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#94a3b8]">Total Staking Holdings</span>
            <MStatusPill
              label="Capital Protected"
              tone="green"
              icon={<CheckCircle2 className="h-3 w-3" />}
            />
          </div>

          <div className="font-mono-tabular text-3xl font-bold tracking-tight text-[#f8fafc]">
            ${formatUsd(portfolioMetrics.activePrincipal)}
            <span className="ml-1 text-sm font-semibold text-[#94a3b8]">USDT</span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono-tabular text-xs font-bold text-[#3fe397]">
              +${formatUsd(portfolioMetrics.monthlyRateTotal)} USDT (30D Profit)
            </span>
            <MStatusPill label={`Up to ${Math.max(...PACKAGES.map((p) => p.roi))}% APR`} tone="gold" />
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-[#1f232d] pt-3">
            <div className="rounded-xl border border-[#1f232d] bg-[#181a20] px-3 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[#94a3b8]">
                <Lock className="h-3 w-3 text-[#f0b90b]" />
                Locked
              </div>
              <div className="mt-0.5 font-mono-tabular text-sm font-bold text-[#f0b90b]">
                ${formatUsd(portfolioMetrics.lockedDailyProfit)}
              </div>
            </div>
            <div className="rounded-xl border border-[#1f232d] bg-[#181a20] px-3 py-2">
              <div className="flex items-center gap-1 text-[10px] text-[#94a3b8]">
                <Unlock className="h-3 w-3 text-[#3fe397]" />
                Unlocked
              </div>
              <div className="mt-0.5 font-mono-tabular text-sm font-bold text-[#3fe397]">
                ${formatUsd(portfolioMetrics.unlockedProfit)}
              </div>
            </div>
          </div>

          <MButton
            variant={portfolioMetrics.unlockedProfit > 0 ? 'green' : 'ghost'}
            disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
            onPress={handleClaimAllUnlocked}
            className="w-full"
            icon={
              portfolioMetrics.unlockedProfit > 0 ? (
                <Unlock className="h-4 w-4" />
              ) : (
                <Lock className="h-4 w-4" />
              )
            }
            label={
              claimingAll
                ? 'Withdrawing Monthly Profit…'
                : portfolioMetrics.unlockedProfit > 0
                  ? `Withdraw Monthly Profit (+$${formatUsd(portfolioMetrics.unlockedProfit)})`
                  : portfolioMetrics.soonestUnlockDays > 0
                    ? `Next unlock in ${portfolioMetrics.soonestUnlockDays} day${
                        portfolioMetrics.soonestUnlockDays === 1 ? '' : 's'
                      }`
                    : 'Unlocks every 30 days'
            }
          />
        </MCard>
      </section>

      {/* Staking vault overview */}
      <section className="hidden lg:block relative overflow-hidden rounded-2xl border border-[#2B3139] bg-gradient-to-b from-[#1C1F26] to-[#16181E] text-[#E2E2EA]">
        <div
          className="pointer-events-none absolute -right-24 -top-28 h-64 w-64 rounded-full bg-[#F0B90B]/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-20 h-52 w-52 rounded-full bg-[#3FE397]/[0.05] blur-3xl"
          aria-hidden="true"
        />

        <div className="relative space-y-4 p-4 sm:p-5 lg:p-6">
          {/* Header */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#F0B90B]/25 bg-[#F0B90B]/10 text-[#F0B90B]">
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
              <div className="flex-1 rounded-xl border border-[#2B3139] bg-[#16191F]/80 px-3 py-2 sm:flex-none">
                <div className="text-[10px] font-medium uppercase tracking-wide text-[#9B8F79]">Main</div>
                <div className="mt-0.5 font-mono-tabular text-xs font-bold text-[#E2E2EA]">
                  ${formatUsd(user.main_balance)}
                </div>
              </div>
              <div className="flex-1 rounded-xl border border-[#F0B90B]/20 bg-[#F0B90B]/[0.06] px-3 py-2 sm:flex-none">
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
            {/* Profit balance (first on mobile) */}
            <div className="relative order-1 flex flex-col justify-between gap-3 overflow-hidden rounded-2xl border border-[#3FE397]/15 bg-[#121A16] p-4 lg:order-2 lg:col-span-5">
              <div
                className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-[#3FE397]/10 blur-2xl"
                aria-hidden="true"
              />
              <div className="relative">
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
                  <div className="rounded-lg border border-[#2B3139] bg-black/20 px-2.5 py-1.5">
                    <div className="flex items-center gap-1 text-[10px] text-[#9B8F79]">
                      <Lock className="h-3 w-3 text-[#F0B90B]" />
                      Locked
                    </div>
                    <div className="mt-0.5 font-mono-tabular text-xs font-bold text-[#F0B90B]">
                      ${formatUsd(portfolioMetrics.lockedDailyProfit)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#2B3139] bg-black/20 px-2.5 py-1.5">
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

              <div className="relative space-y-2">
                <button
                  type="button"
                  disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
                  onClick={handleClaimAllUnlocked}
                  className={`flex h-10 w-full items-center justify-center gap-2 rounded-xl text-xs font-bold transition-colors ${
                    portfolioMetrics.unlockedProfit > 0
                      ? 'bg-[#3FE397] text-[#111319] hover:bg-[#5BEBA9]'
                      : 'cursor-not-allowed border border-[#2B3139] bg-white/[0.03] font-medium text-[#9B8F79]'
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
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#282A30]">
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

            {/* Vault metrics */}
            <div className="order-2 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:order-1 lg:col-span-7 lg:grid-cols-2">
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
                  meta: 'Every 24 hours',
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
                    className="rounded-xl border border-[#2B3139] bg-[#191C22]/70 p-3"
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
              : 'border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D]'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Reordered Split Workspace: Left 4-Col Sticky Subscription Ticket | Right 8-Col Plans + Policy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Right 8 Cols on Desktop: Vault Term Selection & Settlement Mechanics */}
        <div className="lg:col-span-8 lg:order-2 flex flex-col justify-between space-y-5">
          {/* Mobile staking plan catalog (< lg) */}
          <div className="lg:hidden space-y-3">
            <MSectionHeader
              title="Staking Plans"
              subtitle={`${PACKAGES.length} fixed-term vaults · Min $50.00`}
            />
            <MSegmentedTabs
              options={PACKAGES.map((pkg) => ({ key: pkg.code, label: pkg.code }))}
              selectedKey={selectedPkg}
              onSelect={(key) => setSelectedPkg(key as typeof selectedPkg)}
            />
            <div className="space-y-3">
              {PACKAGES.map((pkg) => {
                const active = pkg.code === selectedPkg;
                const estDaily = ((principalNum * (pkg.roi / 100)) / 12) / 30;
                return (
                  <MCard key={pkg.code} highlighted={active} className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <MCoinAvatar symbolText="U" color="#3fe397" size={40} />
                        <div className="min-w-0">
                          <div className="truncate text-[15px] font-bold text-[#f8fafc]">
                            {pkg.label}
                          </div>
                          <div className="truncate text-[11px] text-[#94a3b8]">{pkg.audience}</div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono-tabular text-2xl font-bold leading-none text-[#f0b90b]">
                          {pkg.roi}%
                        </div>
                        <div className="text-[10px] text-[#64748b]">APR</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#1f232d] bg-[#181a20] px-2 py-0.5 text-[10px] font-medium text-[#94a3b8]">
                        <Calendar className="h-3 w-3" />
                        {pkg.months} months
                      </span>
                      <span className="rounded-full border border-[#1f232d] bg-[#181a20] px-2 py-0.5 text-[10px] font-medium text-[#94a3b8]">
                        Min ${pkg.minUsd.toFixed(2)}
                      </span>
                      <span className="rounded-full border border-[#1f232d] bg-[#181a20] px-2 py-0.5 text-[10px] font-medium text-[#94a3b8]">
                        Daily accrual
                      </span>
                      <span className="rounded-full border border-[#1f232d] bg-[#181a20] px-2 py-0.5 text-[10px] font-medium text-[#94a3b8]">
                        30-day unlock
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#1f232d] pt-3">
                      <div className="font-mono-tabular text-[11px] font-semibold text-[#3fe397]">
                        +${formatDailyRate(estDaily)}/day
                      </div>
                      <MButton
                        label={active ? 'Selected' : 'Subscribe'}
                        onPress={() => setSelectedPkg(pkg.code)}
                        className="px-4"
                      />
                    </div>
                  </MCard>
                );
              })}
            </div>
          </div>

          <div className="hidden lg:block border border-[#33353B] rounded-xl bg-[#191B21] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[#33353B]">
              <div>
                <h2 className="text-base font-semibold text-[#E2E2EA]">Select Fixed-Term Staking Plan</h2>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  Daily profit adds automatically to Profit Balance · Full cycle unlocks every 30 days
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-[#9B8F79]">USDT · Min $50.00</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                    className={`text-left p-5 rounded-xl border transition-all duration-150 ${
                      active
                        ? 'border-[#F0B90B] bg-[#282A30] text-[#E2E2EA]'
                        : 'border-[#33353B] bg-[#1D1F26] text-[#E2E2EA] hover:border-[#4A4D55] hover:bg-[#282A30]'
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

                    <div className="mt-3 flex items-baseline justify-between gap-2">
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
                      className="mt-4 pt-3 border-t border-[#33353B] flex items-center justify-between text-xs text-[#9B8F79]"
                    >
                      <span>{pkg.audience}</span>
                      <span className="font-mono-tabular">{pkg.months} monthly unlocks</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3-Step Settlement & Profit Balance Policy Strip */}
          <div className="border border-[#33353B] rounded-xl bg-[#191B21] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#33353B]">
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[#E2E2EA]">01. Daily Profit Accrual</div>
              <p className="text-xs text-[#9B8F79] leading-relaxed">
                Every 24 hours, daily APR yield is added directly to your global Profit Balance across all vaults.
              </p>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[#E2E2EA]">02. Monthly Unlock Rule</div>
              <p className="text-xs text-[#9B8F79] leading-relaxed">
                Daily earnings stay visible in Profit Balance (locked mid-month) and unlock for withdrawal every 30 days.
              </p>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[#E2E2EA]">03. Instant Exit Policy</div>
              <p className="text-xs text-[#9B8F79] leading-relaxed">
                Need principal before term maturity? Trigger Emergency Payout anytime with a flat {penaltyPctLabel} exit fee.
              </p>
            </div>
          </div>
        </div>

        {/* Left 4 Cols on Desktop: Sticky Institutional Allocation Order Ticket */}
        <form
          onSubmit={handleSubscribe}
          className="lg:col-span-4 lg:order-1 lg:sticky lg:top-20 border border-[#33353B] rounded-xl bg-[#191B21] p-5 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3.5 border-b border-[#33353B]">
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
                className="w-full h-11 px-3.5 text-base font-semibold font-mono-tabular bg-[#282A30] border border-[#33353B] text-[#E2E2EA] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: '$100', val: '100' },
                  { label: '$500', val: '500' },
                  { label: '$1,000', val: '1000' },
                  { label: '$5,000', val: '5000' },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => setAmount(q.val)}
                    className={`py-1.5 text-xs font-mono-tabular font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      amount === q.val
                        ? 'bg-[#F0B90B] text-[#111319] border-[#F0B90B] font-bold'
                        : 'text-[#D3C5AC] bg-[#282A30] hover:bg-[#33353B] hover:text-[#E2E2EA] border-[#33353B]'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { label: '25%', pct: 0.25 },
                  { label: '50%', pct: 0.5 },
                  { label: '75%', pct: 0.75 },
                  { label: 'Max', pct: 1 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setPresetPercent(preset.pct)}
                    className="py-1.5 text-xs font-mono-tabular font-medium text-[#D3C5AC] bg-[#1D1F26] hover:bg-[#33353B] hover:text-[#E2E2EA] border border-[#33353B] rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Clean Hairline Yield & Policy Breakdown */}
            <div className="border-t border-[#33353B] pt-3 divide-y divide-[#33353B] text-xs">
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
            className="w-full h-11 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <span>
              {busy ? 'Locking Allocation...' : `Confirm & Stake $${formatUsd(principalNum)} USDT`}
            </span>
            {!busy && <ArrowUpRight className="w-4 h-4" />}
          </button>
        </form>
      </div>

      {/* Vault Positions & Daily Profit Log Ledger */}
      <section className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#191B21] border border-[#33353B] rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setLedgerTab('POSITIONS')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                ledgerTab === 'POSITIONS'
                  ? 'bg-[#33353B] text-[#F0B90B]'
                  : 'text-[#9B8F79] hover:text-[#E2E2EA]'
              }`}
            >
              Vault Positions ({positions.length})
            </button>
            <button
              type="button"
              onClick={() => setLedgerTab('DAILY_LOGS')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                ledgerTab === 'DAILY_LOGS'
                  ? 'bg-[#33353B] text-[#F0B90B]'
                  : 'text-[#9B8F79] hover:text-[#E2E2EA]'
              }`}
            >
              Daily Profit History ({dailyLogs.length})
            </button>
          </div>

          <div className="flex items-center gap-2.5 text-xs shrink-0">
            <span className="text-[#9B8F79] whitespace-nowrap">Monthly Withdraw To:</span>
            <div className="flex items-center p-1 bg-[#191B21] border border-[#33353B] rounded-lg">
              <button
                type="button"
                onClick={() => setProfitDestination('MAIN')}
                className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  profitDestination === 'MAIN'
                    ? 'bg-[#33353B] text-[#F0B90B] font-semibold'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Main Balance
              </button>
              <button
                type="button"
                onClick={() => setProfitDestination('CLAIMABLE')}
                className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  profitDestination === 'CLAIMABLE'
                    ? 'bg-[#33353B] text-[#F0B90B] font-semibold'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Claimable
              </button>
            </div>
          </div>
        </div>

        {ledgerTab === 'POSITIONS' ? (
          <div className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#282A30] border border-[#33353B] rounded-lg w-fit">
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
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === key
                        ? 'bg-[#33353B] text-[#F0B90B] font-semibold'
                        : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ID or plan..."
                  className="h-11 lg:h-9 pl-8 pr-3 w-full text-xs bg-[#282A30] border border-[#33353B] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
              </div>
            </div>

            {/* Mobile Card List (< 768px) */}
            <div className="md:hidden divide-y divide-[#2B3139]">
              {loading ? (
                Array.from({ length: 2 }).map((_, idx) => (
                  <div key={idx} className="p-4">
                    <div className="h-24 bg-[#282A30] rounded-xl animate-pulse" />
                  </div>
                ))
              ) : filteredPositions.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                  {positions.length === 0
                    ? 'No staking positions yet. Subscribe above to start earning daily profits.'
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
                    <div key={`mob-${pos.id}`} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-[#E2E2EA]">
                            {pos.package_code} · {pos.annual_roi_pct}% APR
                          </div>
                          <div className="text-xs font-mono-tabular text-[#9B8F79]">
                            {pos.id} · {new Date(pos.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </div>
                        </div>
                        <div className="text-right font-mono-tabular">
                          <div className="text-sm font-bold text-[#E2E2EA]">${formatUsd(pos.principal_amount)}</div>
                          <div className="text-xs font-semibold text-[#3FE397]">+${formatDailyRate(dailyUnit)}/day</div>
                        </div>
                      </div>

                      {!isCompleted && !isEmergency ? (
                        <div className="bg-[#1D1F26] rounded-xl p-3 space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-mono-tabular text-[#D3C5AC]">
                            <span>Cycle: Day {cycleDay}/30</span>
                            <span>{monthsPaid}/{pos.duration_months} mo</span>
                          </div>
                          <div className="h-1.5 w-full bg-[#282A30] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${canClaim ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'}`}
                              style={{ width: `${cyclePct}%` }}
                            />
                          </div>
                          <div className="text-xs text-[#9B8F79] font-mono-tabular flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {canClaim
                              ? `Unlocked (${pos.claimable_months} mo ready)`
                              : `Unlocks in ${daysLeft}d (${formatDateTime(pos.next_payout_at).split(',')[0]})`}
                          </div>
                        </div>
                      ) : (
                        <div className="text-xs font-semibold">
                          {isCompleted ? (
                            <span className="inline-flex items-center gap-1 text-[#3FE397]">
                              <CheckCircle2 className="w-3.5 h-3.5" /> Matured ({monthsPaid}/{pos.duration_months} mo)
                            </span>
                          ) : (
                            <span className="text-[#F0B90B]">Exited early (-{penaltyPctLabel})</span>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 text-xs font-mono-tabular bg-[#1D1F26] rounded-xl p-3">
                        <div>
                          <div className="text-[#9B8F79]">Profit Balance</div>
                          <div className={pos.status !== 'ACTIVE' ? 'text-[#9B8F79] font-semibold' : canClaim ? 'text-[#3FE397] font-bold' : 'text-[#F0B90B] font-semibold'}>
                            {pos.status !== 'ACTIVE'
                              ? '$0.00'
                              : canClaim
                              ? `+$${formatUsd(pos.claimable_profit || 0)}`
                              : `+$${formatUsd(accruedProfit)}`}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[#9B8F79]">Paid Total</div>
                          <div className="font-semibold text-[#E2E2EA]">+${formatUsd(pos.total_profit_paid)}</div>
                        </div>
                      </div>

                      {!isCompleted && !isEmergency && (
                        <div className="grid grid-cols-2 gap-2">
                          {canClaim ? (
                            <button
                              type="button"
                              onClick={() => handleClaimMonthlyProfit(pos)}
                              disabled={claimingId === pos.id}
                              className="min-h-[40px] px-3 py-2 bg-[#00C77E] hover:bg-[#00A96B] disabled:opacity-60 text-white text-xs font-semibold rounded-lg"
                            >
                              {claimingId === pos.id ? 'Withdrawing...' : `Withdraw +$${formatUsd(pos.claimable_profit || monthlyUnit)}`}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled
                              className="min-h-[40px] px-3 py-2 bg-[#282A30] text-[#9B8F79] border border-[#33353B] text-xs font-medium rounded-lg inline-flex items-center justify-center gap-1 cursor-not-allowed"
                            >
                              <Lock className="w-3 h-3" />
                              <span>{daysLeft > 0 ? `Locked (${daysLeft}d)` : 'Locked (30d)'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setEmergencyTarget(pos)}
                            className="min-h-[40px] px-3 py-2 border border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D] text-xs font-semibold rounded-lg"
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
                  <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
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
                <tbody className="divide-y divide-[#33353B] text-xs">
                  {loading ? (
                    Array.from({ length: 3 }).map((_, idx) => (
                      <tr key={idx}>
                        <td colSpan={8} className="py-4 px-4">
                          <div className="h-5 bg-[#282A30] rounded animate-pulse w-full" />
                        </td>
                      </tr>
                    ))
                  ) : filteredPositions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center text-[#9B8F79]">
                        {positions.length === 0
                          ? 'No staking positions yet. Subscribe above to start earning daily profits.'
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
                        <tr key={pos.id} className="hover:bg-[#282A30]/70 transition-colors">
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
                                <div className="h-1.5 w-full bg-[#1D1F26] rounded-full overflow-hidden">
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
                                    className="px-3 py-1.5 bg-[#282A30] text-[#9B8F79] border border-[#33353B] text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-not-allowed whitespace-nowrap shrink-0"
                                  >
                                    <Lock className="w-3 h-3" />
                                    <span>{daysLeft > 0 ? `Locked (${daysLeft}d)` : 'Locked (30d)'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setEmergencyTarget(pos)}
                                  className="px-3 py-1.5 border border-[#F6465D]/30 bg-[#F6465D]/10 hover:bg-[#F6465D]/20 text-[#F6465D] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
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
          <div className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#D3C5AC]">
                <TrendingUp className="w-3.5 h-3.5 text-[#3FE397]" />
                <span>Every 24-hour daily profit accrual credited into your Profit Balance</span>
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[#3FE397]">
                Profit Balance: ${formatUsd(portfolioMetrics.totalProfitBalance)}
              </span>
            </div>

            {/* Mobile Daily Profit Cards (< 768px) */}
            <div className="md:hidden divide-y divide-[#2B3139]">
              {dailyLogs.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                  <div className="inline-flex flex-col items-center gap-1.5">
                    <Clock className="w-5 h-5 text-[#9B8F79]" />
                    <span>No daily profit accruals logged yet. Daily profits credit every 24 hours after subscribing to a vault.</span>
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
                  <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                    <th className="py-3 px-4 whitespace-nowrap">Credited At</th>
                    <th className="py-3 px-4 whitespace-nowrap">Vault &amp; Plan</th>
                    <th className="py-3 px-4 whitespace-nowrap">Day #</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Daily Profit Added</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Vault Profit Balance</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Withdrawal Rule</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#33353B] text-xs">
                  {dailyLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 px-4 text-center text-[#9B8F79]">
                        <div className="inline-flex flex-col items-center gap-1.5">
                          <Clock className="w-5 h-5 text-[#9B8F79]" />
                          <span>
                            No daily profit accruals logged yet. Daily profits credit every 24 hours after subscribing to a vault.
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    dailyLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#282A30]/70 transition-colors">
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
      {emergencyTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#191B21] border border-[#33353B] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#33353B] bg-[#F6465D]/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#F6465D]/20 text-[#F6465D] flex items-center justify-center shrink-0">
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

              <div className="border border-[#33353B] rounded-lg bg-[#282A30] p-4 space-y-2.5">
                <div className="flex justify-between">
                  <span className="text-[#9B8F79]">Locked Principal</span>
                  <span className="font-mono-tabular font-semibold text-[#E2E2EA]">
                    ${formatUsd(modalPrincipal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#9B8F79]">Emergency Penalty ({penaltyPctLabel})</span>
                  <span className="font-mono-tabular font-semibold text-[#F6465D]">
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
                <div className="flex justify-between items-center border-t border-[#33353B] pt-2.5 text-sm">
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
                  className="px-4 py-2 text-xs font-medium text-[#D3C5AC] bg-[#282A30] border border-[#33353B] hover:bg-[#33353B] hover:text-[#E2E2EA] rounded-lg"
                >
                  Keep Staking
                </button>
                <button
                  type="button"
                  disabled={emergencyBusy}
                  onClick={handleConfirmEmergencyPayout}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#EF454A] hover:bg-[#D9363B] disabled:opacity-60 rounded-lg"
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
