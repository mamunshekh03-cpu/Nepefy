import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Loader2, Search, ShieldAlert } from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../../lib/api';
import { SelectDropdown } from '../SelectDropdown';
import type { JackpotTicket, LedgerEntry, ReferralItem } from '../../types';
import type { AdminOverviewData, JackpotStats, RunActionFn } from './adminTypes';

interface AdminRewardsTabProps {
  data: AdminOverviewData;
  rewardsSubTab: 'JACKPOT' | 'REFERRALS';
  setRewardsSubTab: (v: 'JACKPOT' | 'REFERRALS') => void;
  jackpotStats: JackpotStats;
  poolInput: string;
  setPoolInput: (v: string) => void;
  quarterInput: string;
  setQuarterInput: (v: string) => void;
  jackpotTitleInput: string;
  setJackpotTitleInput: (v: string) => void;
  jackpotTicketPriceInput: string;
  setJackpotTicketPriceInput: (v: string) => void;
  jackpotDrawAtInput: string;
  setJackpotDrawAtInput: (v: string) => void;
  jackpotTicketFilter: 'ALL' | 'ACTIVE' | 'WON' | 'LOST';
  setJackpotTicketFilter: (v: 'ALL' | 'ACTIVE' | 'WON' | 'LOST') => void;
  jackpotSearch: string;
  setJackpotSearch: (v: string) => void;
  filteredJackpotTickets: JackpotTicket[];
  referralFilter: 'ALL' | 'PENDING_DEPOSIT' | 'CREDITED_CLAIMABLE';
  setReferralFilter: (v: 'ALL' | 'PENDING_DEPOSIT' | 'CREDITED_CLAIMABLE') => void;
  filteredReferrals: ReferralItem[];
  runAction: RunActionFn;
}

