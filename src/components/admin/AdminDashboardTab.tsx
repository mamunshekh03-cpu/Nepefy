import React from 'react';
import { ArrowRight } from 'lucide-react';
import { formatDateTime, formatUsd } from '../../lib/api';
import type { MarketPair } from '../../types';
import type { AdminMetrics, AdminOverviewData, AdminTab, SpotStats, UserFilter } from './adminTypes';

interface AdminDashboardTabProps {
  data: AdminOverviewData;
  metrics: AdminMetrics;
  spotStats: SpotStats;
  displayMarkets: MarketPair[];
  supportUnread: number;
  setTab: (t: AdminTab) => void;
  jumpToUsers: (f: UserFilter) => void;
}

export const AdminDashboardTab: React.FC<AdminDashboardTabProps> = ({
  data,
  metrics,
  spotStats,
  displayMarkets,
  supportUnread,
  setTab,
  jumpToUsers,
}) => {
  const pendingAlerts: { label: string; detail: string; target: AdminTab; urgent: boolean }[] = [
    ...(metrics.pendingDepositsCount > 0
      ? [
          {
            label: `${metrics.pendingDepositsCount} Pending Deposit${metrics.pendingDepositsCount > 1 ? 's' : ''}`,
            detail: `$${formatUsd(metrics.pendingDepositsAmt)} awaiting approval`,
            target: 'DEPOSITS' as AdminTab,
            urgent: true,
          },
        ]
      : []),
    ...(metrics.pendingWithdrawalsCount > 0
      ? [
          {
            label: `${metrics.pendingWithdrawalsCount} Pending Payout${metrics.pendingWithdrawalsCount > 1 ? 's' : ''}`,
            detail: `$${formatUsd(metrics.pendingWithdrawalsAmt)} held in escrow`,
            target: 'WITHDRAWALS' as AdminTab,
            urgent: true,
          },
        ]
      : []),
    ...(metrics.disputedP2p > 0
      ? [
          {
            label: `${metrics.disputedP2p} P2P Dispute${metrics.disputedP2p > 1 ? 's' : ''}`,
            detail: 'Escrow arbitration required',
            target: 'P2P' as AdminTab,
            urgent: true,
          },
        ]
      : []),
    ...(supportUnread > 0
      ? [
          {
            label: `${supportUnread} Support Message${supportUnread > 1 ? 's' : ''}`,
            detail: 'Unread user inquiries',
            target: 'SUPPORT' as AdminTab,
            urgent: false,
          },
        ]
      : []),
    ...(metrics.unverifiedUsers > 0
      ? [
          {
            label: `${metrics.unverifiedUsers} Pending KYC`,
            detail: 'Accounts awaiting verification',
            target: 'USERS' as AdminTab,
            urgent: false,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      {/* Asymmetric 8 / 4 Executive Command Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 8 Cols: Custody Telemetry + Platform Financial P&L */}
        <div className="lg:col-span-8 space-y-5 min-w-0">
          {/* Primary Custody & Operations KPI Strip */}
          <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#262626]">
            <div className="p-4">
              <div className="text-xs text-[#9B8F79]">Total Custody Liquidity</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-[#E2E2EA]">
                ${formatUsd(metrics.totalLiquidity)}
              </div>
              <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                Main ${formatUsd(metrics.totalMain)} · Escrow ${formatUsd(metrics.totalLocked)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#9B8F79]">Pending Action Queues</div>
              <div
                className={`mt-1 text-xl font-bold font-mono-tabular ${
                  metrics.totalPendingQueue > 0 ? 'text-[#F0B90B]' : 'text-[#3FE397]'
                }`}
              >
                {metrics.totalPendingQueue}
              </div>
              <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                {metrics.pendingDepositsCount} dep · {metrics.pendingWithdrawalsCount} payouts · {metrics.disputedP2p} disputes
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#9B8F79]">Fixed Plan &amp; Spot Exposure</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-[#E2E2EA]">
                ${formatUsd(metrics.totalStakedPrincipal + metrics.openTradesVolume)}
              </div>
              <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                {metrics.activeStakingCount} active vaults · {metrics.openTradesCount} open trades
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#9B8F79]">Registered Accounts</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-[#E2E2EA]">{data.users.length}</div>
              <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                {metrics.activeUsers} active · {metrics.verifiedUsers} KYC · {metrics.unverifiedUsers} pending
              </div>
            </div>
          </div>

          {/* Platform Financial P&L & Treasury Cashflow */}
          {data.projectSummary && (
            <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
              <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-[#E2E2EA]">Platform Financial P&amp;L &amp; Treasury Cashflow</h2>
                  <p className="text-xs text-[#9B8F79]">
                    Realized platform fees, liquidations, yield costs, and net deposit/withdrawal flow.
                  </p>
                </div>
                <div className="text-xs font-mono-tabular text-[#9B8F79]">
                  House Floating Risk:{' '}
                  <span className={spotStats.liveUnrealizedPnl >= 0 ? 'text-[#ff3b3b] font-semibold' : 'text-[#3FE397] font-semibold'}>
                    {spotStats.liveUnrealizedPnl >= 0 ? '-' : '+'}${formatUsd(Math.abs(spotStats.liveUnrealizedPnl))}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#262626]">
                <div className="p-4">
                  <div className="text-xs text-[#9B8F79]">Net Project Profit / Loss</div>
                  <div
                    className={`mt-1 text-xl font-bold font-mono-tabular ${
                      data.projectSummary.totals.netProjectPnlUsd >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {data.projectSummary.totals.netProjectPnlUsd >= 0 ? '+' : '-'}$
                    {formatUsd(Math.abs(data.projectSummary.totals.netProjectPnlUsd))}
                  </div>
                  <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                    Rev ${formatUsd(data.projectSummary.totals.grossRevenueUsd)} · Exp $
                    {formatUsd(data.projectSummary.totals.grossExpensesUsd)}
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-[#9B8F79]">Spot Taker &amp; Maker Fees</div>
                  <div className="mt-1 text-xl font-bold font-mono-tabular text-[#3FE397]">
                    +${formatUsd(data.projectSummary.spot.totalFeeUsd)}
                  </div>
                  <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                    Taker ${formatUsd(data.projectSummary.spot.takerFeeUsd)} ({data.projectSummary.spot.takerOrdersCount}) · Maker $
                    {formatUsd(data.projectSummary.spot.makerFeeUsd)} ({data.projectSummary.spot.makerOrdersCount})
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-[#9B8F79]">Spot Liquidation Revenue</div>
                  <div className="mt-1 text-xl font-bold font-mono-tabular text-[#3FE397]">
                    +${formatUsd(data.projectSummary.spot.liquidationUsd)}
                  </div>
                  <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                    {data.projectSummary.spot.liquidationCount} liquidated position(s) forfeited
                  </div>
                </div>

                <div className="p-4">
                  <div className="text-xs text-[#9B8F79]">Net Treasury Cashflow</div>
                  <div
                    className={`mt-1 text-xl font-bold font-mono-tabular ${
                      data.projectSummary.settlements.netCashflowUsd >= 0 ? 'text-[#E2E2EA]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {data.projectSummary.settlements.netCashflowUsd >= 0 ? '+' : '-'}$
                    {formatUsd(Math.abs(data.projectSummary.settlements.netCashflowUsd))}
                  </div>
                  <div className="mt-1.5 text-xs text-[#9B8F79] font-mono-tabular">
                    In ${formatUsd(data.projectSummary.settlements.depositsApprovedUsd)} · Out $
                    {formatUsd(data.projectSummary.settlements.withdrawalsApprovedUsd)}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right 4 Cols: Priority Review Queue + Account Cohorts */}
        <div className="lg:col-span-4 space-y-5 min-w-0">
          {pendingAlerts.length > 0 && (
            <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#E2E2EA]">Priority Review Queue</span>
                <span className="text-xs font-mono-tabular text-[#9B8F79]">
                  {pendingAlerts.length} active queue{pendingAlerts.length > 1 ? 's' : ''}
                </span>
              </div>
              <div className="divide-y divide-[#262626]">
                {pendingAlerts.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setTab(item.target)}
                    className="w-full p-3 text-left hover:bg-[#262626]/70 transition-colors flex items-center justify-between gap-2 group"
                  >
                    <div className="min-w-0">
                      <div className={`text-xs font-semibold ${item.urgent ? 'text-[#ff3b3b]' : 'text-[#F0B90B]'}`}>
                        {item.label}
                      </div>
                      <div className="text-xs text-[#9B8F79] mt-0.5 truncate font-mono-tabular">{item.detail}</div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-[#9B8F79] group-hover:text-[#E2E2EA] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Account & Verification Status Cohorts */}
          <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#E2E2EA]">Account &amp; Verification Status</h2>
                <p className="text-xs text-[#9B8F79] mt-0.5">Jump to User Management cohort.</p>
              </div>
              <button
                type="button"
                onClick={() => jumpToUsers('ALL')}
                className="text-xs font-medium text-[#F0B90B] hover:text-[#FFD87F] hover:underline whitespace-nowrap"
              >
                Manage all
              </button>
            </div>
            <div className="divide-y divide-[#262626] p-1.5">
              {[
                {
                  label: 'Active Users',
                  desc: 'Trading & transfers enabled',
                  count: metrics.activeUsers,
                  color: 'text-[#3FE397]',
                  filter: 'ACTIVE' as UserFilter,
                },
                {
                  label: 'Inactive / Suspended',
                  desc: 'Blocked from authentication',
                  count: metrics.inactiveUsers,
                  color: 'text-[#ff3b3b]',
                  filter: 'INACTIVE' as UserFilter,
                },
                {
                  label: 'Verified (KYC Passed)',
                  desc: 'Identity compliance approved',
                  count: metrics.verifiedUsers,
                  color: 'text-[#F0B90B]',
                  filter: 'VERIFIED' as UserFilter,
                },
                {
                  label: 'Unverified (Pending)',
                  desc: 'Awaiting KYC review',
                  count: metrics.unverifiedUsers,
                  color: 'text-[#F0B90B]',
                  filter: 'UNVERIFIED' as UserFilter,
                },
              ].map((row) => (
                <button
                  key={row.filter}
                  type="button"
                  onClick={() => jumpToUsers(row.filter)}
                  className="w-full py-2.5 px-2.5 flex items-center justify-between text-left hover:bg-[#171717] rounded-lg transition-colors"
                >
                  <div className="min-w-0 pr-2">
                    <div className="text-xs font-semibold text-[#E2E2EA] truncate">{row.label}</div>
                    <div className="text-xs text-[#9B8F79] truncate">{row.desc}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className={`text-sm font-bold font-mono-tabular ${row.color}`}>{row.count}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#9B8F79]" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* All-Project Profit / Loss Breakdown & Settlement Summary */}
      {data.projectSummary && (
        <div className="space-y-5">

          {/* Project-by-Project P&L Breakdown + Exchange Settlement Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-7 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden flex flex-col">
              <div className="px-4 py-3.5 border-b border-[#262626] bg-[#0d0d0d]">
                <h3 className="text-sm font-semibold text-[#E2E2EA]">Project-Wise Profit &amp; Loss Breakdown</h3>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  Realized revenue and expense streams across every exchange module.
                </p>
              </div>
              {(() => {
                const ps = data.projectSummary!;
                const cfg = data.platformSettings;
                const wFee = cfg?.withdrawFeeUsd ?? 1.0;
                const pFee = cfg?.p2pFeeUsd ?? 0.1;
                const sFee = cfg?.sendFeeUsd ?? 0.2;
                const takerPctLabel = Number(cfg?.spotTakerFeePct ?? 0.03).toFixed(2);
                const makerPctLabel = Number(cfg?.spotMakerFeePct ?? 0.02).toFixed(2);
                const exitPenaltyPct = Number(((cfg?.stakingEmergencyPenaltyRate ?? 0.005) * 100).toFixed(2));
                const positionHousePnl = Number((-ps.spot.settledPositionTraderPnl).toFixed(2));
                const rows: { name: string; meta: string; pnl: number; target: AdminTab }[] = [
                  {
                    name: `Spot Trading — Taker Fees (${takerPctLabel}%)`,
                    meta: `${ps.spot.takerOrdersCount} taker order(s) · Spot/Position fills`,
                    pnl: ps.spot.takerFeeUsd,
                    target: 'SPOT',
                  },
                  {
                    name: `Spot Trading — Maker Fees (${makerPctLabel}%)`,
                    meta: `${ps.spot.makerOrdersCount} resting limit fill(s)`,
                    pnl: ps.spot.makerFeeUsd,
                    target: 'SPOT',
                  },
                  {
                    name: 'Spot Trading — Liquidations',
                    meta: `${ps.spot.liquidationCount} liquidated position(s) collateral`,
                    pnl: ps.spot.liquidationUsd,
                    target: 'SPOT',
                  },
                  {
                    name: 'Spot Trading — Closed Position Settlements',
                    meta: `${ps.spot.settledPositionCount} settled · Trader P&L ${
                      ps.spot.settledPositionTraderPnl >= 0 ? '+' : '-'
                    }$${formatUsd(Math.abs(ps.spot.settledPositionTraderPnl))}`,
                    pnl: positionHousePnl,
                    target: 'SPOT',
                  },
                  {
                    name: 'Token Launch (Lot Fees & Payouts)',
                    meta: `${ps.presale.totalTickets} ticket(s) · Fee $${formatUsd(ps.presale.networkFeesUsd)} · Win bonus $${formatUsd(
                      ps.presale.winBonusCostUsd
                    )}`,
                    pnl: ps.presale.platformNetPnl,
                    target: 'PRESALE',
                  },
                  {
                    name: `Wallet & Transfer Fees ($${formatUsd(wFee)} Out · $${formatUsd(pFee)} P2P · $${formatUsd(sFee)} Send)`,
                    meta: `Withdraw $${formatUsd(ps.settlements.withdrawFeesUsd ?? 0)} · P2P $${formatUsd(
                      ps.settlements.p2pFeesUsd ?? 0
                    )} · Send $${formatUsd(ps.settlements.sendFeesUsd ?? 0)}`,
                    pnl: Number(
                      (
                        (ps.settlements.withdrawFeesUsd ?? 0) +
                        (ps.settlements.p2pFeesUsd ?? 0) +
                        (ps.settlements.sendFeesUsd ?? 0)
                      ).toFixed(2)
                    ),
                    target: 'WITHDRAWALS',
                  },
                  {
                    name: `Fixed Plan Vault (Monthly ROI, Draw & ${exitPenaltyPct}% Exit Fee)`,
                    meta: `${ps.staking.activeCount} active ($${formatUsd(ps.staking.activePrincipalUsd)}) · ROI $${formatUsd(
                      ps.staking.roiPaidUsd
                    )} · Draw $${formatUsd(ps.staking.monthlyDrawPaidUsd)}${
                      (ps.staking.emergencyPenaltiesUsd ?? 0) > 0
                        ? ` · Penalty +$${formatUsd(ps.staking.emergencyPenaltiesUsd ?? 0)}`
                        : ''
                    }`,
                    pnl: ps.staking.platformNetPnl,
                    target: 'STAKING',
                  },
                  {
                    name: 'Rewards, Referrals & Lucky Draw',
                    meta: `${ps.rewards.referralsCreditedCount} referrals ($${formatUsd(
                      ps.rewards.referralsCreditedUsd
                    )})${
                      (ps.rewards.milestoneBonusPaidUsd ?? 0) > 0
                        ? ` · ${ps.rewards.milestoneClaimsCount ?? 0} milestones ($${formatUsd(
                            ps.rewards.milestoneBonusPaidUsd ?? 0
                          )})`
                        : ''
                    } · ${ps.rewards.luckyDrawsCompletedCount} draws ($${formatUsd(
                      ps.rewards.luckyDrawPrizesPaidUsd
                    )})`,
                    pnl: ps.rewards.platformNetPnl,
                    target: 'REWARDS',
                  },
                ];

                return (
                  <>
                    {/* Mobile: Project P&L cards (< md) */}
                    <div className="md:hidden divide-y divide-[#262626] flex-1">
                      {rows.map((row) => (
                        <div key={row.name} className="p-4 space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 text-xs font-medium text-[#E2E2EA]">{row.name}</div>
                            <span
                              className={`shrink-0 font-mono-tabular font-semibold text-xs whitespace-nowrap ${
                                row.pnl > 0 ? 'text-[#3FE397]' : row.pnl < 0 ? 'text-[#ff3b3b]' : 'text-[#D3C5AC]'
                              }`}
                            >
                              {row.pnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(row.pnl))}
                            </span>
                          </div>
                          <div className="text-xs font-mono-tabular text-[#9B8F79]">{row.meta}</div>
                          <button
                            type="button"
                            onClick={() => setTab(row.target)}
                            className="w-full min-h-[44px] inline-flex items-center justify-center text-xs font-medium text-[#F0B90B] border border-[#262626] rounded-lg hover:bg-[#262626]/60"
                          >
                            View Module
                          </button>
                        </div>
                      ))}
                      <div className="p-4 flex items-center justify-between gap-3 bg-[#0d0d0d]">
                        <div className="min-w-0 text-xs font-semibold text-[#E2E2EA]">
                          Total Realized Project Net P&amp;L
                        </div>
                        <span
                          className={`shrink-0 font-mono-tabular font-semibold text-xs whitespace-nowrap ${
                            ps.totals.netProjectPnlUsd >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                          }`}
                        >
                          {ps.totals.netProjectPnlUsd >= 0 ? '+' : '-'}${formatUsd(Math.abs(ps.totals.netProjectPnlUsd))}
                        </span>
                      </div>
                    </div>

                    {/* Desktop: Project P&L table (md+) */}
                    <div className="overview-table-scroll hidden md:block overflow-x-auto flex-1">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                            <th className="py-2.5 px-4">Project / Stream</th>
                            <th className="py-2.5 px-4">Activity &amp; Volume</th>
                            <th className="py-2.5 px-4 text-right">Platform P&amp;L</th>
                            <th className="py-2.5 px-4 text-right">Module</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#262626] text-xs">
                          {rows.map((row) => (
                            <tr key={row.name} className="hover:bg-[#262626]/60">
                              <td className="py-2.5 px-4 font-medium text-[#E2E2EA]">{row.name}</td>
                              <td className="py-2.5 px-4 font-mono-tabular text-[#9B8F79]">{row.meta}</td>
                              <td
                                className={`py-2.5 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                                  row.pnl > 0 ? 'text-[#3FE397]' : row.pnl < 0 ? 'text-[#ff3b3b]' : 'text-[#D3C5AC]'
                                }`}
                              >
                                {row.pnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(row.pnl))}
                              </td>
                              <td className="py-2.5 px-4 text-right">
                                <button
                                  type="button"
                                  onClick={() => setTab(row.target)}
                                  className="text-xs font-medium text-[#F0B90B] hover:underline whitespace-nowrap"
                                >
                                  View
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr className="border-t border-[#262626] bg-[#0d0d0d] text-xs font-semibold">
                            <td className="py-3 px-4 text-[#E2E2EA]">Total Realized Project Net P&amp;L</td>
                            <td className="py-3 px-4 font-mono-tabular text-[#9B8F79]">
                              Spot Vol ${formatUsd(ps.spot.totalVolumeUsd)} · {ps.spot.totalOrders} orders
                            </td>
                            <td
                              className={`py-3 px-4 text-right font-mono-tabular whitespace-nowrap ${
                                ps.totals.netProjectPnlUsd >= 0 ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                              }`}
                            >
                              {ps.totals.netProjectPnlUsd >= 0 ? '+' : '-'}$
                              {formatUsd(Math.abs(ps.totals.netProjectPnlUsd))}
                            </td>
                            <td className="py-3 px-4" />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="lg:col-span-5 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden flex flex-col">
              <div className="px-4 py-3.5 border-b border-[#262626] bg-[#0d0d0d]">
                <h3 className="text-sm font-semibold text-[#E2E2EA]">Settlement &amp; Custody Summary</h3>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  Completed settlements, escrows, and user wallet obligations.
                </p>
              </div>
              <div className="divide-y divide-[#262626] px-4 py-1 text-xs flex-1">
                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#E2E2EA]">Deposits Settled (Approved)</div>
                    <div className="text-[#9B8F79] font-mono-tabular">
                      {data.projectSummary.settlements.depositsApprovedCount} approved ·{' '}
                      {data.projectSummary.settlements.depositsPendingCount} pending ($
                      {formatUsd(data.projectSummary.settlements.depositsPendingUsd)})
                    </div>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#3FE397] shrink-0">
                    +${formatUsd(data.projectSummary.settlements.depositsApprovedUsd)}
                  </div>
                </div>

                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#E2E2EA]">Withdrawals Settled (Paid Out)</div>
                    <div className="text-[#9B8F79] font-mono-tabular">
                      {data.projectSummary.settlements.withdrawalsApprovedCount} completed ·{' '}
                      {data.projectSummary.settlements.withdrawalsPendingCount} held ($
                      {formatUsd(data.projectSummary.settlements.withdrawalsPendingUsd)})
                    </div>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#ff3b3b] shrink-0">
                    -${formatUsd(data.projectSummary.settlements.withdrawalsApprovedUsd)}
                  </div>
                </div>

                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#E2E2EA]">P2P Escrow Settlements</div>
                    <div className="text-[#9B8F79] font-mono-tabular">
                      {data.projectSummary.settlements.p2pSettledCount} settled · Active escrow $
                      {formatUsd(data.projectSummary.settlements.p2pEscrowUsd)}
                    </div>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#E2E2EA] shrink-0">
                    ${formatUsd(data.projectSummary.settlements.p2pSettledUsd)}
                  </div>
                </div>

                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#E2E2EA]">Token Launch Lot Settlements</div>
                    <div className="text-[#9B8F79] font-mono-tabular">
                      {data.projectSummary.presale.winCount} WIN (${formatUsd(data.projectSummary.presale.winPayoutsUsd)}) ·{' '}
                      {data.projectSummary.presale.lossCount} refunded (${formatUsd(data.projectSummary.presale.lossRefundsUsd)})
                    </div>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#E2E2EA] shrink-0">
                    ${formatUsd(data.projectSummary.presale.winPayoutsUsd + data.projectSummary.presale.lossRefundsUsd)}
                  </div>
                </div>

                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#E2E2EA]">Fixed Plan Principal &amp; Yield</div>
                    <div className="text-[#9B8F79] font-mono-tabular">
                      Active ${formatUsd(data.projectSummary.staking.activePrincipalUsd)} · Returned $
                      {formatUsd(data.projectSummary.staking.completedPrincipalUsd)}
                    </div>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#E2E2EA] shrink-0">
                    ${formatUsd(data.projectSummary.staking.totalCostUsd)} paid
                  </div>
                </div>

                <div className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#E2E2EA]">User Wallet Liabilities</div>
                    <div className="text-[#9B8F79] font-mono-tabular">
                      Main ${formatUsd(data.projectSummary.settlements.userMainLiabilityUsd)} · Claimable $
                      {formatUsd(data.projectSummary.settlements.userClaimableLiabilityUsd)} · Locked $
                      {formatUsd(data.projectSummary.settlements.userLockedLiabilityUsd)}
                    </div>
                  </div>
                  <div className="font-mono-tabular font-bold text-[#E2E2EA] shrink-0">
                    ${formatUsd(data.projectSummary.settlements.userTotalLiabilityUsd)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Department Action Queues (Full-Width Horizontal Grid) */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#262626] bg-[#0d0d0d] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#E2E2EA]">Department Operations Status</h2>
            <p className="text-xs text-[#9B8F79] mt-0.5">Live operational workload across exchange modules.</p>
          </div>
        </div>

        <div className="divide-y divide-[#262626] lg:divide-y-0 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:gap-px lg:bg-[#262626]">
          {[
            {
              title: 'Manual Deposit Approvals',
              meta: `Approved volume: $${formatUsd(metrics.approvedDepositsTotal)}`,
              statusText:
                metrics.pendingDepositsCount > 0
                  ? `${metrics.pendingDepositsCount} pending ($${formatUsd(metrics.pendingDepositsAmt)})`
                  : 'Queue clear',
              urgent: metrics.pendingDepositsCount > 0,
              target: 'DEPOSITS' as AdminTab,
            },
            {
              title: 'Withdrawal Payout Processing',
              meta: `Processed payouts: $${formatUsd(metrics.approvedWithdrawalsTotal)}`,
              statusText:
                metrics.pendingWithdrawalsCount > 0
                  ? `${metrics.pendingWithdrawalsCount} awaiting payout ($${formatUsd(metrics.pendingWithdrawalsAmt)})`
                  : 'Queue clear',
              urgent: metrics.pendingWithdrawalsCount > 0,
              target: 'WITHDRAWALS' as AdminTab,
            },
            {
              title: 'P2P Market & Dispute Arbitration',
              meta: `${data.p2pOffers.filter((o) => o.status === 'ACTIVE').length} active marketplace offers`,
              statusText: metrics.disputedP2p > 0 ? `${metrics.disputedP2p} disputed order(s)` : 'No disputes',
              urgent: metrics.disputedP2p > 0,
              target: 'P2P' as AdminTab,
            },
            {
              title: 'Spot Markets & Open Positions',
              meta: `${displayMarkets.length} live trading pairs`,
              statusText: `${metrics.openTradesCount} open trade(s) ($${formatUsd(metrics.openTradesVolume)})`,
              urgent: false,
              target: 'SPOT' as AdminTab,
            },
            {
              title: 'Fixed Plan, Token Launch & Referrals',
              meta: `Fixed Plan profits paid: $${formatUsd(metrics.totalStakingProfitPaid)}`,
              statusText: `${metrics.pendingPresaleTickets} Token Launch ticket(s) · ${metrics.pendingReferrals} pending referral(s)`,
              urgent: metrics.pendingPresaleTickets > 0 || metrics.pendingReferrals > 0,
              target: metrics.pendingPresaleTickets > 0 ? ('PRESALE' as AdminTab) : ('REWARDS' as AdminTab),
            },
          ].map((q) => (
            <div key={q.title} className="p-4 bg-[#0a0a0a] flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#E2E2EA]">{q.title}</div>
                <div className="text-xs text-[#9B8F79] mt-0.5 font-mono-tabular truncate">{q.meta}</div>
                <div className={`text-xs font-medium font-mono-tabular mt-1 ${q.urgent ? 'text-[#F0B90B]' : 'text-[#D3C5AC]'}`}>
                  {q.statusText}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTab(q.target)}
                className="px-3 py-1.5 text-xs font-medium border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Open
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Platform Ledger Activity */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[#E2E2EA]">Recent Platform Ledger Activity</h2>
            <p className="text-xs text-[#9B8F79] mt-0.5">Latest 8 financial movements across user wallets.</p>
          </div>
          <button
            type="button"
            onClick={() => setTab('TRANSACTIONS')}
            className="text-xs font-medium text-[#F0B90B] hover:text-[#FFD87F] hover:underline whitespace-nowrap"
          >
            View all transactions
          </button>
        </div>
        {/* Mobile: ledger activity cards (< md) */}
        <div className="md:hidden divide-y divide-[#262626]">
          {data.transactions.slice(0, 8).map((tx) => (
            <div key={tx.id} className="p-4 space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-medium text-[#E2E2EA] truncate">{tx.user_name}</div>
                  <div className="text-xs font-mono-tabular text-[#9B8F79] truncate">
                    {tx.user_id} · {formatDateTime(tx.created_at)}
                  </div>
                </div>
                <span
                  className={`shrink-0 font-mono-tabular font-semibold text-sm whitespace-nowrap ${
                    tx.amount >= 0 ? 'text-[#3FE397]' : 'text-[#E2E2EA]'
                  }`}
                >
                  {tx.amount >= 0 ? '+' : ''}${formatUsd(tx.amount)}
                </span>
              </div>
              <div className="text-xs font-mono-tabular text-[#D3C5AC]">
                {tx.wallet_type} · {tx.tx_type}
              </div>
              <div className="text-xs text-[#D3C5AC]">{tx.description}</div>
            </div>
          ))}
        </div>

        <div className="overview-table-scroll hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Account</th>
                <th className="py-2.5 px-4">Wallet · Type</th>
                <th className="py-2.5 px-4">Description</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626] text-xs">
              {data.transactions.slice(0, 8).map((tx) => (
                <tr key={tx.id} className="hover:bg-[#171717]">
                  <td className="py-2.5 px-4 font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                    {formatDateTime(tx.created_at)}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="font-medium text-[#E2E2EA]">{tx.user_name}</span>{' '}
                    <span className="text-[#9B8F79] font-mono-tabular">· {tx.user_id}</span>
                  </td>
                  <td className="py-2.5 px-4 font-mono-tabular text-[#D3C5AC]">
                    {tx.wallet_type} · {tx.tx_type}
                  </td>
                  <td className="py-2.5 px-4 text-[#D3C5AC] max-w-md truncate">{tx.description}</td>
                  <td
                    className={`py-2.5 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                      tx.amount >= 0 ? 'text-[#3FE397]' : 'text-[#E2E2EA]'
                    }`}
                  >
                    {tx.amount >= 0 ? '+' : ''}${formatUsd(tx.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
