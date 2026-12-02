import React, { useEffect, useState } from 'react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type { PresaleRound, PresaleTicket, UserProfile } from '../types';
import { CryptoIcon } from './CryptoIcon';

interface PresaleViewProps {
  user: UserProfile;
  onRefresh: () => Promise<void>;
}

export const PresaleView: React.FC<PresaleViewProps> = ({ user, onRefresh }) => {
  const [rounds, setRounds] = useState<PresaleRound[]>([]);
  const [tickets, setTickets] = useState<PresaleTicket[]>([]);
  const [lotCounts, setLotCounts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadPresale = async () => {
    const res = await apiFetch<{ rounds: PresaleRound[]; tickets: PresaleTicket[] }>('/api/presale/rounds');
    setRounds(res.rounds);
    setTickets(res.tickets);
  };

  useEffect(() => {
    loadPresale().catch(() => {});
  }, []);

  const handleBuyLots = async (round: PresaleRound) => {
    setNotice(null);
    setBusyId(round.id);
    const lots = Math.max(1, Math.floor(Number(lotCounts[round.id] || 1)));
    const lotSize = Math.max(1, Number(round.tokens_per_lot || round.lot_size || 1));
    const feePerLot = Number(round.network_fee || 0);
    try {
      await apiFetch('/api/presale/buy', {
        method: 'POST',
        body: JSON.stringify({ round_id: round.id, lots_count: lots }),
      });
      setNotice({
        type: 'ok',
        text: `Purchased ${lots} ticket(s) of ${round.token_symbol} ($${formatUsd(lots * lotSize * round.lot_price)} principal + $${formatUsd(lots * feePerLot)} network fee).`,
      });
      await Promise.all([loadPresale(), onRefresh()]);
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#33353B]">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#E2E2EA]">Coin Presale</h1>
          <p className="text-xs text-[#9B8F79] mt-0.5">
            Subscribe to pre-listing token lots with a fixed per-ticket network fee. Non-winning lots automatically refund principal to Claimable Wallet.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono-tabular text-[#9B8F79] shrink-0">
          <span>
            Active Lots: <strong className="text-[#E2E2EA]">{rounds.length}</strong>
          </span>
          <span>
            My Tickets: <strong className="text-[#F0B90B]">{tickets.length}</strong>
          </span>
          <span>
            Main Balance: <strong className="text-[#E2E2EA]">${formatUsd(user.main_balance)}</strong>
          </span>
        </div>
      </div>

      {notice && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg ${
            notice.type === 'ok'
              ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
              : 'border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* 7/5 Split: Left Token Lot Offerings | Right My Presale Draw Tickets */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-5">
          {rounds.length === 0 ? (
            <div className="border border-[#33353B] rounded-xl bg-[#191B21] p-10 text-center text-sm text-[#9B8F79]">
              No active presale rounds right now. New token lot offerings will appear here once launched.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5">
              {rounds.map((r) => {
                const lots = Math.max(1, Math.floor(Number(lotCounts[r.id] || 1)));
                const lotSize = Math.max(1, Number(r.tokens_per_lot || r.lot_size || 1));
                const perLotPrice = lotSize * r.lot_price;
                const feePerLot = Number(r.network_fee || 0);
                const principal = lots * perLotPrice;
                const totalCost = principal + lots * feePerLot;
                const remaining = r.total_lots - r.sold_lots;

                return (
                  <div key={r.id} className="border border-[#33353B] rounded-xl bg-[#191B21] p-5 flex flex-col justify-between space-y-4">
                    <div>
                      <div className="flex items-start justify-between border-b border-[#33353B] pb-4">
                        <div className="flex items-center gap-3">
                          <CryptoIcon symbol={r.token_symbol} size="lg" />
                          <div>
                            <div className="text-xs font-medium text-[#F0B90B]">Presale Lot Offering · {r.status}</div>
                            <h2 className="mt-0.5 text-lg font-bold text-[#E2E2EA]">
                              {r.token_symbol} — {r.token_name}
                            </h2>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-[#9B8F79]">Price / Share</div>
                          <div className="text-lg font-bold font-mono-tabular text-[#E2E2EA]">${formatUsd(r.lot_price)}</div>
                          <div className="text-xs text-[#9B8F79]">
                            {lotSize} {r.token_symbol} / lot = ${formatUsd(perLotPrice)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-4 text-xs">
                        <div>
                          <div className="text-[#9B8F79]">Win Allocation</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#E2E2EA]">
                            {r.tokens_per_lot} {r.token_symbol}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#9B8F79]">Win Cash Payout</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#3FE397]">
                            ${formatUsd(r.projected_win_payout)} / lot
                          </div>
                        </div>
                        <div>
                          <div className="text-[#9B8F79]">Lots Remaining</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#E2E2EA]">
                            {remaining} / {r.total_lots}
                          </div>
                        </div>
                      </div>

                      {r.winning_number && (
                        <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[#F0B90B]/40 bg-[#F0B90B]/10 px-2.5 py-1 text-xs font-mono-tabular text-[#F0B90B]">
                          Winning Draw · #{r.winning_number}
                        </div>
                      )}
                    </div>

                    <div className="bg-[#282A30] border border-[#33353B] rounded-lg p-4 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <label className="text-xs font-medium text-[#D3C5AC]">Number of Lots</label>
                        <input
                          type="number"
                          min="1"
                          max={Math.max(1, remaining)}
                          value={lotCounts[r.id] ?? '1'}
                          onChange={(e) => setLotCounts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          className="w-28 h-9 px-3 text-sm font-mono-tabular bg-[#1D1F26] border border-[#33353B] focus:border-[#F0B90B] focus:outline-none text-[#E2E2EA] rounded-lg text-right"
                        />
                      </div>
                      <div className="text-xs space-y-1 border-t border-[#33353B] pt-2.5">
                        <div className="flex justify-between text-[#9B8F79]">
                          <span>Principal ({lots} × ${formatUsd(perLotPrice)})</span>
                          <span className="font-mono-tabular text-[#E2E2EA]">${formatUsd(principal)}</span>
                        </div>
                        <div className="flex justify-between text-[#9B8F79]">
                          <span>Network Fee (${formatUsd(feePerLot)} × {lots}, non-refundable)</span>
                          <span className="font-mono-tabular text-[#D3C5AC]">${formatUsd(lots * feePerLot)}</span>
                        </div>
                        <div className="flex justify-between font-semibold text-[#E2E2EA] pt-1">
                          <span>Total Deduction (Main Balance)</span>
                          <span className="font-mono-tabular text-[#F0B90B]">${formatUsd(totalCost)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === r.id || r.status !== 'OPEN' || remaining <= 0}
                        onClick={() => handleBuyLots(r)}
                        className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:bg-[#33353B] disabled:text-[#9B8F79] text-[#111319] text-xs font-bold rounded-lg transition-colors"
                      >
                        {busyId === r.id ? 'Processing Lot Purchase...' : `Purchase ${lots} Lot(s) for $${formatUsd(totalCost)}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right 5 Cols: User's Presale Tickets */}
        <section className="lg:col-span-5 border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26] flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#E2E2EA]">My Presale Draw Tickets</h2>
            <span className="text-xs font-mono-tabular text-[#9B8F79]">{tickets.length} total</span>
          </div>
          {/* Mobile Card List (< 768px) */}
          <div className="md:hidden divide-y divide-[#2B3139]">
            {tickets.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-[#9B8F79]">
                No presale lots purchased yet.
              </div>
            ) : (
              tickets.map((t) => (
                <div key={`mob-${t.id}`} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-[#E2E2EA]">
                        {t.token_symbol} <span className="font-mono-tabular text-[#9B8F79] font-normal">({t.lots_count}x)</span>
                      </div>
                      {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                        <div className="text-xs font-mono-tabular text-[#F0B90B] mt-0.5">
                          #{t.ticket_numbers.join(' · #')}
                        </div>
                      )}
                      <div className="text-xs font-mono-tabular text-[#9B8F79] mt-0.5">{formatDateTime(t.created_at)}</div>
                    </div>
                    <div className="text-right font-mono-tabular shrink-0">
                      <span
                        className={`text-xs font-bold ${
                          t.result === 'WIN'
                            ? 'text-[#3FE397]'
                            : t.result === 'LOSS'
                            ? 'text-[#F0B90B]'
                            : 'text-[#D3C5AC]'
                        }`}
                      >
                        {t.result === 'LOSS' ? 'Refunded' : t.result}
                      </span>
                      <div className="text-sm font-bold text-[#E2E2EA] mt-0.5">
                        {t.result === 'PENDING' ? 'Pending' : `+$${formatUsd(t.payout_amount)}`}
                      </div>
                      <div className="text-xs text-[#9B8F79]">
                        Paid ${formatUsd(t.principal_paid)} · Fee ${formatUsd(t.fee_paid)}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                  <th className="py-2.5 px-3">Ticket / Token</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3">Result</th>
                  <th className="py-2.5 px-3 text-right">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#33353B] text-xs">
                {tickets.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-[#9B8F79]">
                      No presale lots purchased yet.
                    </td>
                  </tr>
                ) : (
                  tickets.map((t) => (
                    <tr key={t.id} className="hover:bg-[#282A30]">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#E2E2EA]">
                          {t.token_symbol} <span className="font-mono-tabular text-[#9B8F79]">({t.lots_count}x)</span>
                        </div>
                        {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                          <div className="text-xs font-mono-tabular text-[#F0B90B]">
                            #{t.ticket_numbers.join(' · #')}
                          </div>
                        )}
                        <div className="text-xs font-mono-tabular text-[#9B8F79]">{formatDateTime(t.created_at)}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular whitespace-nowrap">
                        <div className="text-[#E2E2EA]">${formatUsd(t.principal_paid)}</div>
                        <div className="text-xs text-[#9B8F79]">Fee ${formatUsd(t.fee_paid)}</div>
                      </td>
                      <td className="py-3 px-3 font-semibold whitespace-nowrap">
                        <span
                          className={
                            t.result === 'WIN'
                              ? 'text-[#3FE397]'
                              : t.result === 'LOSS'
                              ? 'text-[#F0B90B]'
                              : 'text-[#D3C5AC]'
                          }
                        >
                          {t.result === 'LOSS' ? 'Refunded' : t.result}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                        {t.result === 'PENDING' ? 'Pending' : `+$${formatUsd(t.payout_amount)}`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
