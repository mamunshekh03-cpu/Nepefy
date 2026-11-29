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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#2B3139]">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#EAECEF]">Coin Presale</h1>
          <p className="text-xs text-[#848E9C] mt-0.5">
            Subscribe to pre-listing token lots with a fixed per-ticket network fee. Non-winning lots automatically refund principal to Claimable Wallet.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs font-mono-tabular text-[#848E9C] shrink-0">
          <span>
            Active Lots: <strong className="text-[#EAECEF]">{rounds.length}</strong>
          </span>
          <span>
            My Tickets: <strong className="text-[#F7A600]">{tickets.length}</strong>
          </span>
          <span>
            Main Balance: <strong className="text-[#EAECEF]">${formatUsd(user.main_balance)}</strong>
          </span>
        </div>
      </div>

      {notice && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg ${
            notice.type === 'ok'
              ? 'border-[#0ECB81]/30 bg-[#0ECB81]/10 text-[#0ECB81]'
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
            <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] p-10 text-center text-sm text-[#848E9C]">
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
                  <div key={r.id} className="border border-[#2B3139] rounded-xl bg-[#161A1E] p-5 flex flex-col justify-between space-y-4">
                    <div>
                      <div className="flex items-start justify-between border-b border-[#2B3139] pb-4">
                        <div className="flex items-center gap-3">
                          <CryptoIcon symbol={r.token_symbol} size="lg" />
                          <div>
                            <div className="text-xs font-medium text-[#F7A600]">Presale Lot Offering · {r.status}</div>
                            <h2 className="mt-0.5 text-lg font-bold text-[#EAECEF]">
                              {r.token_symbol} — {r.token_name}
                            </h2>
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-xs text-[#848E9C]">Price / Share</div>
                          <div className="text-lg font-bold font-mono-tabular text-[#EAECEF]">${formatUsd(r.lot_price)}</div>
                          <div className="text-[10.5px] text-[#848E9C]">
                            {lotSize} {r.token_symbol} / lot = ${formatUsd(perLotPrice)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-4 text-xs">
                        <div>
                          <div className="text-[#848E9C]">Win Allocation</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#EAECEF]">
                            {r.tokens_per_lot} {r.token_symbol}
                          </div>
                        </div>
                        <div>
                          <div className="text-[#848E9C]">Win Cash Payout</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#0ECB81]">
                            ${formatUsd(r.projected_win_payout)} / lot
                          </div>
                        </div>
                        <div>
                          <div className="text-[#848E9C]">Lots Remaining</div>
                          <div className="mt-1 font-mono-tabular font-semibold text-[#EAECEF]">
                            {remaining} / {r.total_lots}
                          </div>
                        </div>
                      </div>

                      {r.winning_number && (
                        <div className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[#F7A600]/40 bg-[#F7A600]/10 px-2.5 py-1 text-[11px] font-mono-tabular text-[#F7A600]">
                          Winning Draw · #{r.winning_number}
                        </div>
                      )}
                    </div>

                    <div className="bg-[#1E2329] border border-[#2B3139] rounded-lg p-4 space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <label className="text-xs font-medium text-[#B7BDC6]">Number of Lots</label>
                        <input
                          type="number"
                          min="1"
                          max={Math.max(1, remaining)}
                          value={lotCounts[r.id] ?? '1'}
                          onChange={(e) => setLotCounts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          className="w-28 h-9 px-3 text-sm font-mono-tabular bg-[#12161C] border border-[#2B3139] focus:border-[#F7A600] focus:outline-none text-[#EAECEF] rounded-lg text-right"
                        />
                      </div>
                      <div className="text-xs space-y-1 border-t border-[#2B3139] pt-2.5">
                        <div className="flex justify-between text-[#848E9C]">
                          <span>Principal ({lots} × ${formatUsd(perLotPrice)})</span>
                          <span className="font-mono-tabular text-[#EAECEF]">${formatUsd(principal)}</span>
                        </div>
                        <div className="flex justify-between text-[#848E9C]">
                          <span>Network Fee (${formatUsd(feePerLot)} × {lots}, non-refundable)</span>
                          <span className="font-mono-tabular text-[#B7BDC6]">${formatUsd(lots * feePerLot)}</span>
                        </div>
                        <div className="flex justify-between font-semibold text-[#EAECEF] pt-1">
                          <span>Total Deduction (Main Balance)</span>
                          <span className="font-mono-tabular text-[#F7A600]">${formatUsd(totalCost)}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyId === r.id || r.status !== 'OPEN' || remaining <= 0}
                        onClick={() => handleBuyLots(r)}
                        className="w-full h-10 bg-[#F7A600] hover:bg-[#FFB82E] disabled:bg-[#252A32] disabled:text-[#707A8A] text-[#0B0E11] text-xs font-bold rounded-lg transition-colors"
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
        <section className="lg:col-span-5 border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#2B3139] bg-[#12161C] flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#EAECEF]">My Presale Draw Tickets</h2>
            <span className="text-xs font-mono-tabular text-[#848E9C]">{tickets.length} total</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#2B3139] text-[11px] font-medium text-[#848E9C] bg-[#1E2329]">
                  <th className="py-2.5 px-3">Ticket / Token</th>
                  <th className="py-2.5 px-3 text-right">Paid</th>
                  <th className="py-2.5 px-3">Result</th>
                  <th className="py-2.5 px-3 text-right">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2B3139] text-xs">
                {tickets.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 px-4 text-center text-[#848E9C]">
                      No presale lots purchased yet.
                    </td>
                  </tr>
                ) : (
                  tickets.map((t) => (
                    <tr key={t.id} className="hover:bg-[#1E2329]">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#EAECEF]">
                          {t.token_symbol} <span className="font-mono-tabular text-[#848E9C]">({t.lots_count}x)</span>
                        </div>
                        {t.ticket_numbers && t.ticket_numbers.length > 0 && (
                          <div className="text-[10.5px] font-mono-tabular text-[#F7A600]">
                            #{t.ticket_numbers.join(' · #')}
                          </div>
                        )}
                        <div className="text-[11px] font-mono-tabular text-[#707A8A]">{formatDateTime(t.created_at)}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular whitespace-nowrap">
                        <div className="text-[#EAECEF]">${formatUsd(t.principal_paid)}</div>
                        <div className="text-[10.5px] text-[#848E9C]">Fee ${formatUsd(t.fee_paid)}</div>
                      </td>
                      <td className="py-3 px-3 font-semibold whitespace-nowrap">
                        <span
                          className={
                            t.result === 'WIN'
                              ? 'text-[#0ECB81]'
                              : t.result === 'LOSS'
                              ? 'text-[#F7A600]'
                              : 'text-[#B7BDC6]'
                          }
                        >
                          {t.result === 'LOSS' ? 'Refunded' : t.result}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#EAECEF] whitespace-nowrap">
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
