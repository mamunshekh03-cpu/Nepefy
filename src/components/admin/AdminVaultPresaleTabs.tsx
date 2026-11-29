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
      {/* Hairline 4-Column Vault Operations Strip */}
      <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#2B3139]">
        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="text-xs font-medium text-[#848E9C]">Vault Custody TVL</div>
            <div className="mt-1 text-2xl font-bold font-mono-tabular text-[#EAECEF]">
              ${formatUsd(metrics.totalStakedPrincipal)}
            </div>
            <p className="mt-1 text-xs text-[#848E9C] font-mono-tabular">
              {metrics.activeStakingCount} active · ${formatUsd(metrics.totalStakingProfitPaid)} paid
            </p>
          </div>
          <div className="text-xs text-[#848E9C] pt-2 border-t border-[#2B3139] font-mono-tabular">
            Plans: 6M (18%) · 12M (20%) · 24M (22%) · 36M (25%)
          </div>
        </div>

        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="text-xs font-medium text-[#0ECB81]">Daily Profit Engine</div>
            <h3 className="mt-1 text-sm font-semibold text-[#EAECEF]">Run Daily Profit (+1 Day)</h3>
            <p className="mt-1 text-xs text-[#848E9C]">
              Credits 1 day of APR profit to users&apos; Profit Balance (locked until 30-day cycle completes).
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              runAction(async () => {
                const res = await apiFetch<{ positionsAccrued: number; totalDailyCredited: number }>(
                  '/api/admin/staking/run-daily-accrual',
                  { method: 'POST' }
                );
                return `Accrued +$${formatUsd(res.totalDailyCredited)} daily profit to Profit Balance across ${res.positionsAccrued} active vault(s).`;
              })
            }
            className="w-full h-9 bg-[#20B26C] hover:bg-[#1A9E5F] text-white text-xs font-semibold rounded-lg transition-colors"
          >
            Credit Daily Profit (+1 Day)
          </button>
        </div>

        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="text-xs font-medium text-[#F7A600]">Monthly Yield Distribution</div>
            <h3 className="mt-1 text-sm font-semibold text-[#EAECEF]">Run Monthly Staking Payout</h3>
            <p className="mt-1 text-xs text-[#848E9C]">
              Credits 1 month of APR profit for active staking positions directly to Claimable Wallet.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              runAction(async () => {
                const res = await apiFetch<{ positionsProcessed: number; totalPaid: number }>(
                  '/api/admin/staking/run-monthly-payout',
                  { method: 'POST' }
                );
                return `Distributed $${formatUsd(res.totalPaid)} monthly yield across ${res.positionsProcessed} active staking position(s).`;
              })
            }
            className="w-full h-9 bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold rounded-lg transition-colors"
          >
            Distribute Monthly Profits
          </button>
        </div>

        <div className="p-5 flex flex-col justify-between space-y-3">
          <div>
            <div className="text-xs font-medium text-[#F7A600]">Staker Monthly Incentive</div>
            <h3 className="mt-1 text-sm font-semibold text-[#EAECEF]">Run Monthly Staking Draw</h3>
            <p className="mt-1 text-xs text-[#848E9C]">
              Selects an active staker and credits a $150.00 monthly draw bonus into Claimable Wallet.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              runAction(async () => {
                const res = await apiFetch<{ winnerName: string; bonus: number }>(
                  '/api/admin/staking/run-monthly-draw',
                  { method: 'POST' }
                );
                return `Monthly Staking Draw won by ${res.winnerName} (+$${formatUsd(res.bonus)} to Claimable Wallet).`;
              })
            }
            className="w-full h-9 border border-[#2B3139] bg-[#1E2329] hover:bg-[#252A32] text-[#EAECEF] text-xs font-semibold rounded-lg transition-colors"
          >
            Execute Monthly Staking Draw
          </button>
        </div>
      </div>

      {/* Unified Staking Positions Table Card */}
      <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#EAECEF]">Staking Vault Positions</h2>
          <div className="flex items-center gap-1 p-1 bg-[#1E2329] rounded-lg">
            {(['ALL', 'ACTIVE', 'COMPLETED', 'EMERGENCY_WITHDRAWN'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStakingFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  stakingFilter === st ? 'bg-[#252A32] text-[#F7A600] font-semibold' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {st === 'ALL' ? 'All' : st === 'EMERGENCY_WITHDRAWN' ? 'Emergency' : st.charAt(0) + st.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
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
            <tbody className="divide-y divide-[#2B3139] text-xs">
              {filteredStaking.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-10 px-4 text-center text-[#848E9C]">
                    No staking positions match this filter.
                  </td>
                </tr>
              ) : (
                filteredStaking.map((s) => (
                  <tr key={s.id} className="hover:bg-[#252A32]/60">
                    <td className="py-3 px-4 font-mono-tabular font-medium text-[#EAECEF]">{s.id}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#EAECEF]">{s.user_name}</div>
                      <div className="text-[#848E9C] font-mono-tabular">{s.user_email}</div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#EAECEF] font-mono-tabular">
                      {s.package_code} · {s.annual_roi_pct}% APR
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[#848E9C] whitespace-nowrap">
                      {formatDateTime(s.created_at)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#EAECEF]">
                      ${formatUsd(s.principal_amount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-[#B7BDC6]">
                      {s.months_paid ?? Math.min(s.duration_months, (s.quarters_paid || 0) * 3)} / {s.duration_months}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-medium text-[#F7A600]">
                      ${formatUsd(s.accrued_profit || 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#0ECB81]">
                      +${formatUsd(s.total_profit_paid)}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[#848E9C]">{formatDateTime(s.next_payout_at)}</td>
                    <td className="py-3 px-4 font-medium">
                      {s.status === 'EMERGENCY_WITHDRAWN' ? (
                        <span className="text-[#F7A600] font-semibold font-mono-tabular">
                          Emergency (-${formatUsd(s.penalty_amount || 0)})
                        </span>
                      ) : (
                        <span className={s.status === 'ACTIVE' ? 'text-[#F7A600]' : 'text-[#0ECB81]'}>{s.status}</span>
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
        className="border border-[#2B3139] rounded-xl bg-[#161A1E] p-5 space-y-4"
      >
        <div className="pb-3 border-b border-[#2B3139]">
          <h2 className="text-sm font-semibold text-[#EAECEF]">Launch New Coin Presale Round</h2>
          <p className="text-xs text-[#848E9C] mt-0.5">
            Configure lot allocation, token yield per lot, and projected winning payout ($
            {formatUsd(data.platformSettings?.presaleNetworkFeeUsd ?? 0.5)} fixed network fee per ticket).
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3 items-end">
          <div>
            <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Symbol</label>
            <input
              type="text"
              required
              placeholder="VELOX"
              value={newTokenSym}
              onChange={(e) => setNewTokenSym(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
            />
          </div>
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Project Name</label>
            <input
              type="text"
              required
              placeholder="Velox Settlement Network"
              value={newTokenName}
              onChange={(e) => setNewTokenName(e.target.value)}
              className="w-full h-9 px-3 text-xs bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Lot Price ($)</label>
            <input
              type="number"
              required
              min="1"
              value={newLotPrice}
              onChange={(e) => setNewLotPrice(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] text-[#EAECEF] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Tokens / Lot</label>
            <input
              type="number"
              required
              min="1"
              value={newTokensPerLot}
              onChange={(e) => setNewTokensPerLot(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] text-[#EAECEF] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Win Payout ($)</label>
            <input
              type="number"
              required
              min="1"
              value={newWinPayout}
              onChange={(e) => setNewWinPayout(e.target.value)}
              className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#1E2329] text-[#EAECEF] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
            />
          </div>
          <div className="flex gap-2">
            <div className="w-24">
              <label className="block text-xs font-medium text-[#B7BDC6] mb-1">Lots</label>
              <input
                type="number"
                required
                min="1"
                value={newTotalLots}
                onChange={(e) => setNewTotalLots(e.target.value)}
                className="w-full h-9 px-2.5 text-xs font-mono-tabular bg-[#1E2329] text-[#EAECEF] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
              />
            </div>
            <button
              type="submit"
              className="flex-1 h-9 mt-auto px-3 bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold rounded-lg whitespace-nowrap"
            >
              Launch
            </button>
          </div>
        </div>
      </form>

      {/* Active & Historical Presale Rounds */}
      <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C]">
          <h2 className="text-sm font-semibold text-[#EAECEF]">Active &amp; Historical Presale Rounds</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
                <th className="py-3 px-4">Token</th>
                <th className="py-3 px-4 text-right">Lot Price</th>
                <th className="py-3 px-4 text-right">Tokens / Lot</th>
                <th className="py-3 px-4 text-right">Win Payout</th>
                <th className="py-3 px-4 text-right">Sold / Total Lots</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Round Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139] text-xs">
              {data.presaleRounds.map((r) => (
                <tr key={r.id} className="hover:bg-[#252A32]/60">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#EAECEF]">{r.token_symbol}</div>
                    <div className="text-[#848E9C]">{r.token_name}</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#EAECEF]">${formatUsd(r.lot_price)}</td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#B7BDC6]">{r.tokens_per_lot}</td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#0ECB81] font-semibold">
                    ${formatUsd(r.projected_win_payout)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#EAECEF]">
                    {r.sold_lots} / {r.total_lots}
                  </td>
                  <td className="py-3 px-4 font-medium">
                    <span className={r.status === 'OPEN' ? 'text-[#0ECB81]' : 'text-[#707A8A]'}>{r.status}</span>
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
                      className="px-3 py-1.5 border border-[#2B3139] bg-[#1E2329] hover:bg-[#252A32] text-[#B7BDC6] rounded-lg font-medium whitespace-nowrap"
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
      <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#EAECEF]">Presale Draw Tickets — Settle Win / Loss Results</h2>
          <div className="flex items-center gap-1 p-1 bg-[#1E2329] rounded-lg">
            {(['ALL', 'PENDING', 'WIN', 'LOSS'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setTicketFilter(st)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  ticketFilter === st ? 'bg-[#252A32] text-[#F7A600] font-semibold' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {st === 'ALL' ? 'All' : st}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
                <th className="py-3 px-4">Ticket / User</th>
                <th className="py-3 px-4">Token</th>
                <th className="py-3 px-4 text-right">Lots</th>
                <th className="py-3 px-4 text-right">Principal (excl. Fee)</th>
                <th className="py-3 px-4">Result</th>
                <th className="py-3 px-4 text-right">Admin Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139] text-xs">
              {filteredPresaleTickets.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[#848E9C]">
                    No presale tickets match this filter.
                  </td>
                </tr>
              ) : (
                filteredPresaleTickets.map((t) => (
                  <tr key={t.id} className="hover:bg-[#252A32]/60">
                    <td className="py-3 px-4">
                      <div className="font-mono-tabular font-medium text-[#EAECEF]">{t.id}</div>
                      <div className="text-[#848E9C]">
                        {t.user_name} ({t.user_email})
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-[#EAECEF]">{t.token_symbol}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular text-[#B7BDC6]">{t.lots_count}</td>
                    <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#EAECEF]">
                      ${formatUsd(t.principal_paid)}
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      <span
                        className={
                          t.result === 'WIN'
                            ? 'text-[#0ECB81]'
                            : t.result === 'LOSS'
                            ? 'text-[#F6465D]'
                            : 'text-[#F7A600]'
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
                            className="px-3 py-1.5 bg-[#20B26C] hover:bg-[#1A9E5F] text-white rounded-lg font-medium whitespace-nowrap"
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
                            className="px-3 py-1.5 border border-[#F7A600]/30 bg-[#F7A600]/10 text-[#F7A600] hover:bg-[#F7A600]/20 rounded-lg font-medium whitespace-nowrap"
                          >
                            Set LOSS (Refund)
                          </button>
                        </div>
                      ) : (
                        <span className="font-mono-tabular text-[#848E9C]">Paid ${formatUsd(t.payout_amount)}</span>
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
