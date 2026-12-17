import React, { useState } from 'react';
import { apiFetch, formatDateTime, formatUsd } from '../../lib/api';
import type { PresaleTicket, StakingExitRequest, StakingPosition } from '../../types';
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
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Stake Vault Positions</h2>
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

        <div className="hidden md:block overflow-x-auto">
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
  const [newMinLots, setNewMinLots] = useState('1');
  const [newMaxLots, setNewMaxLots] = useState('500');
  const [newStartAt, setNewStartAt] = useState('');
  const [newEndAt, setNewEndAt] = useState('');
  const inputCls =
    'w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]';
  return (
    <div className="space-y-5">
      {/* Launch New Presale Round Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runAction(async () => {
            await apiFetch('/api/admin/presale/rounds', {
              method: 'POST',
              body: JSON.stringify({
                token_symbol: newTokenSym,
                token_name: newTokenName,
                lot_price: Number(newLotPrice),
                tokens_per_lot: Number(newTokensPerLot),
                projected_win_payout: Number(newWinPayout),
                total_lots: Number(newTotalLots),
                min_lots: Number(newMinLots) || 1,
                max_lots: Number(newMaxLots) || undefined,
                ...(newStartAt ? { start_at: new Date(newStartAt).toISOString() } : {}),
                ...(newEndAt ? { end_at: new Date(newEndAt).toISOString() } : {}),
              }),
            });
            const createdSym = newTokenSym.toUpperCase();
            setNewTokenSym('');
            setNewTokenName('');
            return `Launched new IPO round (${createdSym}).`;
          });
        }}
        className="border border-[#262626] rounded-xl bg-[#0a0a0a] p-5 space-y-4"
      >
        <div className="pb-3 border-b border-[#262626]">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Launch New IPO Round</h2>
          <p className="text-xs text-[#9B8F79] mt-0.5">
            Configure lot allocation, token yield per lot, and projected winning payout ($
            {formatUsd(data.platformSettings?.presaleNetworkFeeUsd ?? 0.5)} fixed network fee per ticket).
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Symbol</label>
            <input
              type="text"
              required
              placeholder="VELOX"
              value={newTokenSym}
              onChange={(e) => setNewTokenSym(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Project Name</label>
            <input
              type="text"
              required
              placeholder="Velox Settlement Network"
              value={newTokenName}
              onChange={(e) => setNewTokenName(e.target.value)}
              className="w-full h-9 px-3 text-xs bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Lot Price ($)</label>
            <input
              type="number"
              required
              min="1"
              value={newLotPrice}
              onChange={(e) => setNewLotPrice(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Tokens / Lot</label>
            <input
              type="number"
              required
              min="1"
              value={newTokensPerLot}
              onChange={(e) => setNewTokensPerLot(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Win Payout ($)</label>
            <input
              type="number"
              required
              min="1"
              value={newWinPayout}
              onChange={(e) => setNewWinPayout(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
            />
          </div>
          <div className="flex gap-2">
            <div className="w-24">
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Lots</label>
              <input
                type="number"
                required
                min="1"
                value={newTotalLots}
                onChange={(e) => setNewTotalLots(e.target.value)}
                className="w-full h-9 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <button
              type="submit"
              className="flex-1 h-9 mt-auto px-3 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold rounded-lg whitespace-nowrap"
            >
              Launch
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Min Lots</label>
            <input type="number" min="1" value={newMinLots} onChange={(e) => setNewMinLots(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Max Lots</label>
            <input type="number" min="1" value={newMaxLots} onChange={(e) => setNewMaxLots(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Subscription Start</label>
            <input type="datetime-local" value={newStartAt} onChange={(e) => setNewStartAt(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Subscription End</label>
            <input type="datetime-local" value={newEndAt} onChange={(e) => setNewEndAt(e.target.value)} className={inputCls} />
          </div>
        </div>
      </form>

      {/* Active & Historical Presale Rounds */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d]">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Active &amp; Historical IPO Rounds</h2>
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
                  <span className="text-[#9B8F79]">Lot Price</span>
                  <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(r.lot_price)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Tokens / Lot</span>
                  <span className="font-mono-tabular text-[#D3C5AC]">{r.tokens_per_lot}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Win Payout</span>
                  <span className="font-mono-tabular text-[#3FE397] font-semibold">${formatUsd(r.projected_win_payout)}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9B8F79]">Sold / Total</span>
                  <span className="font-mono-tabular text-[#E2E2EA]">
                    {r.sold_lots} / {r.total_lots}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  runAction(async () => {
                    const next = r.status === 'OPEN' ? 'CLOSED' : 'OPEN';
                    await apiFetch(`/api/admin/presale/rounds/${r.id}/status`, {
                      method: 'POST',
                      body: JSON.stringify({ status: next }),
                    });
                    return `IPO round ${r.token_symbol} set to ${next}.`;
                  })
                }
                className="inline-flex items-center justify-center min-h-[44px] px-4 border border-[#262626] bg-[#171717] text-[#D3C5AC] rounded-lg text-xs font-medium whitespace-nowrap"
              >
                {r.status === 'OPEN' ? 'Close Round' : 'Reopen Round'}
              </button>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                <th className="py-3 px-4">Token</th>
                <th className="py-3 px-4 text-right">Lot Price</th>
                <th className="py-3 px-4 text-right">Tokens / Lot</th>
                <th className="py-3 px-4 text-right">Win Payout</th>
                <th className="py-3 px-4 text-right">Sold / Total Lots</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Round Control</th>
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
                    <button
                      type="button"
                      onClick={() =>
                        runAction(async () => {
                          const next = r.status === 'OPEN' ? 'CLOSED' : 'OPEN';
                          await apiFetch(`/api/admin/presale/rounds/${r.id}/status`, {
                            method: 'POST',
                            body: JSON.stringify({ status: next }),
                          });
                          return `IPO round ${r.token_symbol} set to ${next}.`;
                        })
                      }
                      className="px-3 py-1.5 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] rounded-lg font-medium whitespace-nowrap"
                    >
                      {r.status === 'OPEN' ? 'Close Round' : 'Reopen Round'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* IPO Draw Tickets Settlement Queue */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">IPO Draw Tickets — Settle Win / Loss Results</h2>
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
            <div className="py-10 px-4 text-center text-[#9B8F79] text-xs">No IPO tickets match this filter.</div>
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

        <div className="hidden md:block overflow-x-auto">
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
                    No IPO tickets match this filter.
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
