import React from 'react';
import { apiFetch, formatDateTime, formatUsd } from '../../lib/api';
import type { PresaleTicket, StakingPosition } from '../../types';
import type { AdminMetrics, AdminOverviewData, RunActionFn } from './adminTypes';

interface AdminStakingTabProps {
  metrics: AdminMetrics;
  stakingFilter: 'ALL' | 'ACTIVE' | 'COMPLETED' | 'EMERGENCY_WITHDRAWN';
  setStakingFilter: (v: 'ALL' | 'ACTIVE' | 'COMPLETED' | 'EMERGENCY_WITHDRAWN') => void;
  filteredStaking: StakingPosition[];
  runAction: RunActionFn;
}

export const AdminStakingTab: React.FC<AdminStakingTabProps> = ({
  metrics,
  stakingFilter,
  setStakingFilter,
  filteredStaking,
  runAction,
}) => {
  return (
    <div className="space-y-5">
      {/* Hairline 3-Column Vault Operations Strip */}
      <div className="border border-[#33353B] rounded-xl bg-[#191B21] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#33353B]">
        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="text-xs font-medium text-[#9B8F79]">Vault Custody TVL</div>
            <div className="mt-1 text-2xl font-bold font-mono-tabular text-[#E2E2EA]">
              ${formatUsd(metrics.totalStakedPrincipal)}
            </div>
            <p className="mt-1 text-xs text-[#9B8F79] font-mono-tabular">
              {metrics.activeStakingCount} active · ${formatUsd(metrics.totalStakingProfitPaid)} paid
            </p>
          </div>
          <div className="text-xs text-[#9B8F79] pt-2 border-t border-[#33353B] font-mono-tabular">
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
            <h3 className="mt-1 text-sm font-semibold text-[#E2E2EA]">Auto Daily Profit Accrual</h3>
            <p className="mt-1 text-xs text-[#9B8F79]">
              Automatically credits 1 day of APR profit every day at 12:00 AM to users&apos; Profit Balance (locked until 30-day cycle completes).
            </p>
          </div>
          <div className="pt-2 border-t border-[#33353B] text-xs font-mono-tabular text-[#9B8F79]">
            Runs automatically every 60s · No manual action needed
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#F0B90B]">Monthly Yield Distribution</span>
              <span className="px-2 py-0.5 text-xs font-semibold bg-[#3FE397]/12 text-[#3FE397] border border-[#3FE397]/30 rounded">
                Automated
              </span>
            </div>
            <h3 className="mt-1 text-sm font-semibold text-[#E2E2EA]">Auto 30-Day Cycle Unlock</h3>
            <p className="mt-1 text-xs text-[#9B8F79]">
              Automatically unlocks each completed 30-day staking cycle and transfers APR profit directly to Claimable Wallet.
            </p>
          </div>
          <div className="pt-2 border-t border-[#33353B] text-xs font-mono-tabular text-[#9B8F79]">
            Settles automatically at Day 30 · No manual action needed
          </div>
        </div>
      </div>

      {/* Unified Staking Positions Table Card */}
      <div className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Staking Vault Positions</h2>
          <div className="flex items-center gap-1 p-1 bg-[#282A30] rounded-lg">
            {(['ALL', 'ACTIVE', 'COMPLETED', 'EMERGENCY_WITHDRAWN'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStakingFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  stakingFilter === st ? 'bg-[#33353B] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                {st === 'ALL' ? 'All' : st === 'EMERGENCY_WITHDRAWN' ? 'Emergency' : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile: Staking position cards (< md) */}
        <div className="md:hidden divide-y divide-[#33353B]">
          {filteredStaking.length === 0 ? (
            <div className="py-10 px-4 text-center text-[#9B8F79] text-xs">No staking positions match this filter.</div>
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
                    {s.status === 'EMERGENCY_WITHDRAWN' ? (
                      <span className="text-[#F0B90B] font-mono-tabular">Emergency (-${formatUsd(s.penalty_amount || 0)})</span>
                    ) : (
                      <span className={s.status === 'ACTIVE' ? 'text-[#F0B90B]' : 'text-[#3FE397]'}>{s.status}</span>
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
              <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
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
            <tbody className="divide-y divide-[#33353B] text-xs">
              {filteredStaking.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 px-4 text-center text-[#9B8F79]">
                    No staking positions match this filter.
                  </td>
                </tr>
              ) : (
                filteredStaking.map((s) => (
                  <tr key={s.id} className="hover:bg-[#33353B]/60">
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
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                      {s.status === 'ACTIVE' ? (
                        formatDateTime(s.next_payout_at)
                      ) : (
                        <span className="text-[#9B8F79]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-medium">
                      {s.status === 'EMERGENCY_WITHDRAWN' ? (
                        <span className="text-[#F0B90B] font-semibold font-mono-tabular">
                          Emergency (-${formatUsd(s.penalty_amount || 0)})
                        </span>
                      ) : (
                        <span className={s.status === 'ACTIVE' ? 'text-[#F0B90B]' : 'text-[#3FE397]'}>{s.status}</span>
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
              }),
            });
            const createdSym = newTokenSym.toUpperCase();
            setNewTokenSym('');
            setNewTokenName('');
            return `Launched new Coin Presale round (${createdSym}).`;
          });
        }}
        className="border border-[#33353B] rounded-xl bg-[#191B21] p-5 space-y-4"
      >
        <div className="pb-3 border-b border-[#33353B]">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Launch New Coin Presale Round</h2>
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
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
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
              className="w-full h-9 px-3 text-xs bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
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
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#282A30] text-[#E2E2EA] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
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
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#282A30] text-[#E2E2EA] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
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
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#282A30] text-[#E2E2EA] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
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
                className="w-full h-9 px-2.5 text-xs font-mono-tabular bg-[#282A30] text-[#E2E2EA] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <button
              type="submit"
              className="flex-1 h-9 mt-auto px-3 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#111319] text-xs font-bold rounded-lg whitespace-nowrap"
            >
              Launch
            </button>
          </div>
        </div>
      </form>

      {/* Active & Historical Presale Rounds */}
      <div className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26]">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Active &amp; Historical Presale Rounds</h2>
        </div>
        {/* Mobile: Presale round cards (< md) */}
        <div className="md:hidden divide-y divide-[#33353B]">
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
                    return `Presale round ${r.token_symbol} set to ${next}.`;
                  })
                }
                className="inline-flex items-center justify-center min-h-[44px] px-4 border border-[#33353B] bg-[#282A30] text-[#D3C5AC] rounded-lg text-xs font-medium whitespace-nowrap"
              >
                {r.status === 'OPEN' ? 'Close Round' : 'Reopen Round'}
              </button>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                <th className="py-3 px-4">Token</th>
                <th className="py-3 px-4 text-right">Lot Price</th>
                <th className="py-3 px-4 text-right">Tokens / Lot</th>
                <th className="py-3 px-4 text-right">Win Payout</th>
                <th className="py-3 px-4 text-right">Sold / Total Lots</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Round Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#33353B] text-xs">
              {data.presaleRounds.map((r) => (
                <tr key={r.id} className="hover:bg-[#33353B]/60">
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
                          return `Presale round ${r.token_symbol} set to ${next}.`;
                        })
                      }
                      className="px-3 py-1.5 border border-[#33353B] bg-[#282A30] hover:bg-[#33353B] text-[#D3C5AC] rounded-lg font-medium whitespace-nowrap"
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

      {/* Presale Draw Tickets Settlement Queue */}
      <div className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#E2E2EA]">Presale Draw Tickets — Settle Win / Loss Results</h2>
          <div className="flex items-center gap-1 p-1 bg-[#282A30] rounded-lg">
            {(['ALL', 'PENDING', 'WIN', 'LOSS'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setTicketFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ticketFilter === st ? 'bg-[#33353B] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                {st === 'ALL' ? 'All' : st}
              </button>
            ))}
          </div>
        </div>
        {/* Mobile: Presale ticket cards (< md) */}
        <div className="md:hidden divide-y divide-[#33353B]">
          {filteredPresaleTickets.length === 0 ? (
            <div className="py-10 px-4 text-center text-[#9B8F79] text-xs">No presale tickets match this filter.</div>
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
                        t.result === 'WIN' ? 'text-[#3FE397]' : t.result === 'LOSS' ? 'text-[#F6465D]' : 'text-[#F0B90B]'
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
              <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                <th className="py-3 px-4">Ticket / User</th>
                <th className="py-3 px-4">Token</th>
                <th className="py-3 px-4 text-right">Lots</th>
                <th className="py-3 px-4 text-right">Principal (excl. Fee)</th>
                <th className="py-3 px-4">Result</th>
                <th className="py-3 px-4 text-right">Admin Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#33353B] text-xs">
              {filteredPresaleTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[#9B8F79]">
                    No presale tickets match this filter.
                  </td>
                </tr>
              ) : (
                filteredPresaleTickets.map((t) => (
                  <tr key={t.id} className="hover:bg-[#33353B]/60">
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
                            ? 'text-[#F6465D]'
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
