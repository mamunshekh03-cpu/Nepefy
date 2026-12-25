import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../../lib/api';
import type { PresaleRound, PresaleTicket, StakingExitRequest, StakingPosition } from '../../types';
import type { AdminMetrics, AdminOverviewData, RunActionFn, StakingFilter } from './adminTypes';

interface AdminStakingTabProps {
  data: AdminOverviewData;
  metrics: AdminMetrics;
  stakingFilter: StakingFilter;
  setStakingFilter: (v: StakingFilter) => void;
  filteredStaking: StakingPosition[];
  runAction: RunActionFn;
}

const STAKING_FILTERS: { key: StakingFilter; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'MATURED', label: 'Matured' },
  { key: 'EXIT_REQUESTED', label: 'Exit Pending' },
  { key: 'EXIT_SETTLED', label: 'Exited' },
];

function stakingStatusLabel(status: StakingPosition['status']): string {
  switch (status) {
    case 'ACTIVE':
      return 'ACTIVE';
    case 'MATURED':
    case 'COMPLETED':
      return 'MATURED';
    case 'EXIT_REQUESTED':
      return 'EXIT REQUESTED';
    case 'EXIT_SETTLED':
      return 'EXITED';
    case 'EXIT_APPROVED':
      return 'EXIT APPROVED';
    case 'EXIT_REJECTED':
      return 'EXIT REJECTED';
    case 'EXIT_NOT_ELIGIBLE':
      return 'NOT ELIGIBLE';
    case 'EMERGENCY_WITHDRAWN':
      return 'EMERGENCY EXIT';
    case 'LOCKED':
      return 'LOCKED';
    default:
      return String(status);
  }
}

function exitStatusTone(status: StakingExitRequest['status']): string {
  switch (status) {
    case 'PENDING':
      return 'text-[#F0B90B] border-[#F0B90B]/40 bg-[#F0B90B]/10';
    case 'SETTLED':
    case 'APPROVED':
      return 'text-[#3FE397] border-[#3FE397]/40 bg-[#3FE397]/10';
    case 'BLOCKED':
    case 'REJECTED':
      return 'text-[#FF6B6B] border-[#FF6B6B]/40 bg-[#FF6B6B]/10';
    default:
      return 'text-[#9B8F79] border-[#262626] bg-[#171717]';
  }
}