function shortenHash(hash?: string | null): string {
  if (!hash) return '—';
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

export const AdminRewardsTab: React.FC<AdminRewardsTabProps> = ({
  data,
  rewardsSubTab,
  setRewardsSubTab,
  jackpotStats,
  poolInput,
  setPoolInput,
  quarterInput,
  setQuarterInput,
  jackpotTitleInput,
  setJackpotTitleInput,
  jackpotTicketPriceInput,
  setJackpotTicketPriceInput,
  jackpotDrawAtInput,
  setJackpotDrawAtInput,
  jackpotTicketFilter,
  setJackpotTicketFilter,
  jackpotSearch,
  setJackpotSearch,
  filteredJackpotTickets,
  referralFilter,
  setReferralFilter,
  filteredReferrals,
  runAction,
}) => {
  const [roundInspectorTab, setRoundInspectorTab] = useState<'ROUNDS' | 'LEADERBOARD'>('ROUNDS');
  const [drawMethod, setDrawMethod] = useState<'BY_NUMBER' | 'AUTO_RANDOM'>('BY_NUMBER');
  const [winningTicketInput, setWinningTicketInput] = useState('');
  const [confirmExecuteOpen, setConfirmExecuteOpen] = useState(false);
  const [copiedDrawId, setCopiedDrawId] = useState<string | null>(null);
  const [savingPool, setSavingPool] = useState(false);

  const openDrawPool = Number(jackpotStats.openDraw?.prize_pool ?? 0);
  const seedSharePct =
    openDrawPool > 0 ? Math.min(100, Math.max(0, (jackpotStats.basePoolUsd / openDrawPool) * 100)) : 100;

  const activeTicketEntries = useMemo(() => {
    const openId = jackpotStats.openDraw?.id;
    if (!openId) return [];
    const list: { ticketNumber: string; ticket: JackpotTicket }[] = [];
    for (const t of data.jackpotTickets || []) {
      if (t.draw_id !== openId || t.status !== 'ACTIVE') continue;
      for (const num of t.ticket_numbers || []) {
        list.push({ ticketNumber: num, ticket: t });
      }
    }
    return list;
  }, [data.jackpotTickets, jackpotStats.openDraw?.id]);

  const normalizedWinningNumber = winningTicketInput.trim().replace(/^#/, '');
  const matchedWinningEntry = useMemo(() => {
    if (!normalizedWinningNumber) return null;
    return activeTicketEntries.find((item) => item.ticketNumber === normalizedWinningNumber) || null;
  }, [activeTicketEntries, normalizedWinningNumber]);

  const activeRoundLeaderboard = useMemo(() => {
    const openId = jackpotStats.openDraw?.id;
    if (!openId) return [];
    const activeTickets = (data.jackpotTickets || []).filter((t) => t.draw_id === openId);
    const totalSold = activeTickets.reduce((sum, t) => sum + Number(t.ticket_count || 0), 0);

    const grouped = new Map<
      string,
      {
        userId: string;
        userName: string;
        userEmail: string;
        tickets: number;
        spent: number;
      }
    >();

    for (const t of activeTickets) {
      const existing = grouped.get(t.user_id) || {
        userId: t.user_id,
        userName: t.user_name || t.user_id,
        userEmail: t.user_email || '',
        tickets: 0,
        spent: 0,
      };
      existing.tickets += Number(t.ticket_count || 0);
      existing.spent += Number(t.cost_usd || 0);
      grouped.set(t.user_id, existing);
    }

    return Array.from(grouped.values())
      .sort((a, b) => b.tickets - a.tickets || b.spent - a.spent)
      .slice(0, 20)
      .map((item, idx) => ({
        rank: idx + 1,
        ...item,
        sharePct: totalSold > 0 ? Number(((item.tickets / totalSold) * 100).toFixed(2)) : 0,
      }));
  }, [data.jackpotTickets, jackpotStats.openDraw?.id]);

  const handleCopyProof = async (drawId: string, hash?: string | null) => {
    if (!hash) return;
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedDrawId(drawId);
      setTimeout(() => setCopiedDrawId((prev) => (prev === drawId ? null : prev)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleExportTicketsCsv = () => {
    const header = [
      'Ticket ID',
      'Draw ID',
      'Quarter',
      'User Name',
      'User Email',
      'Ticket Qty',
      'Generated Ticket Numbers',
      'Winning Ticket #',
      'Cost USDT',
      'Prize Won USDT',
      'Status',
      'Purchased At',
    ];
    const rows = filteredJackpotTickets.map((t) => [
      t.id,
      t.draw_id,
      `"${(t.quarter_label || '').replace(/"/g, '""')}"`,
      `"${(t.user_name || '').replace(/"/g, '""')}"`,
      t.user_email || '',
      String(t.ticket_count),
      `"${(t.ticket_numbers || []).map((n) => `#${n}`).join(' ')}"`,
      t.winning_ticket_number ? `#${t.winning_ticket_number}` : '',
      Number(t.cost_usd || 0).toFixed(2),
      Number(t.prize_won || 0).toFixed(2),
      t.status,
      t.created_at,
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jackpot-tickets-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#f4f5f7]">Jackpot &amp; Referral Rewards Control</h2>
          <p className="text-xs text-[#a1a5b4]">
            Manage the 3-month scheduled jackpot cycle, pool seeding, draw proofs, and $15.00 partner referral bonuses.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
          <button
            type="button"
            onClick={() => setRewardsSubTab('JACKPOT')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              rewardsSubTab === 'JACKPOT' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
            }`}
          >
            Quarterly Jackpot ({jackpotStats.activeTicketsSold})
          </button>
          <button
            type="button"
            onClick={() => setRewardsSubTab('REFERRALS')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              rewardsSubTab === 'REFERRALS' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
            }`}
          >
            Referral Program ({data.referrals.length})
          </button>
        </div>
      </div>

      {rewardsSubTab === 'JACKPOT' ? (
        <>
          {/* Hairline Jackpot KPI Strip */}
          <div className="border border-[#16181f] rounded-xl bg-[#000000] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#030304]">
            <div className="p-4">
              <div className="text-xs text-[#a1a5b4]">Active Quarterly Jackpot Pool</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-[#f4f5f7]">
                ${formatUsd(openDrawPool)}
              </div>
              <div className="mt-1 text-xs text-[#a1a5b4] font-mono-tabular">
                Seed ${formatUsd(jackpotStats.basePoolUsd)} + Ticket 80% ${formatUsd(jackpotStats.ticketContributionUsd)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#a1a5b4]">Active Tickets &amp; Participants</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-[#ffb732]">
                {jackpotStats.activeTicketsSold}{' '}
                <span className="text-xs font-medium text-[#a1a5b4]">
                  ({jackpotStats.uniqueParticipantsCount} users)
                </span>
              </div>
              <div className="mt-1 text-xs text-[#a1a5b4] font-mono-tabular">
                {jackpotStats.openDraw
                  ? `${jackpotStats.openDraw.quarter_label} · ${jackpotStats.daysRemaining}d remaining`
                  : 'No active round'}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#a1a5b4]">Active Sales &amp; All-Time Treasury Fee</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-[#f4f5f7]">
                ${formatUsd(jackpotStats.activeTicketRevenueUsd)}
              </div>
              <div className="mt-1 text-xs text-[#10b981] font-mono-tabular font-medium">
                All-Time 20% Treasury Fee: +${formatUsd(jackpotStats.platformFeeUsd)}
              </div>
            </div>

            <div className="p-4">
              <div className="text-xs text-[#a1a5b4]">Completed 3-Month Jackpots</div>
              <div className="mt-1 text-xl font-bold font-mono-tabular text-[#f4f5f7]">
                ${formatUsd(jackpotStats.totalPrizesPaid)}
              </div>
              <div className="mt-1 text-xs text-[#a1a5b4] font-mono-tabular">
                {jackpotStats.completedCount} completed draw(s) settled
              </div>
            </div>
          </div>

          {/* Active Pool Funding Composition Strip */}
          <div className="border border-[#16181f] rounded-xl bg-[#000000] px-5 py-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#f4f5f7]">Active Round Pool Composition</span>
              <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-[#a1a5b4]">
                <span>
                  Base Seed: <strong className="text-[#f4f5f7]">${formatUsd(jackpotStats.basePoolUsd)}</strong> (
                  {seedSharePct.toFixed(1)}%)
                </span>
                <span className="text-[#0a0b0e]">·</span>
                <span>
                  Ticket Pool (80%):{' '}
                  <strong className="text-[#10b981]">+${formatUsd(jackpotStats.ticketContributionUsd)}</strong> (
                  {(100 - seedSharePct).toFixed(1)}%)
                </span>
                <span className="text-[#0a0b0e]">·</span>
                <span>
                  Unit Price:{' '}
                  <strong className="text-[#f4f5f7]">${formatUsd(jackpotStats.openDraw?.ticket_price ?? 1)}</strong>
                </span>
              </div>
            </div>
            <div className="h-2 w-full bg-[#030304] rounded-full overflow-hidden flex">
              <div className="bg-[#ffb732] h-full transition-all duration-300" style={{ width: `${seedSharePct}%` }} />
              <div
                className="bg-[#10b981] h-full transition-all duration-300"
                style={{ width: `${Math.max(0, 100 - seedSharePct)}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Round Schedule, Pool Control & Safe Two-Step Execution */}
            <div className="lg:col-span-5 border border-[#16181f] rounded-xl bg-[#000000] p-5 flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="pb-3.5 border-b border-[#16181f]">
                  <h2 className="text-sm font-semibold text-[#f4f5f7]">3-Month Jackpot Schedule &amp; Pool</h2>
                  <p className="text-xs text-[#a1a5b4] mt-0.5">
                    Configure round metadata, base prize pool, ticket pricing, or settle the active draw safely.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#f4f5f7] mb-1">Jackpot Round Title</label>
                  <input
                    type="text"
                    value={jackpotTitleInput}
                    onChange={(e) => setJackpotTitleInput(e.target.value)}
                    className="w-full h-9 px-3 text-xs bg-[#030304] text-[#f4f5f7] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#f4f5f7] mb-1">Quarter Label</label>
                    <input
                      type="text"
                      value={quarterInput}
                      onChange={(e) => setQuarterInput(e.target.value)}
                      className="w-full h-9 px-3 text-xs bg-[#030304] text-[#f4f5f7] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#f4f5f7] mb-1">Prize Pool ($)</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={poolInput}
                      onChange={(e) => setPoolInput(e.target.value)}
                      className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#030304] text-[#f4f5f7] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#f4f5f7] mb-1">Ticket Price ($)</label>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={jackpotTicketPriceInput}
                      onChange={(e) => setJackpotTicketPriceInput(e.target.value)}
                      className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#030304] text-[#f4f5f7] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#a1a5b4]">Quick Pool Target:</span>
                  <div className="flex items-center gap-1.5">
                    {[2500, 5000, 10000, 25000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPoolInput(String(preset))}
                        className={`px-2 py-1 rounded-md border font-mono-tabular transition-colors whitespace-nowrap ${
                          Number(poolInput) === preset
                            ? 'border-[#ffb732] bg-[#ffb732]/10 text-[#ffb732] font-semibold'
                            : 'border-[#16181f] bg-[#030304] text-[#f4f5f7] hover:bg-[#030304]'
                        }`}
                      >
                        ${(preset / 1000).toFixed(preset % 1000 === 0 ? 0 : 1)}k
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-[#f4f5f7]">Scheduled Draw Date (3-Month Cycle)</label>
                    <button
                      type="button"
                      onClick={() => {
                        const dt = new Date();
                        dt.setMonth(dt.getMonth() + 3);
                        const localIso = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000)
                          .toISOString()
                          .slice(0, 16);
                        setJackpotDrawAtInput(localIso);
                      }}
                      className="text-xs font-medium text-[#ffb732] hover:text-[#ffb732] hover:underline"
                    >
                      Set +3 Months from Now
                    </button>
                  </div>
                  <input
                    type="datetime-local"
                    value={jackpotDrawAtInput}
                    onChange={(e) => setJackpotDrawAtInput(e.target.value)}
                    className="w-full h-9 px-3 text-xs font-mono-tabular bg-[#030304] text-[#f4f5f7] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-[#16181f]">
                {/* Draw Settlement Mode Selector */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#f4f5f7]">Win / Loss Settlement Mode</span>
                    <div className="flex items-center gap-1 p-0.5 bg-[#030304] rounded-lg">
                      <button
                        type="button"
                        onClick={() => {
                          setDrawMethod('BY_NUMBER');
                          setConfirmExecuteOpen(false);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          drawMethod === 'BY_NUMBER'
                            ? 'bg-[#030304] text-[#ffb732] font-semibold'
                            : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                        }`}
                      >
                        By Ticket #
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDrawMethod('AUTO_RANDOM');
                          setConfirmExecuteOpen(false);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          drawMethod === 'AUTO_RANDOM'
                            ? 'bg-[#030304] text-[#ffb732] font-semibold'
                            : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                        }`}
                      >
                        Auto CSPRNG
                      </button>
                    </div>
                  </div>

                  {drawMethod === 'BY_NUMBER' ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={winningTicketInput}
                          onChange={(e) => {
                            setWinningTicketInput(e.target.value);
                            setConfirmExecuteOpen(false);
                          }}
                          placeholder="Enter ticket # (e.g. 482917)"
                          className="h-9 px-3 text-xs font-mono-tabular bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                        />
                        <SelectDropdown
                          value={matchedWinningEntry ? matchedWinningEntry.ticketNumber : ''}
                          onChange={(val) => {
                            setWinningTicketInput(val);
                            setConfirmExecuteOpen(false);
                          }}
                          options={[
                            {
                              value: '',
                              label:
                                activeTicketEntries.length > 0
                                  ? `Select from ${activeTicketEntries.length} active #`
                                  : 'No active ticket numbers',
                            },
                            ...activeTicketEntries.map((item) => ({
                              value: item.ticketNumber,
                              label: `#${item.ticketNumber} · ${item.ticket.user_name || item.ticket.user_id}`,
                            })),
                          ]}
                        />
                      </div>

                      {normalizedWinningNumber ? (
                        matchedWinningEntry ? (
                          <div className="bg-[#10b981]/10 border border-[#10b981]/30 rounded-lg px-3 py-2 text-xs text-[#10b981] space-y-0.5">
                            <div className="font-semibold">
                              Matched Winner: #{matchedWinningEntry.ticketNumber} ({matchedWinningEntry.ticket.user_name})
                            </div>
                            <div className="text-xs font-mono-tabular text-[#10b981]/80">
                              {matchedWinningEntry.ticket.user_email} · Order {matchedWinningEntry.ticket.id} · All other
                              active tickets mark LOST
                            </div>
                          </div>
                        ) : (
                          <div className="bg-[#ff3b3b]/10 border border-[#ff3b3b]/30 rounded-lg px-3 py-2 text-xs text-[#ff3b3b]">
                            Ticket number #{normalizedWinningNumber} does not match any active ticket in this round.
                          </div>
                        )
                      ) : (
                        <div className="text-xs text-[#a1a5b4]">
                          Enter a ticket number above or click any number badge in the Audit Table below to declare Win/Loss.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="bg-[#000000] border border-[#16181f] rounded-lg px-3 py-2 text-xs text-[#f4f5f7]">
                      Cryptographic CSPRNG randomly selects one winning ticket number across all active tickets &amp;
                      qualified accounts, marking the winner WON and others LOST.
                    </div>
                  )}
                </div>

                {confirmExecuteOpen ? (
                  <div className="bg-[#ffb732]/10 border border-[#ffb732]/30 rounded-xl p-3.5 space-y-3">
                    <div className="flex items-start gap-2 text-xs text-[#f4f5f7]">
                      <ShieldAlert className="w-4 h-4 text-[#ffb732] shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold text-[#ffb732]">
                          {drawMethod === 'BY_NUMBER' && matchedWinningEntry
                            ? `Confirm Winner Declaration · Ticket #${matchedWinningEntry.ticketNumber}`
                            : 'Confirm Immediate Auto Draw Execution'}
                        </div>
                        <div className="text-[#f4f5f7] mt-0.5">
                          {drawMethod === 'BY_NUMBER' && matchedWinningEntry ? (
                            <>
                              Ticket <span className="font-mono-tabular font-semibold text-[#f4f5f7]">#{matchedWinningEntry.ticketNumber}</span>{' '}
                              ({matchedWinningEntry.ticket.user_name}) will be declared <strong className="text-[#10b981]">WON</strong> (+$
                              <span className="font-mono-tabular font-semibold text-[#f4f5f7]">{formatUsd(openDrawPool)}</span> to
                              Claimable Wallet) and all other active tickets in{' '}
                              <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                                {jackpotStats.openDraw?.quarter_label || quarterInput}
                              </span>{' '}
                              will be marked <strong className="text-[#ff3b3b]">LOST</strong>.
                            </>
                          ) : (
                            <>
                              Settling{' '}
                              <span className="font-mono-tabular font-semibold text-[#f4f5f7]">
                                {jackpotStats.openDraw?.quarter_label || quarterInput}
                              </span>{' '}
                              will award{' '}
                              <span className="font-mono-tabular font-semibold text-[#f4f5f7]">${formatUsd(openDrawPool)}</span> across{' '}
                              <span className="font-mono-tabular font-semibold text-[#f4f5f7]">{jackpotStats.activeTicketsSold}</span>{' '}
                              tickets and automatically open the next 3-month round.
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmExecuteOpen(false)}
                        className="flex-1 h-9 border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] text-xs font-medium rounded-lg whitespace-nowrap"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const targetWinNumber =
                            drawMethod === 'BY_NUMBER' && matchedWinningEntry
                              ? matchedWinningEntry.ticketNumber
                              : undefined;
                          setConfirmExecuteOpen(false);
                          runAction(async () => {
                            const res = await apiFetch<{
                              winnerName: string;
                              prizePool: number;
                              winningTicketNumber?: string | null;
                              nextQuarterLabel: string;
                              drawHash?: string;
                            }>('/api/admin/lucky-draw/execute', {
                              method: 'POST',
                              body: JSON.stringify(targetWinNumber ? { winning_ticket_number: targetWinNumber } : {}),
                            });
                            setWinningTicketInput('');
                            return `3-Month Jackpot won by ${res.winnerName}${
                              res.winningTicketNumber ? ` (Ticket #${res.winningTicketNumber})` : ''
                            } — $${formatUsd(res.prizePool)} credited${
                              res.drawHash ? ` · Proof ${res.drawHash.slice(0, 12)}` : ''
                            }. Opened ${res.nextQuarterLabel} cycle.`;
                          });
                        }}
                        className="flex-1 h-9 bg-[#ffb732] hover:bg-[#ffb732] text-[#000000] text-xs font-semibold rounded-lg whitespace-nowrap"
                      >
                        Confirm Win/Loss Draw
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <button
                      type="button"
                      disabled={savingPool}
                      onClick={async () => {
                        if (savingPool) return;
                        setSavingPool(true);
                        try {
                          await runAction(async () => {
                            await apiFetch('/api/admin/lucky-draw/update-pool', {
                              method: 'POST',
                              body: JSON.stringify({
                                title: jackpotTitleInput,
                                quarter_label: quarterInput,
                                prize_pool: Number(poolInput),
                                ticket_price: Number(jackpotTicketPriceInput),
                                draw_at: jackpotDrawAtInput ? new Date(jackpotDrawAtInput).toISOString() : undefined,
                              }),
                            });
                            return `Saved 3-month Jackpot configuration (${quarterInput} · Pool $${formatUsd(
                              Number(poolInput)
                            )}).`;
                          });
                        } finally {
                          setSavingPool(false);
                        }
                      }}
                      className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 border border-[#16181f] bg-[#030304] hover:bg-[#030304] disabled:opacity-75 disabled:cursor-wait text-[#f4f5f7] text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      {savingPool && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{savingPool ? 'Saving...' : 'Save Schedule & Pool'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!jackpotStats.openDraw || (drawMethod === 'BY_NUMBER' && !matchedWinningEntry)}
                      onClick={() => setConfirmExecuteOpen(true)}
                      className="flex-1 h-10 bg-[#ffb732] hover:bg-[#ffb732] disabled:bg-[#030304] disabled:text-[#a1a5b4] text-[#000000] text-xs font-semibold rounded-lg whitespace-nowrap"
                    >
                      {drawMethod === 'BY_NUMBER'
                        ? matchedWinningEntry
                          ? `Declare #${matchedWinningEntry.ticketNumber} Winner`
                          : 'Select Winning Ticket #'
                        : 'Execute Auto CSPRNG Draw'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right: Dual Tab Inspector (Quarterly Rounds | Pool Leaderboard) */}
            <div className="lg:col-span-7 border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#f4f5f7]">
                  {roundInspectorTab === 'ROUNDS'
                    ? 'Quarterly Jackpot Rounds'
                    : 'Active Round Concentration Leaderboard'}
                </h2>
                <div className="flex items-center gap-1 p-0.5 bg-[#030304] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setRoundInspectorTab('ROUNDS')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      roundInspectorTab === 'ROUNDS'
                        ? 'bg-[#030304] text-[#ffb732] font-semibold'
                        : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                    }`}
                  >
                    Quarterly Rounds ({data.luckyDraws.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRoundInspectorTab('LEADERBOARD')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      roundInspectorTab === 'LEADERBOARD'
                        ? 'bg-[#030304] text-[#ffb732] font-semibold'
                        : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                    }`}
                  >
                    Pool Leaderboard ({activeRoundLeaderboard.length})
                  </button>
                </div>
              </div>

              {roundInspectorTab === 'ROUNDS' ? (
                <>
                  <div className="md:hidden divide-y divide-[#030304] flex-1">
                    {data.luckyDraws.map((d) => (
                      <div key={d.id} className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-[#f4f5f7] truncate">{d.quarter_label}</div>
                            <div className="text-xs text-[#a1a5b4] truncate">{d.title || 'Quarterly Jackpot'}</div>
                          </div>
                          <span className={`shrink-0 text-xs font-semibold ${d.status === 'OPEN' ? 'text-[#ffb732]' : 'text-[#10b981]'}`}>
                            {d.status}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#a1a5b4]">Sold · Users</span>
                            <span className="font-mono-tabular text-[#f4f5f7]">
                              {d.tickets_sold ?? 0}
                              {typeof d.unique_participants === 'number' && (
                                <span className="text-[#a1a5b4]"> · {d.unique_participants}u</span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#a1a5b4]">Prize Pool</span>
                            <span className="font-mono-tabular font-semibold text-[#f4f5f7]">${formatUsd(d.prize_pool)}</span>
                          </div>
                        </div>
                        <div className="text-xs">
                          <div className="text-[#a1a5b4]">Winner</div>
                          <div className="font-mono-tabular text-[#f4f5f7] truncate">{d.winner_email || 'Awaiting 3M Draw'}</div>
                          {d.winning_ticket_number && (
                            <div className="text-xs font-semibold text-[#10b981]">Ticket #{d.winning_ticket_number}</div>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="text-[#a1a5b4]">Draw Date</span>
                          <span className="font-mono-tabular text-[#a1a5b4] text-right">{formatDateTime(d.draw_at)}</span>
                        </div>
                        {d.draw_hash && (
                          <button
                            type="button"
                            onClick={() => handleCopyProof(d.id, d.draw_hash)}
                            title={d.draw_hash}
                            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg border border-[#16181f] bg-[#030304] text-[#f4f5f7] text-xs font-medium font-mono-tabular"
                          >
                            <span>Proof {shortenHash(d.draw_hash)}</span>
                            {copiedDrawId === d.id ? (
                              <Check className="w-3 h-3 text-[#10b981]" />
                            ) : (
                              <Copy className="w-3 h-3 text-[#a1a5b4]" />
                            )}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                  <div className="overview-table-scroll hidden md:block overflow-x-auto flex-1">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                        <th className="py-2.5 px-4">Quarter / Title</th>
                        <th className="py-2.5 px-4 text-right">Sold · Users</th>
                        <th className="py-2.5 px-4 text-right">Prize Pool</th>
                        <th className="py-2.5 px-4">Winner</th>
                        <th className="py-2.5 px-4">Proof Hash</th>
                        <th className="py-2.5 px-4">Status</th>
                        <th className="py-2.5 px-4 text-right">Draw Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#030304] text-xs">
                      {data.luckyDraws.map((d) => (
                        <tr key={d.id} className="hover:bg-[#030304]">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-[#f4f5f7]">{d.quarter_label}</div>
                            <div className="text-[#a1a5b4]">{d.title || 'Quarterly Jackpot'}</div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                            {d.tickets_sold ?? 0}
                            {typeof d.unique_participants === 'number' && (
                              <span className="text-[#a1a5b4]"> · {d.unique_participants}u</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-[#f4f5f7]">
                            ${formatUsd(d.prize_pool)}
                          </td>
                          <td className="py-2.5 px-4 font-mono-tabular text-[#f4f5f7]">
                            <div>{d.winner_email || 'Awaiting 3M Draw'}</div>
                            {d.winning_ticket_number && (
                              <div className="text-xs font-semibold text-[#10b981]">
                                Ticket #{d.winning_ticket_number}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-4">
                            {d.draw_hash ? (
                              <button
                                type="button"
                                onClick={() => handleCopyProof(d.id, d.draw_hash)}
                                title={d.draw_hash}
                                className="inline-flex items-center gap-1 font-mono-tabular text-[#f4f5f7] hover:text-[#ffb732]"
                              >
                                <span>{shortenHash(d.draw_hash)}</span>
                                {copiedDrawId === d.id ? (
                                  <Check className="w-3 h-3 text-[#10b981]" />
                                ) : (
                                  <Copy className="w-3 h-3 text-[#a1a5b4]" />
                                )}
                              </button>
                            ) : (
                              <span className="font-mono-tabular text-[#a1a5b4]">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-medium">
                            <span className={d.status === 'OPEN' ? 'text-[#ffb732]' : 'text-[#10b981]'}>
                              {d.status}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono-tabular text-[#a1a5b4] whitespace-nowrap">
                            {formatDateTime(d.draw_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                </>
              ) : (
                <>
                  <div className="md:hidden divide-y divide-[#030304] flex-1">
                    {activeRoundLeaderboard.length === 0 ? (
                      <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">
                        No ticket purchases recorded yet for the active round.
                      </div>
                    ) : (
                      activeRoundLeaderboard.map((row) => (
                        <div key={row.userId} className="p-4 space-y-2.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono-tabular font-bold text-[#ffb732] shrink-0">#{row.rank}</span>
                              <div className="min-w-0">
                                <div className="font-medium text-[#f4f5f7] truncate">{row.userName}</div>
                                <div className="text-xs font-mono-tabular text-[#a1a5b4] truncate">
                                  {row.userEmail || row.userId}
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono-tabular font-semibold text-[#ffb732]">{row.tickets}x</span>
                          </div>
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span className="text-[#a1a5b4]">Spent</span>
                            <span className="font-mono-tabular text-[#f4f5f7]">${formatUsd(row.spent)}</span>
                          </div>
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span className="text-[#a1a5b4]">Ticket Share</span>
                            <div className="inline-flex items-center gap-2">
                              <div className="w-16 h-1.5 bg-[#030304] rounded-full overflow-hidden">
                                <div className="h-full bg-[#ffb732]" style={{ width: `${Math.min(100, row.sharePct)}%` }} />
                              </div>
                              <span className="font-mono-tabular font-semibold text-[#f4f5f7] w-12 text-right">
                                {row.sharePct.toFixed(2)}%
                              </span>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="overview-table-scroll hidden md:block overflow-x-auto flex-1">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                        <th className="py-2.5 px-4 w-14">Rank</th>
                        <th className="py-2.5 px-4">Account</th>
                        <th className="py-2.5 px-4 text-right">Tickets</th>
                        <th className="py-2.5 px-4 text-right">Spent</th>
                        <th className="py-2.5 px-4 text-right">Ticket Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#030304] text-xs">
                      {activeRoundLeaderboard.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 px-4 text-center text-[#a1a5b4]">
                            No ticket purchases recorded yet for the active round.
                          </td>
                        </tr>
                      ) : (
                        activeRoundLeaderboard.map((row) => (
                          <tr key={row.userId} className="hover:bg-[#030304]">
                            <td className="py-2.5 px-4 font-mono-tabular font-bold text-[#f4f5f7]">#{row.rank}</td>
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-[#f4f5f7]">{row.userName}</div>
                              <div className="font-mono-tabular text-[#a1a5b4]">{row.userEmail || row.userId}</div>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono-tabular font-semibold text-[#ffb732]">
                              {row.tickets}x
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                              ${formatUsd(row.spent)}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <div className="inline-flex items-center justify-end gap-2">
                                <div className="w-16 h-1.5 bg-[#030304] rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-[#ffb732]"
                                    style={{ width: `${Math.min(100, row.sharePct)}%` }}
                                  />
                                </div>
                                <span className="font-mono-tabular font-semibold text-[#f4f5f7] w-12 text-right">
                                  {row.sharePct.toFixed(2)}%
                                </span>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Unified Ticket Audit Card */}
          <div className="border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[#f4f5f7]">Jackpot Ticket Entries Audit</h2>
                <p className="text-xs text-[#a1a5b4]">Every ticket purchased across active and past 3-month jackpot cycles.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
                  {(['ALL', 'ACTIVE', 'WON', 'LOST'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setJackpotTicketFilter(st)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        jackpotTicketFilter === st ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                      }`}
                    >
                      {st === 'ALL' ? 'All' : st.charAt(0) + st.slice(1).toLowerCase()}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[#a1a5b4] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={jackpotSearch}
                    onChange={(e) => setJackpotSearch(e.target.value)}
                    placeholder="Search user, ticket #, quarter..."
                    className="w-full h-9 pl-9 pr-3 text-xs bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleExportTicketsCsv}
                  className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] rounded-lg whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            {/* Mobile: Jackpot ticket cards (< md) */}
            <div className="md:hidden divide-y divide-[#030304]">
              {filteredJackpotTickets.length === 0 ? (
                <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">No jackpot tickets match your filter.</div>
              ) : (
                filteredJackpotTickets.map((t) => {
                  const isActiveInOpen = t.status === 'ACTIVE' && t.draw_id === jackpotStats.openDraw?.id;
                  return (
                    <div key={t.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono-tabular font-medium text-[#f4f5f7] truncate">{t.id}</div>
                          <div className="text-xs text-[#a1a5b4] font-semibold truncate">{t.quarter_label}</div>
                        </div>
                        <span
                          className={`shrink-0 text-xs font-semibold ${
                            t.status === 'WON'
                              ? 'text-[#10b981]'
                              : t.status === 'ACTIVE'
                              ? 'text-[#ffb732]'
                              : 'text-[#a1a5b4]'
                          }`}
                        >
                          {t.status}
                        </span>
                      </div>
                      <div className="text-xs">
                        <div className="font-medium text-[#f4f5f7] truncate">{t.user_name}</div>
                        <div className="text-[#a1a5b4] font-mono-tabular truncate">{t.user_email}</div>
                      </div>
                      <div className="text-xs">
                        <div className="text-[#a1a5b4] mb-1">Ticket Numbers</div>
                        {t.ticket_numbers && t.ticket_numbers.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {t.ticket_numbers.map((num) => {
                              const isWinNum = t.status === 'WON' && t.winning_ticket_number === num;
                              const isSelected = normalizedWinningNumber === num;
                              if (isActiveInOpen) {
                                return (
                                  <button
                                    key={num}
                                    type="button"
                                    title={`Select #${num} as Winning Ticket Number`}
                                    onClick={() => {
                                      setDrawMethod('BY_NUMBER');
                                      setWinningTicketInput(num);
                                      setConfirmExecuteOpen(true);
                                    }}
                                    className={`min-h-[36px] px-1.5 py-0.5 text-xs font-mono-tabular rounded border transition-colors ${
                                      isSelected
                                        ? 'border-[#ffb732] bg-[#ffb732]/15 text-[#ffb732] font-semibold'
                                        : 'border-[#16181f] bg-[#030304] text-[#f4f5f7]'
                                    }`}
                                  >
                                    #{num}
                                  </button>
                                );
                              }
                              return (
                                <span
                                  key={num}
                                  className={`px-1.5 py-0.5 text-xs font-mono-tabular rounded border ${
                                    isWinNum
                                      ? 'border-[#10b981]/40 bg-[#10b981]/10 text-[#10b981] font-semibold'
                                      : 'border-[#16181f] bg-[#030304] text-[#f4f5f7]'
                                  }`}
                                >
                                  #{num}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-[#a1a5b4] font-mono-tabular">—</span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#a1a5b4]">Qty / Cost</span>
                          <span className="font-mono-tabular text-right">
                            <span className="font-semibold text-[#ffb732]">{t.ticket_count}x</span>{' '}
                            <span className="text-[#f4f5f7]">${formatUsd(t.cost_usd)}</span>
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#a1a5b4]">Prize Won</span>
                          <span className="font-mono-tabular font-semibold text-right">
                            {t.prize_won > 0 ? (
                              <span className="text-[#10b981]">
                                +${formatUsd(t.prize_won)}
                                {t.winning_ticket_number ? ` (#${t.winning_ticket_number})` : ''}
                              </span>
                            ) : (
                              <span className="text-[#a1a5b4]">$0.00</span>
                            )}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="text-[#a1a5b4]">Purchased</span>
                        <span className="font-mono-tabular text-[#a1a5b4] text-right">{formatDateTime(t.created_at)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="overview-table-scroll hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                    <th className="py-3 px-4">Ticket ID · Quarter</th>
                    <th className="py-3 px-4">Participant</th>
                    <th className="py-3 px-4">Generated Ticket Numbers</th>
                    <th className="py-3 px-4 text-right">Qty / Cost</th>
                    <th className="py-3 px-4 text-right">Prize Won</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Purchased</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#030304] text-xs">
                  {filteredJackpotTickets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 px-4 text-center text-[#a1a5b4]">
                        No jackpot tickets match your filter.
                      </td>
                    </tr>
                  ) : (
                    filteredJackpotTickets.map((t) => {
                      const isActiveInOpen = t.status === 'ACTIVE' && t.draw_id === jackpotStats.openDraw?.id;
                      return (
                        <tr key={t.id} className="hover:bg-[#030304]">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-mono-tabular font-medium text-[#f4f5f7]">{t.id}</div>
                            <div className="text-[#a1a5b4] font-semibold">{t.quarter_label}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#f4f5f7]">{t.user_name}</div>
                            <div className="text-[#a1a5b4] font-mono-tabular">{t.user_email}</div>
                          </td>
                          <td className="py-3 px-4 max-w-xs">
                            {t.ticket_numbers && t.ticket_numbers.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {t.ticket_numbers.map((num) => {
                                  const isWinNum = t.status === 'WON' && t.winning_ticket_number === num;
                                  const isSelected = normalizedWinningNumber === num;
                                  if (isActiveInOpen) {
                                    return (
                                      <button
                                        key={num}
                                        type="button"
                                        title={`Select #${num} as Winning Ticket Number`}
                                        onClick={() => {
                                          setDrawMethod('BY_NUMBER');
                                          setWinningTicketInput(num);
                                          setConfirmExecuteOpen(true);
                                        }}
                                        className={`px-1.5 py-0.5 text-xs font-mono-tabular rounded border transition-colors ${
                                          isSelected
                                            ? 'border-[#ffb732] bg-[#ffb732]/15 text-[#ffb732] font-semibold'
                                            : 'border-[#16181f] bg-[#030304] hover:border-[#ffb732]/60 hover:bg-[#ffb732]/10 text-[#f4f5f7]'
                                        }`}
                                      >
                                        #{num}
                                      </button>
                                    );
                                  }
                                  return (
                                    <span
                                      key={num}
                                      className={`px-1.5 py-0.5 text-xs font-mono-tabular rounded border ${
                                        isWinNum
                                          ? 'border-[#10b981]/40 bg-[#10b981]/10 text-[#10b981] font-semibold'
                                          : 'border-[#16181f] bg-[#030304] text-[#f4f5f7]'
                                      }`}
                                    >
                                      #{num}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-[#a1a5b4] font-mono-tabular">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular whitespace-nowrap">
                            <div className="font-semibold text-[#ffb732]">{t.ticket_count}x</div>
                            <div className="text-[#f4f5f7]">${formatUsd(t.cost_usd)}</div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap">
                            {t.prize_won > 0 ? (
                              <div>
                                <div className="text-[#10b981]">+${formatUsd(t.prize_won)}</div>
                                {t.winning_ticket_number && (
                                  <div className="text-xs font-normal text-[#10b981]/80">
                                    #{t.winning_ticket_number}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[#a1a5b4]">$0.00</span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-semibold whitespace-nowrap">
                            <span
                              className={
                                t.status === 'WON'
                                  ? 'text-[#10b981]'
                                  : t.status === 'ACTIVE'
                                  ? 'text-[#ffb732]'
                                  : 'text-[#a1a5b4]'
                              }
                            >
                              {t.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono-tabular text-[#a1a5b4] whitespace-nowrap">
                            {formatDateTime(t.created_at)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Unified Referral Audit Card */
        <div className="border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#f4f5f7]">Referral Bonus Program Audit</h2>
              <p className="text-xs text-[#a1a5b4]">
                $15.00 USDT bonus auto-credits upon referred user’s qualification ($500 balance &amp; 10 KYC), or credit manually.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
              {(
                [
                  ['ALL', 'All Referrals'],
                  ['PENDING_DEPOSIT', 'Pending Qualification'],
                  ['CREDITED_CLAIMABLE', 'Credited'],
                ] as const
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setReferralFilter(st)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    referralFilter === st ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Mobile: Referral cards (< md) */}
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredReferrals.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">No referral records match this filter.</div>
            ) : (
              filteredReferrals.map((r) => (
                <div key={r.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="font-mono-tabular font-medium text-[#f4f5f7] truncate">{r.id}</div>
                    <span
                      className={`text-right text-xs font-semibold ${
                        r.status === 'CREDITED_CLAIMABLE' ? 'text-[#10b981]' : 'text-[#ffb732]'
                      }`}
                    >
                      {r.status === 'CREDITED_CLAIMABLE' ? 'Credited to Claimable' : 'Pending $500 / 10 Verified'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-[#a1a5b4]">Referrer</div>
                      <div className="font-medium text-[#f4f5f7] truncate">{r.referrer_name || r.referrer_id}</div>
                      <div className="text-[#a1a5b4] font-mono-tabular truncate">{r.referrer_email}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[#a1a5b4]">Referred User</div>
                      <div className="font-medium text-[#f4f5f7] truncate">{r.referred_name}</div>
                      <div className="text-[#a1a5b4] font-mono-tabular truncate">{r.referred_email}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-[#a1a5b4]">Bonus</span>
                    <span className="font-mono-tabular font-semibold text-[#f4f5f7]">${formatUsd(r.bonus_amount)}</span>
                  </div>
                  {r.status === 'PENDING_DEPOSIT' ? (
                    <button
                      type="button"
                      onClick={() =>
                        runAction(async () => {
                          await apiFetch(`/api/admin/referrals/${r.id}/credit`, { method: 'POST' });
                          return `Credited $${formatUsd(r.bonus_amount)} referral bonus to ${
                            r.referrer_name || r.referrer_id
                          }'s Claimable Wallet.`;
                        })
                      }
                      className="inline-flex items-center justify-center min-h-[44px] px-4 bg-[#ffb732] text-[#000000] rounded-lg text-xs font-semibold whitespace-nowrap"
                    >
                      Credit Bonus
                    </button>
                  ) : (
                    <div className="text-xs text-[#a1a5b4] font-mono-tabular">
                      {r.credited_at ? `Credited ${formatDateTime(r.credited_at)}` : 'Paid'}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="overview-table-scroll hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-3 px-4">Referral ID</th>
                  <th className="py-3 px-4">Referrer</th>
                  <th className="py-3 px-4">Referred User</th>
                  <th className="py-3 px-4 text-right">Bonus</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Admin Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredReferrals.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No referral records match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredReferrals.map((r) => (
                    <tr key={r.id} className="hover:bg-[#030304]">
                      <td className="py-3 px-4 font-mono-tabular font-medium text-[#f4f5f7]">{r.id}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#f4f5f7]">{r.referrer_name || r.referrer_id}</div>
                        <div className="text-[#a1a5b4] font-mono-tabular">{r.referrer_email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#f4f5f7]">{r.referred_name}</div>
                        <div className="text-[#a1a5b4] font-mono-tabular">{r.referred_email}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#f4f5f7]">
                        ${formatUsd(r.bonus_amount)}
                      </td>
                      <td className="py-3 px-4 font-medium">
                        <span className={r.status === 'CREDITED_CLAIMABLE' ? 'text-[#10b981]' : 'text-[#ffb732]'}>
                          {r.status === 'CREDITED_CLAIMABLE' ? 'Credited to Claimable' : 'Pending $500 / 10 Verified'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {r.status === 'PENDING_DEPOSIT' ? (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(async () => {
                                await apiFetch(`/api/admin/referrals/${r.id}/credit`, { method: 'POST' });
                                return `Credited $${formatUsd(r.bonus_amount)} referral bonus to ${
                                  r.referrer_name || r.referrer_id
                                }'s Claimable Wallet.`;
                              })
                            }
                            className="px-3 py-1.5 bg-[#ffb732] hover:bg-[#ffb732] text-[#000000] rounded-lg font-semibold whitespace-nowrap"
                          >
                            Credit Bonus
                          </button>
                        ) : (
                          <span className="text-[#a1a5b4] font-mono-tabular">
                            {r.credited_at ? formatDateTime(r.credited_at) : 'Paid'}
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
      )}
    </div>
  );
};

interface AdminTransactionsTabProps {
  txWalletFilter: 'ALL' | 'MAIN' | 'CLAIMABLE';
  setTxWalletFilter: (v: 'ALL' | 'MAIN' | 'CLAIMABLE') => void;
  txTypeFilter: string;
  setTxTypeFilter: (v: string) => void;
  txTypes: string[];
  txSearch: string;
  setTxSearch: (v: string) => void;
  filteredTransactions: LedgerEntry[];
  exportTransactionsCsv: () => void;
}

export const AdminTransactionsTab: React.FC<AdminTransactionsTabProps> = ({
  txWalletFilter,
  setTxWalletFilter,
  txTypeFilter,
  setTxTypeFilter,
  txTypes,
  txSearch,
  setTxSearch,
  filteredTransactions,
  exportTransactionsCsv,
}) => {
  return (
    <div className="border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
      <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
            {(['ALL', 'MAIN', 'CLAIMABLE'] as const).map((wt) => (
              <button
                key={wt}
                type="button"
                onClick={() => setTxWalletFilter(wt)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  txWalletFilter === wt ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                {wt === 'ALL' ? 'All Wallets' : wt === 'MAIN' ? 'Main Balance' : 'Claimable Wallet'}
              </button>
            ))}
          </div>

          <div className="w-52">
            <SelectDropdown
              value={txTypeFilter}
              onChange={setTxTypeFilter}
              options={txTypes.map((t) => ({
                value: t,
                label: t === 'ALL' ? 'All Transaction Types' : t,
              }))}
            />
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#a1a5b4] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              placeholder="Search user, ref ID, description..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
            />
          </div>

          <button
            type="button"
            onClick={exportTransactionsCsv}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] rounded-lg whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Mobile: Transaction cards (< md) */}
      <div className="md:hidden divide-y divide-[#030304]">
        {filteredTransactions.length === 0 ? (
          <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">
            No transactions match your search or filter criteria.
          </div>
        ) : (
          filteredTransactions.map((tx) => (
            <div key={tx.id} className="p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs text-[#f4f5f7] truncate">{formatDateTime(tx.created_at)}</div>
                  <div className="text-xs text-[#a1a5b4] font-mono-tabular truncate">{tx.id}</div>
                </div>
                <span
                  className={`shrink-0 font-mono-tabular font-semibold text-sm ${
                    tx.amount >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                  }`}
                >
                  {tx.amount >= 0 ? '+' : ''}${formatUsd(tx.amount)}
                </span>
              </div>
              <div className="text-xs">
                <div className="font-medium text-[#f4f5f7] truncate">{tx.user_name}</div>
                <div className="text-[#a1a5b4] font-mono-tabular truncate">{tx.user_email}</div>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono-tabular text-[#f4f5f7]">
                <span className={tx.wallet_type === 'CLAIMABLE' ? 'text-[#ffb732] font-medium' : 'text-[#f4f5f7] font-medium'}>
                  {tx.wallet_type}
                </span>
                <span className="text-[#0a0b0e]">·</span>
                <span>{tx.tx_type}</span>
                <span className="text-[#0a0b0e]">·</span>
                <span className="text-[#a1a5b4] truncate">{tx.reference_id}</span>
              </div>
              {tx.description && <div className="text-xs text-[#f4f5f7]">{tx.description}</div>}
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[#a1a5b4]">Balance After</span>
                <span className="font-mono-tabular text-[#f4f5f7]">
                  {tx.balance_after === null || tx.balance_after === undefined ? '—' : `$${formatUsd(tx.balance_after)}`}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="overview-table-scroll hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
              <th className="py-3 px-4">Timestamp · ID</th>
              <th className="py-3 px-4">User</th>
              <th className="py-3 px-4">Wallet · Type</th>
              <th className="py-3 px-4">Reference</th>
              <th className="py-3 px-4">Description</th>
              <th className="py-3 px-4 text-right">Amount</th>
              <th className="py-3 px-4 text-right">Balance After</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#030304] text-xs">
            {filteredTransactions.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 px-4 text-center text-[#a1a5b4]">
                  No transactions match your search or filter criteria.
                </td>
              </tr>
            ) : (
              filteredTransactions.map((tx) => (
                <tr key={tx.id} className="hover:bg-[#030304]">
                  <td className="py-3 px-4 font-mono-tabular whitespace-nowrap">
                    <div className="text-[#f4f5f7]">{formatDateTime(tx.created_at)}</div>
                    <div className="text-[#a1a5b4]">{tx.id}</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-[#f4f5f7]">{tx.user_name}</div>
                    <div className="text-[#a1a5b4] font-mono-tabular">{tx.user_email}</div>
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-[#f4f5f7]">
                    <span className={tx.wallet_type === 'CLAIMABLE' ? 'text-[#ffb732] font-medium' : 'text-[#f4f5f7] font-medium'}>
                      {tx.wallet_type}
                    </span>{' '}
                    · {tx.tx_type}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-[#a1a5b4]">{tx.reference_id}</td>
                  <td className="py-3 px-4 text-[#f4f5f7] max-w-md">{tx.description}</td>
                  <td
                    className={`py-3 px-4 text-right font-mono-tabular font-semibold whitespace-nowrap ${
                      tx.amount >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                    }`}
                  >
                    {tx.amount >= 0 ? '+' : ''}${formatUsd(tx.amount)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7] whitespace-nowrap">
                    {tx.balance_after === null || tx.balance_after === undefined ? '—' : `$${formatUsd(tx.balance_after)}`}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
