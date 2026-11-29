import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  Clock,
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
      {/* Compact Global Profit Dashboard & Telemetry Bar */}
      <section className="rounded-xl border border-[#2B3139] bg-[#12161C] text-[#EAECEF] overflow-hidden">
        <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
          <div className="lg:col-span-7 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-[#EAECEF]">Nepefy Staking Vaults</h1>
                <p className="text-xs text-[#848E9C] mt-0.5">
                  Fixed-term USDT yield · Daily accrual to Profit Balance · 30-day monthly unlocks
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono-tabular">
                <span className="text-[#848E9C]">
                  Main <strong className="text-[#EAECEF]">${formatUsd(user.main_balance)}</strong>
                </span>
                <span className="text-[#848E9C]">
                  Claimable <strong className="text-[#F7A600]">${formatUsd(user.claimable_balance)}</strong>
                </span>
                {user.claimable_balance > 0 && (
                  <button
                    type="button"
                    onClick={handleMoveClaimableToMain}
                    disabled={movingClaimable}
                    className="px-2.5 py-1 bg-[#1E2329] hover:bg-[#252A32] border border-[#2B3139] text-[#EAECEF] font-sans text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {movingClaimable ? 'Moving...' : 'Move to Main'}
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2.5 border-t border-[#2B3139]">
              <div>
                <div className="text-[11px] text-[#848E9C]">Active Staked</div>
                <div className="mt-0.5 text-base font-bold font-mono-tabular text-[#EAECEF]">
                  ${formatUsd(portfolioMetrics.activePrincipal)}
                </div>
                <div className="text-[10.5px] text-[#707A8A] font-mono-tabular">
                  {portfolioMetrics.activeCount} vault{portfolioMetrics.activeCount === 1 ? '' : 's'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#848E9C]">Daily Accrual</div>
                <div className="mt-0.5 text-base font-bold font-mono-tabular text-[#0ECB81]">
                  +${formatDailyRate(portfolioMetrics.dailyRateTotal)}/d
                </div>
                <div className="text-[10.5px] text-[#707A8A]">Every 24h</div>
              </div>
              <div>
                <div className="text-[11px] text-[#848E9C]">Monthly Rate</div>
                <div className="mt-0.5 text-base font-bold font-mono-tabular text-[#F7A600]">
                  +${formatUsd(portfolioMetrics.monthlyRateTotal)}/mo
                </div>
                <div className="text-[10.5px] text-[#707A8A] font-mono-tabular">
                  {portfolioMetrics.readyCount > 0
                    ? `${portfolioMetrics.readyCount} ready`
                    : portfolioMetrics.soonestUnlockDays > 0
                    ? `Unlock in ${portfolioMetrics.soonestUnlockDays}d`
                    : '30d cycle'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#848E9C]">Total Withdrawn</div>
                <div className="mt-0.5 text-base font-bold font-mono-tabular text-[#EAECEF]">
                  +${formatUsd(portfolioMetrics.totalProfitPaid)}
                </div>
                <div className="text-[10.5px] text-[#707A8A] font-mono-tabular">
                  {portfolioMetrics.totalMonthsPaid} payouts · {penaltyPctLabel} exit
                </div>
              </div>
            </div>
          </div>

          {/* Right 5 Cols: Global Profit Balance & Monthly Withdraw CTA */}
          <div className="lg:col-span-5 lg:border-l lg:border-[#2B3139] lg:pl-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-medium text-[#848E9C]">Global Profit Balance</div>
                <div className="text-2xl sm:text-3xl font-bold font-mono-tabular text-[#0ECB81]">
                  ${formatUsd(portfolioMetrics.totalProfitBalance)}
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <div>
                  <div className="flex items-center gap-1 text-[11px] text-[#848E9C]">
                    <Lock className="w-3 h-3 text-[#F7A600]" />
                    <span>Locked</span>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#F7A600]">
                    ${formatUsd(portfolioMetrics.lockedDailyProfit)}
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-1 text-[11px] text-[#848E9C]">
                    <Unlock className="w-3 h-3 text-[#0ECB81]" />
                    <span>Unlocked</span>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#0ECB81]">
                    ${formatUsd(portfolioMetrics.unlockedProfit)}
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={claimingAll || portfolioMetrics.unlockedProfit <= 0}
              onClick={handleClaimAllUnlocked}
              className={`w-full h-9 rounded-lg text-xs font-bold transition-colors flex items-center justify-center gap-2 whitespace-nowrap ${
                portfolioMetrics.unlockedProfit > 0
                  ? 'bg-[#0ECB81] hover:bg-[#0ECB81]/90 text-[#0B0E11]'
                  : 'bg-[#1E2329] text-[#707A8A] border border-[#2B3139] cursor-not-allowed'
              }`}
            >
              {portfolioMetrics.unlockedProfit > 0 ? (
                <>
                  <Unlock className="w-3.5 h-3.5" />
                  <span>
                    {claimingAll
                      ? 'Withdrawing Monthly Profit...'
                      : `Withdraw Monthly Profit (+$${formatUsd(portfolioMetrics.unlockedProfit)})`}
                  </span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {portfolioMetrics.soonestUnlockDays > 0
                      ? `Daily Profit Locked · Next Unlock in ${portfolioMetrics.soonestUnlockDays} Day${portfolioMetrics.soonestUnlockDays === 1 ? '' : 's'}`
                      : 'Monthly Withdrawal Unlocks Every 30 Days'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {notice && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#0ECB81]/30 bg-[#0ECB81]/10 text-[#0ECB81]'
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
          <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[#2B3139]">
              <div>
                <h2 className="text-base font-semibold text-[#EAECEF]">Select Fixed-Term Staking Plan</h2>
                <p className="text-xs text-[#848E9C] mt-0.5">
                  Daily profit adds automatically to Profit Balance · Full cycle unlocks every 30 days
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-[#848E9C]">USDT · Min $50.00</span>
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
                        ? 'border-[#F7A600] bg-[#1E2329] text-[#EAECEF]'
                        : 'border-[#2B3139] bg-[#12161C] text-[#EAECEF] hover:border-[#474D57] hover:bg-[#1E2329]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#EAECEF]">
                        {pkg.label}
                      </span>
                      <span
                        className={`text-xs font-mono-tabular font-bold ${
                          active ? 'text-[#F7A600]' : 'text-[#848E9C]'
                        }`}
                      >
                        {pkg.code}
                      </span>
                    </div>

                    <div className="mt-3 flex items-baseline justify-between gap-2">
                      <div>
                        <span className={`text-3xl font-bold font-mono-tabular ${active ? 'text-[#F7A600]' : 'text-[#EAECEF]'}`}>
                          {pkg.roi}%
                        </span>
                        <span className="ml-1.5 text-xs text-[#848E9C]">APR</span>
                      </div>
                      <div className="text-right font-mono-tabular">
                        <div className="text-sm font-bold text-[#0ECB81]">
                          +${formatDailyRate(estDaily)}/day
                        </div>
                        <div className="text-[11px] text-[#848E9C]">
                          +${formatUsd(estMonthly)}/mo
                        </div>
                      </div>
                    </div>

                    <div
                      className="mt-4 pt-3 border-t border-[#2B3139] flex items-center justify-between text-[11px] text-[#848E9C]"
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
          <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#2B3139]">
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[#EAECEF]">01. Daily Profit Accrual</div>
              <p className="text-xs text-[#848E9C] leading-relaxed">
                Every 24 hours, daily APR yield is added directly to your global Profit Balance across all vaults.
              </p>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[#EAECEF]">02. Monthly Unlock Rule</div>
              <p className="text-xs text-[#848E9C] leading-relaxed">
                Daily earnings stay visible in Profit Balance (locked mid-month) and unlock for withdrawal every 30 days.
              </p>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[#EAECEF]">03. Instant Exit Policy</div>
              <p className="text-xs text-[#848E9C] leading-relaxed">
                Need principal before term maturity? Trigger Emergency Payout anytime with a flat {penaltyPctLabel} exit fee.
              </p>
            </div>
          </div>
        </div>

        {/* Left 4 Cols on Desktop: Sticky Institutional Allocation Order Ticket */}
        <form
          onSubmit={handleSubscribe}
          className="lg:col-span-4 lg:order-1 lg:sticky lg:top-20 border border-[#2B3139] rounded-xl bg-[#161A1E] p-5 flex flex-col justify-between space-y-5"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between pb-3.5 border-b border-[#2B3139]">
              <div>
                <h2 className="text-base font-semibold text-[#EAECEF]">
                  Subscribe · {activePkg.code} Vault
                </h2>
                <p className="text-xs text-[#848E9C] mt-0.5">
                  {activePkg.roi}% fixed APR · {activePkg.months} monthly unlocks
                </p>
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[#F7A600]">
                {activePkg.months} Months
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="stake-amount-input" className="font-medium text-[#B7BDC6]">
                  Stake Amount (USDT)
                </label>
                <span className="text-[#0ECB81] font-semibold font-mono-tabular">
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
                className="w-full h-11 px-3.5 text-base font-semibold font-mono-tabular bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] rounded-lg focus:outline-none focus:border-[#F7A600]"
              />

              <div className="grid grid-cols-4 gap-2">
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
                        ? 'bg-[#F7A600] text-[#0B0E11] border-[#F7A600] font-bold'
                        : 'text-[#B7BDC6] bg-[#1E2329] hover:bg-[#252A32] hover:text-[#EAECEF] border-[#2B3139]'
                    }`}
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-2">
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
                    className="py-1.5 text-xs font-mono-tabular font-medium text-[#B7BDC6] bg-[#12161C] hover:bg-[#252A32] hover:text-[#EAECEF] border border-[#2B3139] rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Clean Hairline Yield & Policy Breakdown */}
            <div className="border-t border-[#2B3139] pt-3 divide-y divide-[#2B3139] text-xs">
              <div className="py-2 flex justify-between items-center">
                <span className="text-[#848E9C]">Subscription Date</span>
                <span className="font-mono-tabular font-medium text-[#EAECEF]">
                  {new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} · First accrual +24h
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#848E9C]">Daily Profit (to Profit Balance)</span>
                <span className="font-mono-tabular font-bold text-[#0ECB81]">
                  +${formatDailyRate(dailyPayout)} / day
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#848E9C]">Monthly Unlock (Every 30 days)</span>
                <span className="font-mono-tabular font-bold text-[#F7A600]">
                  +${formatUsd(monthlyPayout)} / mo
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#848E9C]">Total Term Profit ({activePkg.months} mo)</span>
                <span className="font-mono-tabular font-semibold text-[#EAECEF]">
                  +${formatUsd(totalYield)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#848E9C]">Maturity Total Return</span>
                <span className="font-mono-tabular font-bold text-[#EAECEF]">
                  ${formatUsd(maturityTotal)}
                </span>
              </div>
              <div className="py-2.5 flex justify-between items-center">
                <span className="text-[#848E9C]">Emergency Exit ({penaltyPctLabel} Fee)</span>
                <span className="font-mono-tabular text-[#F7A600] font-medium">
                  -${formatUsd(previewEmergencyPenalty)} fee → ${formatUsd(previewEmergencyNet)} net
                </span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={busy || principalNum < 50}
            className="w-full h-11 bg-[#F7A600] hover:bg-[#FFB82E] disabled:opacity-60 text-[#0B0E11] text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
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
          <div className="flex items-center gap-1 p-1 bg-[#161A1E] border border-[#2B3139] rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setLedgerTab('POSITIONS')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                ledgerTab === 'POSITIONS'
                  ? 'bg-[#252A32] text-[#F7A600]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Vault Positions ({positions.length})
            </button>
            <button
              type="button"
              onClick={() => setLedgerTab('DAILY_LOGS')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                ledgerTab === 'DAILY_LOGS'
                  ? 'bg-[#252A32] text-[#F7A600]'
                  : 'text-[#848E9C] hover:text-[#EAECEF]'
              }`}
            >
              Daily Profit History ({dailyLogs.length})
            </button>
          </div>

          <div className="flex items-center gap-2.5 text-xs shrink-0">
            <span className="text-[#848E9C] whitespace-nowrap">Monthly Withdraw To:</span>
            <div className="flex items-center p-1 bg-[#161A1E] border border-[#2B3139] rounded-lg">
              <button
                type="button"
                onClick={() => setProfitDestination('MAIN')}
                className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  profitDestination === 'MAIN'
                    ? 'bg-[#252A32] text-[#F7A600] font-semibold'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Main Balance
              </button>
              <button
                type="button"
                onClick={() => setProfitDestination('CLAIMABLE')}
                className={`px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  profitDestination === 'CLAIMABLE'
                    ? 'bg-[#252A32] text-[#F7A600] font-semibold'
                    : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                Claimable
              </button>
            </div>
          </div>
        </div>

        {ledgerTab === 'POSITIONS' ? (
          <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-[#1E2329] border border-[#2B3139] rounded-lg w-fit">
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
                        ? 'bg-[#252A32] text-[#F7A600] font-semibold'
                        : 'text-[#848E9C] hover:text-[#EAECEF]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ID or plan..."
                  className="h-9 pl-8 pr-3 w-full text-xs bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] placeholder-[#707A8A] rounded-lg focus:outline-none focus:border-[#F7A600]"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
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
                <tbody className="divide-y divide-[#2B3139] text-xs">
                  {loading ? (
                    Array.from({ length: 3 }).map((_, idx) => (
                      <tr key={idx}>
                        <td colSpan={8} className="py-4 px-4">
                          <div className="h-5 bg-[#1E2329] rounded animate-pulse w-full" />
                        </td>
                      </tr>
                    ))
                  ) : filteredPositions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center text-[#848E9C]">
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
                        <tr key={pos.id} className="hover:bg-[#1E2329]/70 transition-colors">
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-semibold text-[#EAECEF]">
                              {pos.package_code} · {pos.annual_roi_pct}% APR
                            </div>
                            <div className="text-[#707A8A] font-mono-tabular text-[11px]">{pos.id}</div>
                          </td>

                          <td className="py-3.5 px-4 whitespace-nowrap font-mono-tabular text-[#B7BDC6]">
                            <div>
                              {new Date(pos.created_at).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                            </div>
                            <div className="text-[11px] text-[#707A8A]">
                              {new Date(pos.created_at).toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#EAECEF] whitespace-nowrap">
                            ${formatUsd(pos.principal_amount)}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono-tabular whitespace-nowrap">
                            <div className="font-semibold text-[#0ECB81]">+${formatDailyRate(dailyUnit)}/day</div>
                            <div className="text-[11px] text-[#707A8A]">+${formatUsd(monthlyUnit)}/mo</div>
                          </td>

                          <td className="py-3.5 px-4 min-w-[165px]">
                            {isCompleted ? (
                              <div className="inline-flex items-center gap-1 text-[#0ECB81] font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  Matured ({monthsPaid}/{pos.duration_months} mo)
                                </span>
                              </div>
                            ) : isEmergency ? (
                              <div className="text-[#F7A600] font-medium">
                                Exited early ({monthsPaid}/{pos.duration_months} mo)
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#B7BDC6] mb-1">
                                  <span>
                                    Cycle: Day {cycleDay}/30
                                  </span>
                                  <span>
                                    {monthsPaid}/{pos.duration_months} mo
                                  </span>
                                </div>
                                <div className="h-1.5 w-full bg-[#12161C] rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${canClaim ? 'bg-[#0ECB81]' : 'bg-[#F7A600]'}`}
                                    style={{ width: `${cyclePct}%` }}
                                  />
                                </div>
                                <div className="mt-1 text-[10.5px] text-[#707A8A] font-mono-tabular flex items-center gap-1">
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
                              <span className="text-[#707A8A]">$0.00</span>
                            ) : canClaim ? (
                              <div>
                                <div className="font-bold text-[#0ECB81]">
                                  +${formatUsd(pos.claimable_profit || 0)}
                                </div>
                                <div className="text-[10.5px] text-[#0ECB81]">
                                  Unlocked{lockedDaily > 0 ? ` · +$${formatUsd(lockedDaily)} locked` : ''}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="font-semibold text-[#F7A600]">
                                  +${formatUsd(accruedProfit)}
                                </div>
                                <div className="text-[10.5px] text-[#707A8A] inline-flex items-center gap-1 justify-end">
                                  <Lock className="w-2.5 h-2.5" />
                                  <span>Locked until Day 30</span>
                                </div>
                              </div>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#EAECEF] whitespace-nowrap">
                            +${formatUsd(pos.total_profit_paid)}
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {isCompleted ? (
                              <span className="font-semibold text-[#0ECB81]">Principal Returned</span>
                            ) : isEmergency ? (
                              <span className="font-medium text-[#F7A600]">
                                Exited (-{penaltyPctLabel})
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-2 justify-end">
                                {canClaim ? (
                                  <button
                                    type="button"
                                    onClick={() => handleClaimMonthlyProfit(pos)}
                                    disabled={claimingId === pos.id}
                                    className="px-3 py-1.5 bg-[#20B26C] hover:bg-[#1A9E5F] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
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
                                    className="px-3 py-1.5 bg-[#1E2329] text-[#707A8A] border border-[#2B3139] text-xs font-medium rounded-lg inline-flex items-center gap-1 cursor-not-allowed whitespace-nowrap shrink-0"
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
          <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#B7BDC6]">
                <TrendingUp className="w-3.5 h-3.5 text-[#0ECB81]" />
                <span>Every 24-hour daily profit accrual credited into your Profit Balance</span>
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-[#0ECB81]">
                Profit Balance: ${formatUsd(portfolioMetrics.totalProfitBalance)}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
                    <th className="py-3 px-4 whitespace-nowrap">Credited At</th>
                    <th className="py-3 px-4 whitespace-nowrap">Vault &amp; Plan</th>
                    <th className="py-3 px-4 whitespace-nowrap">Day #</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Daily Profit Added</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Vault Profit Balance</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Withdrawal Rule</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139] text-xs">
                  {dailyLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 px-4 text-center text-[#848E9C]">
                        <div className="inline-flex flex-col items-center gap-1.5">
                          <Clock className="w-5 h-5 text-[#707A8A]" />
                          <span>
                            No daily profit accruals logged yet. Daily profits credit every 24 hours after subscribing to a vault.
                          </span>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    dailyLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#1E2329]/70 transition-colors">
                        <td className="py-3 px-4 font-mono-tabular text-[#848E9C] whitespace-nowrap">
                          {formatDateTime(log.credited_at)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="font-semibold text-[#EAECEF]">{log.package_code}</span>{' '}
                          <span className="text-[#707A8A] font-mono-tabular">· {log.position_id}</span>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-[#B7BDC6] whitespace-nowrap">
                          Day {log.day_number}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#0ECB81] whitespace-nowrap">
                          +${formatUsd(log.daily_amount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#EAECEF] whitespace-nowrap">
                          ${formatUsd(log.total_accrued)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span className="text-[#848E9C]">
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
          <div className="w-full max-w-md bg-[#161A1E] border border-[#2B3139] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#2B3139] bg-[#F6465D]/10">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#F6465D]/20 text-[#F6465D] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#EAECEF]">Emergency Vault Payout</h3>
                  <p className="text-[11px] text-[#848E9C] font-mono-tabular">
                    {emergencyTarget.id} · {emergencyTarget.package_code} ({emergencyTarget.annual_roi_pct}% APR) · Subscribed{' '}
                    {formatDateTime(emergencyTarget.created_at)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !emergencyBusy && setEmergencyTarget(null)}
                className="p-1 text-[#848E9C] hover:text-[#EAECEF] rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F7A600]/10 border border-[#F7A600]/30 text-[#EAECEF]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#F7A600]" />
                <span>
                  Withdrawing principal before term maturity closes the vault permanently and deducts a{' '}
                  <strong>{penaltyPctLabel} emergency exit penalty</strong> from your locked principal.
                  {modalLockedDaily > 0
                    ? ` Mid-month locked daily profit (+$${formatUsd(modalLockedDaily)}) is forfeited if exited before Day 30.`
                    : ''}
                </span>
              </div>

              <div className="border border-[#2B3139] rounded-lg bg-[#1E2329] p-4 space-y-2.5">
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Locked Principal</span>
                  <span className="font-mono-tabular font-semibold text-[#EAECEF]">
                    ${formatUsd(modalPrincipal)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Emergency Penalty ({penaltyPctLabel})</span>
                  <span className="font-mono-tabular font-semibold text-[#F6465D]">
                    -${formatUsd(modalPenalty)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#848E9C]">Net Principal Returned</span>
                  <span className="font-mono-tabular font-semibold text-[#EAECEF]">
                    ${formatUsd(modalNetPrincipal)}
                  </span>
                </div>
                {modalUnlockedProfit > 0 && (
                  <div className="flex justify-between">
                    <span className="text-[#848E9C]">
                      Unlocked Monthly Profit ({emergencyTarget.claimable_months} mo)
                    </span>
                    <span className="font-mono-tabular font-semibold text-[#0ECB81]">
                      +${formatUsd(modalUnlockedProfit)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center border-t border-[#2B3139] pt-2.5 text-sm">
                  <span className="font-semibold text-[#EAECEF] flex items-center gap-1.5">
                    <Wallet className="w-4 h-4 text-[#F7A600]" />
                    Credited to Main Balance
                  </span>
                  <span className="font-mono-tabular font-bold text-[#F7A600]">
                    ${formatUsd(modalTotalPayout)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={emergencyBusy}
                  onClick={() => setEmergencyTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-[#B7BDC6] bg-[#1E2329] border border-[#2B3139] hover:bg-[#252A32] hover:text-[#EAECEF] rounded-lg"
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