export const AdminStakingTab: React.FC<AdminStakingTabProps> = ({
  data,
  metrics,
  stakingFilter,
  setStakingFilter,
  filteredStaking,
  runAction,
}) => {
  const exitRequests = data.stakingExitRequests || [];
  const pendingExits = exitRequests.filter((r) => r.status === 'PENDING');
  const blockedExits = exitRequests.filter((r) => r.status === 'BLOCKED');

  const approveExit = (requestId: string) =>
    runAction(async () => {
      const result = await apiFetch(`/api/admin/staking/exit-requests/${requestId}/approve`, { method: 'POST' });
      return result?.message || 'Emergency Exit approved.';
    });

  const rejectExit = (requestId: string) =>
    runAction(async () => {
      const result = await apiFetch(`/api/admin/staking/exit-requests/${requestId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ note: 'Rejected by admin' }),
      });
      return result?.message || 'Emergency Exit request rejected.';
    });

  return (
    <div className="space-y-5">
      {/* Hairline 3-Column Vault Operations Strip */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#262626]">
        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="text-xs font-medium text-[#9B8F79]">Vault Custody TVL</div>
            <div className="mt-1 text-2xl font-bold font-mono-tabular text-[#E2E2EA]">
              ${formatUsd(metrics.totalStakedPrincipal)}
            </div>
            <p className="mt-1 text-xs text-[#9B8F79] font-mono-tabular">
              {metrics.activeStakingCount} active · {metrics.maturedStakingCount || 0} matured · $
              {formatUsd(metrics.totalStakingProfitPaid)} profit paid
            </p>
          </div>
          <div className="text-xs text-[#9B8F79] pt-2 border-t border-[#262626] font-mono-tabular">
            Plans: 6M (18%) · 12M (20%) · 24M (22%) · 36M (25%)
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#3FE397]">Daily Profit Engine</span>
              <span className="px-2 py-0.5 text-xs font-semibold bg-[#3FE397]/12 text-[#3FE397] border border-[#3FE397]/30 rounded">
                Automated
              </span>
            </div>
            <h3 className="mt-1 text-sm font-semibold text-[#E2E2EA]">Monthly Profit Credit Engine</h3>
            <p className="mt-1 text-xs text-[#9B8F79]">
              Automatically credits one month of APR profit to the user&apos;s Profit Wallet on every monthly anniversary. Each credit is ledger-keyed, so it can never be paid twice.
            </p>
          </div>
          <div className="pt-2 border-t border-[#262626] text-xs font-mono-tabular text-[#9B8F79]">
            Runs automatically every 60s · ${formatUsd(metrics.totalProfitWithdrawn || 0)} withdrawn by users
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F0B90B]">Emergency Exit Control</span>
              <span className="px-2 py-0.5 text-xs font-semibold bg-[#F0B90B]/12 text-[#F0B90B] border border-[#F0B90B]/30 rounded">
                {metrics.pendingExitRequests || 0} pending
              </span>
            </div>
            <h3 className="mt-1 text-sm font-semibold text-[#E2E2EA]">Lock-in &amp; 5% Penalty</h3>
            <p className="mt-1 text-xs text-[#9B8F79]">
              Exits unlock only after the plan lock-in. Settlement: principal − 5% penalty − withdrawn profit. Negative balances are blocked; zero refunds settle automatically.
            </p>
          </div>
          <div className="pt-2 border-t border-[#262626] text-xs font-mono-tabular text-[#9B8F79]">
            {metrics.blockedExitRequests || 0} blocked · ${formatUsd(metrics.earlyExitPenalties || 0)} penalties · ${formatUsd(metrics.settledExitRefunds || 0)} refunded
          </div>
        </div>
      </div>

      {/* Emergency Exit Requests */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#E2E2EA]">Emergency Exit Requests</h2>
            <p className="text-xs text-[#9B8F79] mt-0.5">
              {pendingExits.length} pending · {blockedExits.length} blocked · server-validated 5% penalty settlement
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-[#9B8F79]">
            ${formatUsd(metrics.recoveredProfit || 0)} profit recovered
          </span>
        </div>
        {exitRequests.length === 0 ? (
          <div className="py-8 px-4 text-center text-[#9B8F79] text-xs">No Emergency Exit requests yet.</div>
        ) : (
          <div className="divide-y divide-[#262626]">
            {exitRequests.slice(0, 40).map((r) => (
              <div key={r.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-xs text-[#E2E2EA]">{r.id}</span>
                      <span className={`px-2 py-0.5 text-[10px] font-semibold border rounded ${exitStatusTone(r.status)}`}>
                        {r.status}
                      </span>
                      <span className="px-2 py-0.5 text-[10px] font-semibold border rounded border-[#262626] text-[#9B8F79]">
                        {r.eligibility}
                      </span>
                    </div>
                    <div className="text-xs text-[#E2E2EA] mt-1">
                      {r.user_name || r.user_id} · <span className="text-[#9B8F79] font-mono-tabular">{r.user_email}</span>
                    </div>
                    <div className="text-[11px] text-[#9B8F79] font-mono-tabular">
                      Position {r.position_id} · {r.package_code} · {formatDateTime(r.requested_at)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {r.status === 'PENDING' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => approveExit(r.id)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#3FE397] text-black hover:bg-[#34c984] transition-colors"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => rejectExit(r.id)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-md border border-[#FF6B6B]/40 text-[#FF6B6B] hover:bg-[#FF6B6B]/10 transition-colors"
                        >
                          Reject
                        </button>
                      </>
                    ) : (
                      <span className="text-xs font-mono-tabular text-[#9B8F79]">
                        {r.reviewed_at ? formatDateTime(r.reviewed_at) : '—'}
                      </span>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
                  <div className="rounded-md border border-[#262626] px-2 py-1.5">
                    <div className="text-[#9B8F79]">Principal</div>
                    <div className="font-mono-tabular text-[#E2E2EA]">${formatUsd(r.principal)}</div>
                  </div>
                  <div className="rounded-md border border-[#262626] px-2 py-1.5">
                    <div className="text-[#9B8F79]">5% Penalty</div>
                    <div className="font-mono-tabular text-[#FFB020]">−${formatUsd(r.penalty_amount)}</div>
                  </div>
                  <div className="rounded-md border border-[#262626] px-2 py-1.5">
                    <div className="text-[#9B8F79]">After Penalty</div>
                    <div className="font-mono-tabular text-[#E2E2EA]">${formatUsd(r.balance_after_penalty)}</div>
                  </div>
                  <div className="rounded-md border border-[#262626] px-2 py-1.5">
                    <div className="text-[#9B8F79]">Profit Recovered</div>
                    <div className="font-mono-tabular text-[#FF6B6B]">−${formatUsd(r.total_profit_withdrawn)}</div>
                  </div>
                  <div className="rounded-md border border-[#262626] px-2 py-1.5">
                    <div className="text-[#9B8F79]">Final Refund</div>
                    <div
                      className={`font-mono-tabular font-semibold ${
                        r.final_refund < 0 ? 'text-[#FF6B6B]' : r.final_refund === 0 ? 'text-[#9B8F79]' : 'text-[#3FE397]'
                      }`}
                    >
                      ${formatUsd(r.final_refund)}
                    </div>
                  </div>
                </div>
                {r.reason ? <div className="text-[11px] text-[#9B8F79] leading-relaxed">{r.reason}</div> : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Unified Staking Positions Table Card */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Fixed Plan Vault Positions</h2>
          <div className="flex items-center gap-1 p-1 bg-[#171717] rounded-lg">
            {STAKING_FILTERS.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                onClick={() => setStakingFilter(key)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  stakingFilter === key ? 'bg-[#262626] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile: Staking position cards (< md) */}
        <div className="md:hidden divide-y divide-[#262626]">
          {filteredStaking.length === 0 ? (
            <div className="py-10 px-4 text-center text-[#9B8F79] text-xs">No stake positions match this filter.</div>
          ) : (
            filteredStaking.map((s) => (
              <div key={s.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono-tabular font-medium text-[#E2E2EA] truncate">{s.id}</div>
                    <div className="font-medium text-[#E2E2EA] truncate">{s.user_name}</div>
                    <div className="text-xs text-[#9B8F79] font-mono-tabular truncate">{s.user_email}</div>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-right">
                    {s.status === 'EMERGENCY_WITHDRAWN' || s.status === 'EXIT_SETTLED' ? (
                      <span className="text-[#F0B90B] font-mono-tabular">
                        {stakingStatusLabel(s.status)} (-${formatUsd(s.exit_penalty_amount || s.penalty_amount || 0)})
                      </span>
                    ) : (
                      <span
                        className={
                          s.status === 'ACTIVE'
                            ? 'text-[#F0B90B]'
                            : s.status === 'EXIT_REQUESTED'
                              ? 'text-[#FFB020]'
                              : s.status === 'MATURED' || s.status === 'COMPLETED'
                                ? 'text-[#3FE397]'
                                : 'text-[#9B8F79]'
                        }
                      >
                        {stakingStatusLabel(s.status)}
                      </span>
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#9B8F79]">Plan · APR</span>
                  <span className="font-semibold text-[#E2E2EA] font-mono-tabular">
                    {s.package_code} · {s.annual_roi_pct}% APR
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Principal</span>
                    <span className="font-mono-tabular font-semibold text-[#E2E2EA]">${formatUsd(s.principal_amount)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Months Paid</span>
                    <span className="font-mono-tabular text-[#D3C5AC]">
                      {s.months_paid ?? Math.min(s.duration_months, (s.quarters_paid || 0) * 3)} / {s.duration_months}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Profit Balance</span>
                    <span className="font-mono-tabular font-medium">
                      {s.status === 'ACTIVE' ? (
                        <span className="text-[#F0B90B]">${formatUsd(s.accrued_profit || 0)}</span>
                      ) : (
                        <span className="text-[#9B8F79]">$0.00</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Profit Paid</span>
                    <span className="font-mono-tabular font-semibold text-[#3FE397]">+${formatUsd(s.total_profit_paid)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Withdrawn</span>
                    <span className="font-mono-tabular text-[#D3C5AC]">${formatUsd(s.total_profit_withdrawn || 0)}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#9B8F79]">Subscribed</span>
                  <span className="font-mono-tabular text-[#9B8F79] text-right">{formatDateTime(s.created_at)}</span>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#9B8F79]">Next Payout</span>
                  <span className="font-mono-tabular text-[#9B8F79] text-right">
                    {s.status === 'ACTIVE' ? formatDateTime(s.next_payout_at) : '—'}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="overview-table-scroll hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                <th className="py-3 px-4">Position ID</th>
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Plan · APR</th>
                <th className="py-3 px-4">Subscribed</th>
                <th className="py-3 px-4 text-right">Principal</th>
                <th className="py-3 px-4 text-right">Months Paid</th>
                <th className="py-3 px-4 text-right">Profit Balance</th>
                <th className="py-3 px-4 text-right">Profit Paid</th>
                <th className="py-3 px-4">Next Payout</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626] text-xs">
              {filteredStaking.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 px-4 text-center text-[#9B8F79]">
                    No stake positions match this filter.
                  </td>
                </tr>
              ) : (
                filteredStaking.map((s) => (
                  <tr key={s.id} className="hover:bg-[#262626]/60">
                    <td className="py-3 px-4 font-mono-tabular font-medium text-[#E2E2EA]">{s.id}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#E2E2EA]">{s.user_name}</div>
                      <div className="text-[#9B8F79] font-mono-tabular">{s.user_email}</div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#E2E2EA] font-mono-tabular">
                      {s.package_code} · {s.annual_roi_pct}% APR
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                      {formatDateTime(s.created_at)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA]">
                      ${formatUsd(s.principal_amount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-[#D3C5AC]">
                      {s.months_paid ?? Math.min(s.duration_months, (s.quarters_paid || 0) * 3)} / {s.duration_months}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-medium">
                      {s.status === 'ACTIVE' ? (
                        <span className="text-[#F0B90B]">${formatUsd(s.accrued_profit || 0)}</span>
                      ) : (
                        <span className="text-[#9B8F79]">$0.00</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#3FE397]">
                      +${formatUsd(s.total_profit_paid)}
                      <div className="text-[10px] font-normal text-[#9B8F79]">
                        ${formatUsd(s.total_profit_withdrawn || 0)} withdrawn
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                      {s.status === 'ACTIVE' ? (
                        formatDateTime(s.next_payout_at)
                      ) : (
                        <span className="text-[#9B8F79]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium">
                      {s.status === 'EMERGENCY_WITHDRAWN' || s.status === 'EXIT_SETTLED' ? (
                        <span className="text-[#F0B90B] font-semibold font-mono-tabular">
                          {stakingStatusLabel(s.status)} (-${formatUsd(s.exit_penalty_amount || s.penalty_amount || 0)})
                        </span>
                      ) : (
                        <span
                          className={
                            s.status === 'ACTIVE'
                              ? 'text-[#F0B90B]'
                              : s.status === 'EXIT_REQUESTED'
                                ? 'text-[#FFB020]'
                                : s.status === 'MATURED' || s.status === 'COMPLETED'
                                  ? 'text-[#3FE397]'
                                  : 'text-[#9B8F79]'
                          }
                        >
                          {stakingStatusLabel(s.status)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

interface AdminPresaleTabProps {
  data: AdminOverviewData;
  newTokenSym: string;
  setNewTokenSym: (v: string) => void;
  newTokenName: string;
  setNewTokenName: (v: string) => void;
  newLotPrice: string;
  setNewLotPrice: (v: string) => void;
  newTokensPerLot: string;
  setNewTokensPerLot: (v: string) => void;
  newWinPayout: string;
  setNewWinPayout: (v: string) => void;
  newTotalLots: string;
  setNewTotalLots: (v: string) => void;
  ticketFilter: 'ALL' | 'PENDING' | 'WIN' | 'LOSS';
  setTicketFilter: (v: 'ALL' | 'PENDING' | 'WIN' | 'LOSS') => void;
  filteredPresaleTickets: PresaleTicket[];
  runAction: RunActionFn;
}

export const AdminPresaleTab: React.FC<AdminPresaleTabProps> = ({
  data,
  newTokenSym,
  setNewTokenSym,
  newTokenName,
  setNewTokenName,
  newLotPrice,
  setNewLotPrice,
  newTokensPerLot,
  setNewTokensPerLot,
  newWinPayout,
  setNewWinPayout,
  newTotalLots,
  setNewTotalLots,
  ticketFilter,
  setTicketFilter,
  filteredPresaleTickets,
  runAction,
}) => {
  const [newStartAt, setNewStartAt] = useState('');
  const [newEndAt, setNewEndAt] = useState('');
  const [launchLogo, setLaunchLogo] = useState('');

  // Edit / view details state
  const [editRound, setEditRound] = useState<PresaleRound | null>(null);
  const [viewRound, setViewRound] = useState<PresaleRound | null>(null);
  const [editSharePrice, setEditSharePrice] = useState('');
  const [editSharesPerLot, setEditSharesPerLot] = useState('');
  const [editTotalShares, setEditTotalShares] = useState('');
  const [editWinPayout, setEditWinPayout] = useState('');
  const [editOpenDate, setEditOpenDate] = useState('');
  const [editCloseDate, setEditCloseDate] = useState('');
  const [editMinLots, setEditMinLots] = useState('');
  const [editMaxLots, setEditMaxLots] = useState('');
  const [editLogo, setEditLogo] = useState('');

  const inputCls =
    'w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]';
  const labelCls = 'block text-xs font-medium text-[#D3C5AC] mb-1';
  const intFmt = (n: number) => Math.max(0, Math.floor(Number(n) || 0)).toLocaleString('en-US');
  const sharesOf = (r: PresaleRound) =>
    Math.max(0, Number(r.total_lots || 0)) * Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
  const perLotOf = (r: PresaleRound) =>
    Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1)) * Number(r.lot_price || 0);
  const toLocalInput = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  // Reads an image file, resizes it to a small square and returns a compact data URL.
  const readLogoFile = (file: File | null, apply: (url: string) => void) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 96;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          apply(String(reader.result || ''));
          return;
        }
        const scale = Math.min(size / img.width, size / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
        apply(canvas.toDataURL('image/png'));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  // Launch form derived values
  const launchPerShare = Number(newLotPrice) || 0;
  const launchSharesPerLot = Math.max(0, Math.floor(Number(newTokensPerLot) || 0));
  const launchPerLot = launchPerShare * launchSharesPerLot;
  const launchTotalShares = Math.max(0, Math.floor(Number(newTotalLots) || 0));
  const launchTotalLots = launchSharesPerLot > 0 ? Math.ceil(launchTotalShares / launchSharesPerLot) : 0;

  // Edit form derived values
  const editSharesPerLotNum = Math.max(0, Math.floor(Number(editSharesPerLot) || 0));
  const editPerLot = editSharesPerLotNum * (Number(editSharePrice) || 0);
  const editTotalSharesNum = Math.max(0, Math.floor(Number(editTotalShares) || 0));
  const editTotalLots = editSharesPerLotNum > 0 ? Math.ceil(editTotalSharesNum / editSharesPerLotNum) : 0;

  const openEdit = (r: PresaleRound) => {
    const spl = Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
    setViewRound(null);
    setEditRound(r);
    setEditSharePrice(String(Number(r.lot_price || 0)));
    setEditSharesPerLot(String(spl));
    setEditTotalShares(String(Number(r.total_lots || 0) * spl));
    setEditWinPayout(String(Number(r.projected_win_payout || 0)));
    setEditOpenDate(toLocalInput(r.start_at || r.created_at));
    setEditCloseDate(toLocalInput(r.end_at || r.draw_date));
    setEditMinLots(String(Number(r.min_lots || 1)));
    setEditMaxLots(String(Number(r.max_lots || 0) || ''));
    setEditLogo(r.logo_url || '');
  };

  const [savingEdit, setSavingEdit] = useState(false);

  const saveEdit = async () => {
    if (!editRound || savingEdit) return;
    setSavingEdit(true);
    const round = editRound;
    const spl = Math.max(1, editSharesPerLotNum);
    const totalLots = Math.max(Math.max(1, Number(round.sold_lots || 0)), editTotalLots);
    try {
      await runAction(async () => {
        await apiFetch(`/api/admin/presale/rounds/${round.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            share_price: Number(editSharePrice),
            shares_per_lot: spl,
            total_lots: totalLots,
            projected_win_payout: Number(editWinPayout),
            start_at: editOpenDate ? new Date(editOpenDate).toISOString() : '',
            end_at: editCloseDate ? new Date(editCloseDate).toISOString() : '',
            min_lots: Number(editMinLots) || 1,
            ...(Number(editMaxLots) > 0 ? { max_lots: Number(editMaxLots) } : {}),
            logo_url: editLogo,
          }),
        });
        setEditRound(null);
        return `Token Launch round ${round.token_symbol} updated.`;
      });
    } finally {
      setSavingEdit(false);
    }
  };
  return (
    <div className="space-y-5">
      {/* Launch New Token Launch Round Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runAction(async () => {
            await apiFetch('/api/admin/presale/rounds', {
              method: 'POST',
              body: JSON.stringify({
                token_symbol: newTokenSym,
                token_name: newTokenName,
                lot_price: launchPerShare,
                tokens_per_lot: launchSharesPerLot,
                projected_win_payout: Number(newWinPayout),
                total_lots: launchTotalLots,
                total_issue_size: Number((launchTotalShares * launchPerShare).toFixed(2)),
                ...(launchLogo ? { logo_url: launchLogo } : {}),
                ...(newStartAt ? { start_at: new Date(newStartAt).toISOString() } : {}),
                ...(newEndAt ? { end_at: new Date(newEndAt).toISOString() } : {}),
              }),
            });
            const createdSym = newTokenSym.toUpperCase();
            setNewTokenSym('');
            setNewTokenName('');
            return `Published new Token Launch round (${createdSym}).`;
          });
        }}
        className="border border-[#262626] rounded-xl bg-[#0a0a0a] p-5 space-y-4"
      >
        <div className="pb-3 border-b border-[#262626]">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Launch New Token Launch Round</h2>
          <p className="text-xs text-[#9B8F79] mt-0.5">
            Configure per-share price, shares per lot and total allocation ({formatUsd(data.platformSettings?.presaleNetworkFeeUsd ?? 0.5)} USD fixed
            network fee per ticket).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className={labelCls}>Symbol</label>
            <input
              type="text"
              required
              placeholder="VELOX"
              value={newTokenSym}
              onChange={(e) => setNewTokenSym(e.target.value)}
              className={inputCls}
            />
          </div>
          <div className="lg:col-span-3">
            <label className={labelCls}>Project Name</label>
            <input
              type="text"
              required
              placeholder="Velox Settlement Network"
              value={newTokenName}
              onChange={(e) => setNewTokenName(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className={labelCls}>Per Share ($)</label>
            <input
              type="number"
              required
              min="0.000001"
              step="any"
              value={newLotPrice}
              onChange={(e) => setNewLotPrice(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Shares per Lot</label>
            <input
              type="number"
              required
              min="1"
              value={newTokensPerLot}
              onChange={(e) => setNewTokensPerLot(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Per Lot (USDT)</label>
            <div className="flex h-9 items-center rounded-lg border border-[#262626] bg-[#111111] px-3 text-xs font-mono-tabular font-semibold text-[#F0B90B]">
              ${formatUsd(launchPerLot)}
            </div>
          </div>
          <div>
            <label className={labelCls}>Win Estimate ($)</label>
            <input
              type="number"
              required
              min="1"
              value={newWinPayout}
              onChange={(e) => setNewWinPayout(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className={labelCls}>Total Shares Allocated</label>
            <input
              type="number"
              required
              min="1"
              value={newTotalLots}
              onChange={(e) => setNewTotalLots(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Open Market Date</label>
            <input type="datetime-local" value={newStartAt} onChange={(e) => setNewStartAt(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Closing Date</label>
            <input type="datetime-local" value={newEndAt} onChange={(e) => setNewEndAt(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Share Logo</label>
            <div className="flex h-9 items-center gap-2 rounded-lg border border-dashed border-[#4A4D55] bg-[#111111] px-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#262626] bg-[#171717]">
                {launchLogo ? (
                  <img src={launchLogo} alt="Share logo preview" className="h-full w-full object-cover" />
                ) : (
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-[#9B8F79]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
                )}
              </span>
              <label className="flex h-6 cursor-pointer items-center rounded-md border border-[#262626] bg-[#171717] px-2 text-[10px] font-medium text-[#D3C5AC] hover:bg-[#262626]">
                Attach
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    readLogoFile(file, setLaunchLogo);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
              {launchLogo && (
                <button type="button" onClick={() => setLaunchLogo('')} className="text-[10px] text-[#ff6b6b] hover:underline">
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-[#262626] pt-3">
          <p className="text-xs text-[#9B8F79] font-mono-tabular">
            {launchSharesPerLot > 0 && launchTotalShares > 0 ? (
              <>
                Per Lot: {intFmt(launchSharesPerLot)} share × ${formatUsd(launchPerShare)} ={' '}
                <span className="font-semibold text-[#F0B90B]">${formatUsd(launchPerLot)} USDT</span> · Total:{' '}
                {intFmt(launchTotalLots)} lots ({intFmt(launchTotalShares)} shares)
              </>
            ) : (
              <>Enter shares per lot and total shares to calculate the per-lot value.</>
            )}
          </p>
          <button
            type="submit"
            className="h-9 px-5 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold rounded-lg whitespace-nowrap"
          >
            Publish Token Launch
          </button>
        </div>
      </form>

      {/* Edit Token Launch Round */}
      {editRound && (
        <div className="border border-[#F0B90B]/40 rounded-xl bg-[#0a0a0a] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#262626]">
            <div>
              <h2 className="text-sm font-semibold text-[#E2E2EA]">Edit Token Launch Round · {editRound.token_symbol}</h2>
              <p className="text-xs text-[#9B8F79] mt-0.5">{editRound.token_name} · sold {editRound.sold_lots} lots (config changes apply to new subscriptions)</p>
            </div>
            <button
              type="button"
              onClick={() => setEditRound(null)}
              className="px-3 py-1.5 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] rounded-lg text-xs font-medium"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className={labelCls}>Per Share ($)</label>
              <input type="number" min="0.000001" step="any" value={editSharePrice} onChange={(e) => setEditSharePrice(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Shares per Lot</label>
              <input type="number" min="1" value={editSharesPerLot} onChange={(e) => setEditSharesPerLot(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Per Lot (USDT)</label>
              <div className="flex h-9 items-center rounded-lg border border-[#262626] bg-[#111111] px-3 text-xs font-mono-tabular font-semibold text-[#F0B90B]">
                ${formatUsd(editPerLot)}
              </div>
            </div>
            <div>
              <label className={labelCls}>Win Estimate ($)</label>
              <input type="number" min="1" value={editWinPayout} onChange={(e) => setEditWinPayout(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className={labelCls}>Total Shares Allocated</label>
              <input type="number" min="1" value={editTotalShares} onChange={(e) => setEditTotalShares(e.target.value)} className={inputCls} />
              <p className="mt-1 text-[10px] text-[#9B8F79] font-mono-tabular">= {intFmt(editTotalLots)} lots</p>
            </div>
            <div>
              <label className={labelCls}>Open Market Date</label>
              <input type="datetime-local" value={editOpenDate} onChange={(e) => setEditOpenDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Closing Date</label>
              <input type="datetime-local" value={editCloseDate} onChange={(e) => setEditCloseDate(e.target.value)} className={inputCls} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className={labelCls}>Min Lots</label>
                <input type="number" min="1" value={editMinLots} onChange={(e) => setEditMinLots(e.target.value)} className={inputCls} />
              </div>
              <div>
                <label className={labelCls}>Max Lots</label>
                <input type="number" min="1" value={editMaxLots} onChange={(e) => setEditMaxLots(e.target.value)} className={inputCls} />
              </div>
            </div>
            <div>
              <label className={labelCls}>Share Logo</label>
              <div className="flex h-9 items-center gap-2 rounded-lg border border-dashed border-[#4A4D55] bg-[#111111] px-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#262626] bg-[#171717]">
                  {editLogo ? (
                    <img src={editLogo} alt="Share logo preview" className="h-full w-full object-cover" />
                  ) : (
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5 text-[#9B8F79]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>
                  )}
                </span>
                <label className="flex h-6 cursor-pointer items-center rounded-md border border-[#262626] bg-[#171717] px-2 text-[10px] font-medium text-[#D3C5AC] hover:bg-[#262626]">
                  Attach
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      readLogoFile(file, setEditLogo);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
                {editLogo && (
                  <button type="button" onClick={() => setEditLogo('')} className="text-[10px] text-[#ff6b6b] hover:underline">
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[#262626] pt-3">
            <button
              type="button"
              onClick={() => setEditRound(null)}
              className="h-9 px-4 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] rounded-lg text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveEdit}
              disabled={savingEdit}
              className="h-9 px-5 inline-flex items-center justify-center gap-1.5 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-75 disabled:cursor-wait text-[#000000] text-xs font-bold rounded-lg"
            >
              {savingEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{savingEdit ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </div>
      )}

      {/* View IPO Round Details */}
      {viewRound && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="ipo-view-title">
          <button type="button" aria-label="Close" onClick={() => setViewRound(null)} className="absolute inset-0 bg-black/70" />
          <div className="relative w-full max-w-lg rounded-xl border border-[#262626] bg-[#0d0d0d] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#262626] px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                {viewRound.logo_url && (
                  <img
                    src={viewRound.logo_url}
                    alt={`${viewRound.token_symbol} logo`}
                    className="h-9 w-9 shrink-0 rounded-full border border-[#262626] object-cover"
                  />
                )}
                <div className="min-w-0">
                  <h3 id="ipo-view-title" className="text-sm font-semibold text-[#E2E2EA]">
                    {viewRound.token_name} ({viewRound.token_symbol})
                  </h3>
                  <p className="text-xs text-[#9B8F79] mt-0.5">
                    {viewRound.status} · Sold {viewRound.sold_lots} / {viewRound.total_lots} lots
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewRound(null)}
                aria-label="Close details"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#262626] bg-[#171717] text-[#D3C5AC] hover:bg-[#262626]"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 p-5">
              {[
                { label: 'Per Share', value: `$${formatUsd(viewRound.lot_price)}` },
                { label: 'Shares per Lot', value: intFmt(Math.max(1, Number(viewRound.tokens_per_lot || viewRound.lot_size || 1))) },
                { label: 'Per Lot', value: `$${formatUsd(perLotOf(viewRound))} USDT` },
                { label: 'Total Shares Allocated', value: intFmt(sharesOf(viewRound)) },
                { label: 'Total Lots', value: intFmt(Number(viewRound.total_lots || 0)) },
                { label: 'Win Estimate', value: `$${formatUsd(viewRound.projected_win_payout)} USDT` },
                { label: 'Open Market Date', value: viewRound.start_at ? formatDateTime(viewRound.start_at) : 'TBA' },
                { label: 'Closing Date', value: viewRound.end_at ? formatDateTime(viewRound.end_at) : formatDateTime(viewRound.draw_date) },
                { label: 'Min Lots', value: String(viewRound.min_lots ?? 1) },
                { label: 'Max Lots', value: String(viewRound.max_lots ?? '-') },
              ].map((row) => (
                <div key={row.label} className="rounded-lg border border-[#262626] bg-[#111111] px-3 py-2">
                  <div className="text-[10px] text-[#9B8F79]">{row.label}</div>
                  <div className="truncate text-xs font-semibold text-[#E2E2EA] font-mono-tabular">{row.value}</div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#262626] px-5 py-3">
              <button
                type="button"
                onClick={() => setViewRound(null)}
                className="h-9 px-4 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] rounded-lg text-xs font-medium"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => openEdit(viewRound)}
                className="h-9 px-5 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold rounded-lg"
              >
                Edit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active & Historical Presale Rounds */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d]">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Active &amp; Historical Token Launch Rounds</h2>
        </div>
        {/* Mobile: Presale round cards (< md) */}
        <div className="md:hidden divide-y divide-[#262626]">
          {data.presaleRounds.map((r) => (
            <div key={r.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-[#E2E2EA] truncate">{r.token_symbol}</div>
                  <div className="text-xs text-[#9B8F79] truncate">{r.token_name}</div>
                </div>
                <span className={`shrink-0 text-xs font-semibold ${r.status === 'OPEN' ? 'text-[#3FE397]' : 'text-[#9B8F79]'}`}>
                  {r.status}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Per Share</span>
                  <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(r.lot_price)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Shares / Lot</span>
                  <span className="font-mono-tabular text-[#D3C5AC]">{r.tokens_per_lot}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Per Lot</span>
                  <span className="font-mono-tabular text-[#F0B90B]">${formatUsd(perLotOf(r))}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Win Estimate</span>
                  <span className="font-mono-tabular text-[#3FE397] font-semibold">${formatUsd(r.projected_win_payout)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Total Shares</span>
                  <span className="font-mono-tabular text-[#E2E2EA]">{intFmt(sharesOf(r))}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Sold / Total</span>
                  <span className="font-mono-tabular text-[#E2E2EA]">
                    {r.sold_lots} / {r.total_lots}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setViewRound(r)}
                  className="inline-flex flex-1 items-center justify-center min-h-[44px] px-3 border border-[#262626] bg-[#171717] text-[#D3C5AC] rounded-lg text-xs font-medium whitespace-nowrap"
                >
                  View Details
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(r)}
                  className="inline-flex flex-1 items-center justify-center min-h-[44px] px-3 border border-[#F0B90B]/40 bg-[#F0B90B]/15 text-[#F0B90B] rounded-lg text-xs font-semibold whitespace-nowrap"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() =>
                    runAction(async () => {
                      const next = r.status === 'OPEN' ? 'CLOSED' : 'OPEN';
                      await apiFetch(`/api/admin/presale/rounds/${r.id}/status`, {
                        method: 'POST',
                        body: JSON.stringify({ status: next }),
                      });
                      return `Token Launch round ${r.token_symbol} set to ${next}.`;
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center min-h-[44px] px-3 border border-[#262626] bg-[#171717] text-[#D3C5AC] rounded-lg text-xs font-medium whitespace-nowrap"
                >
                  {r.status === 'OPEN' ? 'Close Round' : 'Reopen Round'}
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="overview-table-scroll hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                <th className="py-3 px-4">Token</th>
                <th className="py-3 px-4 text-right">Per Share</th>
                <th className="py-3 px-4 text-right">Shares / Lot</th>
                <th className="py-3 px-4 text-right">Per Lot</th>
                <th className="py-3 px-4 text-right">Total Shares</th>
                <th className="py-3 px-4 text-right">Win Estimate</th>
                <th className="py-3 px-4 text-right">Sold / Total Lots</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626] text-xs">
              {data.presaleRounds.map((r) => (
                <tr key={r.id} className="hover:bg-[#262626]/60">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#E2E2EA]">{r.token_symbol}</div>
                    <div className="text-[#9B8F79]">{r.token_name}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#E2E2EA]">${formatUsd(r.lot_price)}</td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#D3C5AC]">{r.tokens_per_lot}</td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#F0B90B]">${formatUsd(perLotOf(r))}</td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#E2E2EA]">{intFmt(sharesOf(r))}</td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#3FE397] font-semibold">
                    ${formatUsd(r.projected_win_payout)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#E2E2EA]">
                    {r.sold_lots} / {r.total_lots}
                  </td>
                  <td className="py-3 px-4 font-medium">
                    <span className={r.status === 'OPEN' ? 'text-[#3FE397]' : 'text-[#9B8F79]'}>{r.status}</span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setViewRound(r)}
                        className="px-3 py-1.5 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] rounded-lg font-medium whitespace-nowrap"
                      >
                        View Details
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(r)}
                        className="px-3 py-1.5 border border-[#F0B90B]/40 bg-[#F0B90B]/15 hover:bg-[#F0B90B]/25 text-[#F0B90B] rounded-lg font-semibold whitespace-nowrap"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(async () => {
                            const next = r.status === 'OPEN' ? 'CLOSED' : 'OPEN';
                            await apiFetch(`/api/admin/presale/rounds/${r.id}/status`, {
                              method: 'POST',
                              body: JSON.stringify({ status: next }),
                            });
                            return `Token Launch round ${r.token_symbol} set to ${next}.`;
                          })
                        }
                        className="px-3 py-1.5 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] rounded-lg font-medium whitespace-nowrap"
                      >
                        {r.status === 'OPEN' ? 'Close Round' : 'Reopen Round'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Token Launch Draw Tickets Settlement Queue */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Token Launch Draw Tickets — Settle Win / Loss Results</h2>
          <div className="flex items-center gap-1 p-1 bg-[#171717] rounded-lg">
            {(['ALL', 'PENDING', 'WIN', 'LOSS'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setTicketFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ticketFilter === st ? 'bg-[#262626] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                {st === 'ALL' ? 'All' : st}
              </button>
            ))}
          </div>
        </div>
        {/* Mobile: Presale ticket cards (< md) */}
        <div className="md:hidden divide-y divide-[#262626]">
          {filteredPresaleTickets.length === 0 ? (
            <div className="py-10 px-4 text-center text-[#9B8F79] text-xs">No Token Launch tickets match this filter.</div>
          ) : (
            filteredPresaleTickets.map((t) => (
              <div key={t.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono-tabular font-medium text-[#E2E2EA] truncate">{t.id}</div>
                    <div className="text-xs text-[#9B8F79] truncate">
                      {t.user_name} ({t.user_email})
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-semibold">
                    <span
                      className={
                        t.result === 'WIN' ? 'text-[#3FE397]' : t.result === 'LOSS' ? 'text-[#ff3b3b]' : 'text-[#F0B90B]'
                      }
                    >
                      {t.result}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Token</span>
                    <span className="font-semibold text-[#E2E2EA]">{t.token_symbol}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#9B8F79]">Lots</span>
                    <span className="font-mono-tabular text-[#D3C5AC]">{t.lots_count}</span>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-[#9B8F79]">Principal (excl. Fee)</span>
                  <span className="font-mono-tabular font-semibold text-[#E2E2EA]">${formatUsd(t.principal_paid)}</span>
                </div>
                {t.result === 'PENDING' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        runAction(async () => {
                          await apiFetch(`/api/admin/presale/tickets/${t.id}/settle`, {
                            method: 'POST',
                            body: JSON.stringify({ result: 'WIN' }),
                          });
                          return `Settled ${t.id} as WIN — credited tokens + profit to ${t.user_name}'s Claimable Wallet.`;
                        })
                      }
                      className="inline-flex items-center justify-center min-h-[44px] px-4 bg-[#00C77E] text-white rounded-lg text-xs font-medium whitespace-nowrap"
                    >
                      Set WIN
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(async () => {
                          await apiFetch(`/api/admin/presale/tickets/${t.id}/settle`, {
                            method: 'POST',
                            body: JSON.stringify({ result: 'LOSS' }),
                          });
                          return `Settled ${t.id} as LOSS — refunded $${formatUsd(t.principal_paid)} principal (excl. $${formatUsd(t.fee_paid)} fee) to Claimable Wallet.`;
                        })
                      }
                      className="inline-flex items-center justify-center min-h-[44px] px-4 border border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#F0B90B] rounded-lg text-xs font-medium whitespace-nowrap"
                    >
                      Set LOSS (Refund)
                    </button>
                  </div>
                ) : (
                  <div className="text-xs font-mono-tabular text-[#9B8F79]">Paid ${formatUsd(t.payout_amount)}</div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="overview-table-scroll hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                <th className="py-3 px-4">Ticket / User</th>
                <th className="py-3 px-4">Token</th>
                <th className="py-3 px-4 text-right">Lots</th>
                <th className="py-3 px-4 text-right">Principal (excl. Fee)</th>
                <th className="py-3 px-4">Result</th>
                <th className="py-3 px-4 text-right">Admin Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626] text-xs">
              {filteredPresaleTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[#9B8F79]">
                    No Token Launch tickets match this filter.
                  </td>
                </tr>
              ) : (
                filteredPresaleTickets.map((t) => (
                  <tr key={t.id} className="hover:bg-[#262626]/60">
                    <td className="py-3 px-4">
                      <div className="font-mono-tabular font-medium text-[#E2E2EA]">{t.id}</div>
                      <div className="text-[#9B8F79]">
                        {t.user_name} ({t.user_email})
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#E2E2EA]">{t.token_symbol}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-[#D3C5AC]">{t.lots_count}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA]">
                      ${formatUsd(t.principal_paid)}
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      <span
                        className={
                          t.result === 'WIN'
                            ? 'text-[#3FE397]'
                            : t.result === 'LOSS'
                            ? 'text-[#ff3b3b]'
                            : 'text-[#F0B90B]'
                        }
                      >
                        {t.result}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {t.result === 'PENDING' ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              runAction(async () => {
                                await apiFetch(`/api/admin/presale/tickets/${t.id}/settle`, {
                                  method: 'POST',
                                  body: JSON.stringify({ result: 'WIN' }),
                                });
                                return `Settled ${t.id} as WIN — credited tokens + profit to ${t.user_name}'s Claimable Wallet.`;
                              })
                            }
                            className="px-3 py-1.5 bg-[#00C77E] hover:bg-[#00A96B] text-white rounded-lg font-medium whitespace-nowrap"
                          >
                            Set WIN
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              runAction(async () => {
                                await apiFetch(`/api/admin/presale/tickets/${t.id}/settle`, {
                                  method: 'POST',
                                  body: JSON.stringify({ result: 'LOSS' }),
                                });
                                return `Settled ${t.id} as LOSS — refunded $${formatUsd(t.principal_paid)} principal (excl. $${formatUsd(t.fee_paid)} fee) to Claimable Wallet.`;
                              })
                            }
                            className="px-3 py-1.5 border border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#F0B90B] hover:bg-[#F0B90B]/20 rounded-lg font-medium whitespace-nowrap"
                          >
                            Set LOSS (Refund)
                          </button>
                        </div>
                      ) : (
                        <span className="font-mono-tabular text-[#9B8F79]">Paid ${formatUsd(t.payout_amount)}</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
