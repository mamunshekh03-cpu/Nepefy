with open(r'd:\Nepefy\src\components\PresaleView.tsx', 'r', encoding='utf-8') as f:
    src = f.read()

start_marker = 'interface IpoDashboardProps {'
end_marker = 'export const PresaleView: React.FC<PresaleViewProps>'

start_idx = src.index(start_marker)
end_idx = src.index(end_marker)

# Also grab the comment block before interface
comment_start = src.rfind('/* ', 0, start_idx)
if comment_start != -1 and src[comment_start:start_idx].count('\n') < 5:
    start_idx = comment_start

new_component = r'''/* ─────────────────────────────────────────────────────────────────────────
   IpoDashboard — IPO Financial Overview
───────────────────────────────────────────────────────────────────────── */
interface IpoDashboardProps {
  tickets: PresaleTicket[];
  rounds: PresaleRound[];
  roundById: Map<string, PresaleRound>;
  wonTickets: PresaleTicket[];
  lostTickets: PresaleTicket[];
  pendingTickets: PresaleTicket[];
  totalInvested: number;
  totalAllocated: number;
  totalRefunded: number;
  totalLocked: number;
  netPnl: number;
  holdingsValue: number;
  nextPending: PresaleTicket | null;
  nextPendingRound: PresaleRound | null;
  daysUntilDraw: number | null;
  onViewBids: () => void;
  onViewUpcoming: () => void;
  onViewActive: () => void;
  onApply: (r: PresaleRound, lots?: number) => void;
  balance: number;
  kycVerified: boolean;
}

const IpoDashboard: React.FC<IpoDashboardProps> = ({
  tickets, rounds, roundById, wonTickets, lostTickets, pendingTickets,
  totalInvested, totalAllocated, totalRefunded, totalLocked, netPnl,
  holdingsValue, nextPending, nextPendingRound, daysUntilDraw,
  onViewBids, onViewUpcoming, onViewActive, onApply, balance, kycVerified,
}) => {
  const [holdingFilter, setHoldingFilter] = React.useState<'all' | 'profit' | 'loss' | 'pending'>('all');

  const holdingRows = React.useMemo(() => {
    return [...tickets]
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
      .filter((t) => {
        if (holdingFilter === 'all') return true;
        if (holdingFilter === 'profit') return t.result === 'WIN';
        if (holdingFilter === 'loss')   return t.result === 'LOSS';
        if (holdingFilter === 'pending') return t.result === 'PENDING';
        return true;
      });
  }, [tickets, holdingFilter]);

  const confirmedAlloc = wonTickets.reduce((s, t) => s + Number(t.principal_paid || 0), 0);
  const realizedGain   = wonTickets.reduce((s, t) => s + (Number(t.payout_amount || 0) - Number(t.principal_paid || 0)), 0);
  const unrealizedPnl  = holdingsValue - confirmedAlloc;
  const ledgerRows     = [...tickets].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 20);
  const pnlColor = (v: number) => v > 0 ? 'text-[#3FE397]' : v < 0 ? 'text-[#F6465D]' : 'text-on-surface-variant';

  const activeRounds = React.useMemo(() => rounds.filter((r) => String(r.status || '').toUpperCase() === 'OPEN'), [rounds]);
  const upcomingRounds = React.useMemo(() => rounds.filter((r) => String(r.status || '').toUpperCase() === 'UPCOMING'), [rounds]);
  const featuredRound = React.useMemo(() =>
    [...activeRounds].sort((a, b) => {
      const pa = Number(a.total_lots) > 0 ? Number(a.sold_lots) / Number(a.total_lots) : 0;
      const pb = Number(b.total_lots) > 0 ? Number(b.sold_lots) / Number(b.total_lots) : 0;
      return pb - pa;
    })[0] ?? null
  , [activeRounds]);

  const committedFor = (roundId: string) =>
    tickets.filter((t) => t.round_id === roundId).reduce((s, t) => s + Number(t.principal_paid || 0), 0);

  return (
    <div className="space-y-5 bg-[#0a0a0a] rounded-2xl p-4 sm:p-6">
      {/* ── Subscription Live Banner ── */}
      {activeRounds.length > 0 && (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#111111] border border-[#3FE397]/20 w-fit">
          <span className="w-2 h-2 rounded-full bg-[#3FE397] animate-pulse shrink-0" />
          <span className="text-[11px] font-bold text-[#3FE397] uppercase tracking-wide">Subscription Live</span>
          <span className="text-[11px] text-on-surface-variant">· {activeRounds.length} offering{activeRounds.length > 1 ? 's' : ''} open</span>
        </div>
      )}

      {/* ── Featured IPO + Apply (single section) ── */}
      {featuredRound ? (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* IPO Overview card */}
          <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#111111] p-5 flex flex-col gap-4">
            {/* Header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CryptoIcon symbol={featuredRound.token_symbol} size="lg" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-[18px] font-bold text-on-surface">{featuredRound.token_name} ({featuredRound.token_symbol})</h2>
                  </div>
                  <p className="text-[11px] text-on-surface-variant mt-0.5">
                    {lotSizeOf(featuredRound)} {featuredRound.token_symbol} per lot · Lot-based token offering · <span className="text-[#3FE397] font-semibold">OPEN</span>
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-[#3FE397]/15 border border-[#3FE397]/25 px-2.5 py-1 text-[10px] font-bold text-[#3FE397]">
                Subscription Active · Details
              </span>
            </div>

            <p className="text-[12px] text-on-surface-variant leading-relaxed">
              Subscribe to {featuredRound.token_name} shares at ${formatUsd(featuredRound.lot_price)} per share.&nbsp;
              {lotSizeOf(featuredRound)} shares per lot, {Math.max(1, Math.floor(Number(featuredRound.min_lots || 1)))}–{Math.max(1, Math.floor(Number(featuredRound.max_lots || 1)))} lots per application.
              Winning lots are credited after the draw; non-winning principal is refunded.
            </p>

            {/* Subscription Progress */}
            {(() => {
              const soldPct = Number(featuredRound.total_lots) > 0
                ? Math.min(100, (Number(featuredRound.sold_lots) / Number(featuredRound.total_lots)) * 100) : 0;
              return (
                <div className="space-y-2 rounded-xl border border-white/[0.06] bg-[#0d0d0d] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-on-surface-variant">Subscription Progress</span>
                    <span className="text-[13px] font-bold text-[#F0B90B] font-mono-tabular">{soldPct.toFixed(0)}% Subscribed</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#1d1f26]">
                    <div className="h-full rounded-full bg-gradient-to-r from-[#F0B90B] to-[#3FE397] transition-all" style={{ width: `${Math.max(2, soldPct)}%` }} />
                  </div>
                  <div className="grid grid-cols-3 gap-3 pt-1 text-[11px] font-mono-tabular">
                    <div>
                      <div className="text-on-surface-variant">Total Offering</div>
                      <div className="font-semibold text-on-surface">{formatUsd(Number(featuredRound.total_lots) * lotSizeOf(featuredRound), 0)} {featuredRound.token_symbol}</div>
                    </div>
                    <div>
                      <div className="text-on-surface-variant">Min Allocation</div>
                      <div className="font-semibold text-on-surface">{Math.max(1, Math.floor(Number(featuredRound.min_lots || 1)))} Lot (${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.min_lots || 1))), 0)})</div>
                    </div>
                    <div>
                      <div className="text-on-surface-variant">Max Allocation</div>
                      <div className="font-semibold text-on-surface">{Math.max(1, Math.floor(Number(featuredRound.max_lots || 1)))} Lots (${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.max_lots || 1))), 0)})</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Key Metrics grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px] font-mono-tabular">
              {[
                { label: 'IPO Token Price', val: `1 ${featuredRound.token_symbol} = $${formatUsd(featuredRound.lot_price)}` },
                { label: 'Entry Range & Min Lot', val: `${Math.max(1, Math.floor(Number(featuredRound.min_lots||1)))}–${Math.max(1, Math.floor(Number(featuredRound.max_lots||1)))} lots` },
                { label: 'Total Issue Size', val: `$${formatUsd(Number(featuredRound.total_issue_size||0) > 0 ? Number(featuredRound.total_issue_size) : Number(featuredRound.total_lots||0) * perLotPriceOf(featuredRound), 0)}` },
                { label: 'Projected Win Payout', val: `$${formatUsd(featuredRound.projected_win_payout)}` },
              ].map(({ label, val }) => (
                <div key={label} className="rounded-xl border border-white/[0.06] bg-[#0d0d0d] px-3 py-2.5">
                  <div className="text-on-surface-variant text-[10px] uppercase tracking-wide mb-1">{label}</div>
                  <div className="font-semibold text-on-surface">{val}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Apply for IPO (right panel) */}
          <div className="lg:col-span-5 rounded-2xl border border-[#F0B90B]/20 bg-gradient-to-b from-[#1a1200] to-[#111111] p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[16px] font-bold text-on-surface">Apply for IPO</h3>
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold ${kycVerified ? 'bg-[#3FE397]/15 text-[#3FE397]' : 'bg-[#F0B90B]/15 text-[#F0B90B]'}`}>
                {kycVerified ? '✓ KYC Verified' : '⏳ KYC Pending'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.08] bg-[#111111] p-3.5 text-[11px] font-mono-tabular">
              <div>
                <div className="text-on-surface-variant uppercase tracking-wide text-[10px] mb-0.5">Your Applied</div>
                <div className="text-[16px] font-bold text-on-surface">${formatUsd(committedFor(featuredRound.id))}</div>
              </div>
              <div className="text-right">
                <div className="text-on-surface-variant uppercase tracking-wide text-[10px] mb-0.5">Max Limit</div>
                <div className="text-[16px] font-bold text-[#F0B90B]">${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.max_lots||1))))}</div>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-on-surface-variant font-medium">Amount to Invest (USDT)</span>
                <span className="text-on-surface-variant font-mono-tabular">Avail: ${formatUsd(balance)}</span>
              </div>
              <div className="rounded-xl border border-white/[0.1] bg-[#0a0a0a] px-4 py-3 flex items-center justify-between">
                <span className="text-[20px] font-bold text-on-surface font-mono-tabular">0.00</span>
                <button
                  type="button"
                  onClick={() => onApply(featuredRound)}
                  className="rounded-lg bg-[#F0B90B]/15 border border-[#F0B90B]/30 px-3 py-1 text-[11px] font-bold text-[#F0B90B] hover:bg-[#F0B90B]/25 transition-colors"
                >
                  MAX
                </button>
              </div>
              <div className="text-[11px] text-on-surface-variant">
                Share price ${formatUsd(featuredRound.lot_price)} · {lotSizeOf(featuredRound)} shares/lot · Min lot ${formatUsd(perLotPriceOf(featuredRound) * Math.max(1, Math.floor(Number(featuredRound.min_lots||1))))} · Fee ${formatUsd(Number(featuredRound.network_fee||0))}/lot
              </div>
            </div>

            <button
              type="button"
              onClick={() => onApply(featuredRound)}
              disabled={!kycVerified}
              className="w-full h-12 rounded-xl bg-gradient-to-b from-[#FFD87F] to-[#F0B90B] text-[#1a1200] text-[14px] font-bold disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.99] transition-all shadow-[0_8px_20px_-8px_rgba(240,185,11,0.5)]"
            >
              Apply with USDT
            </button>

            <div className="flex items-start gap-2 text-[11px] text-on-surface-variant">
              <span className="shrink-0 mt-0.5 text-[#F0B90B]">ℹ</span>
              Enter at least ${formatUsd(perLotPriceOf(featuredRound))} for 1 lot.
            </div>

            {/* Other active rounds if more than 1 */}
            {activeRounds.length > 1 && (
              <div className="space-y-2 border-t border-white/[0.08] pt-4">
                <div className="text-[11px] text-on-surface-variant font-semibold uppercase tracking-wide">Other Open Offerings</div>
                {activeRounds.filter(r => r.id !== featuredRound.id).slice(0, 3).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onApply(r)}
                    className="w-full flex items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0d0d0d] px-3.5 py-2.5 hover:border-[#F0B90B]/30 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CryptoIcon symbol={r.token_symbol} size="sm" />
                      <div className="text-left min-w-0">
                        <div className="text-[13px] font-semibold text-on-surface truncate">{r.token_name}</div>
                        <div className="text-[10px] text-on-surface-variant">${formatUsd(perLotPriceOf(r))} / lot</div>
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-[#F0B90B]">Apply →</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : (
        <section className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-[#111111] p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#1d1f26] border border-white/[0.08] px-3 py-1 text-[10px] font-bold text-on-surface-variant">
                No Live Offering
              </span>
              <h2 className="mt-3 text-[18px] font-bold text-on-surface">Check the next IPO before it opens</h2>
              <p className="mt-1 text-[12px] text-on-surface-variant">Live subscriptions appear here as soon as a round opens.</p>
            </div>
            <button type="button" onClick={onViewUpcoming}
              className="shrink-0 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#F0B90B] px-5 text-[13px] font-bold text-[#1a1200] hover:brightness-105 active:scale-[0.99] transition-all">
              Browse Upcoming IPOs
            </button>
          </div>
        </section>
      )}

      {/* ── 2-column section: Holdings + Draw/Cashflow ── */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Holdings & P&L */}
        <div className="lg:col-span-7 rounded-2xl border border-white/[0.08] bg-[#111111] p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-bold text-on-surface">My IPO Shares &amp; Profit / Loss</h2>
              <p className="text-[12px] text-on-surface-variant mt-0.5">Allocations, draw status and realized gains in one view.</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all','profit','loss','pending'] as const).map((f) => (
                <button key={f} type="button" onClick={() => setHoldingFilter(f)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                    holdingFilter === f ? 'bg-[#F0B90B] text-[#1a1200]' : 'bg-[#1d1f26] border border-white/[0.08] text-on-surface-variant hover:text-on-surface'
                  }`}>
                  {f === 'all' ? 'All' : f === 'profit' ? 'Won' : f === 'loss' ? 'Not Won' : 'Draw Pending'}
                </button>
              ))}
            </div>
          </div>

          {holdingRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0a0a0a] px-6 py-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F0B90B]/10 text-[#F0B90B]">
                <Trophy className="h-5 w-5" />
              </div>
              <p className="mt-3 text-[13px] font-semibold text-on-surface">
                {tickets.length === 0 ? 'No IPO subscriptions yet' : 'No entries match this filter'}
              </p>
              <p className="mt-1 text-[12px] text-on-surface-variant">
                {tickets.length === 0
                  ? 'Subscribe to a live offering to see your shares, draw status and P&L here.'
                  : 'Try another filter.'}
              </p>
              {tickets.length === 0 && (
                <button type="button" onClick={onViewActive}
                  className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[#F0B90B] px-5 text-[13px] font-bold text-[#1a1200] hover:brightness-105 transition-all">
                  Browse Live Offerings
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {holdingRows.map((t) => {
                const r = roundById.get(t.round_id);
                const isWin = t.result === 'WIN'; const isLoss = t.result === 'LOSS';
                const paid = Number(t.principal_paid || 0) + Number(t.fee_paid || 0);
                const payout = Number(t.payout_amount || 0);
                const pnlAmt = isWin ? payout - paid : isLoss ? (payout || Number(t.principal_paid||0)) - paid : 0;
                const pnlPct = paid > 0 && (isWin || isLoss) ? (pnlAmt / paid) * 100 : null;
                const sym = t.token_symbol || r?.token_symbol || '?';
                const drawDate = r?.draw_date || t.draw_date || '';
                return (
                  <div key={t.id} className={`rounded-xl border bg-[#0d0d0d] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#111111] transition-colors ${isWin ? 'border-[#3FE397]/20' : isLoss ? 'border-[#F6465D]/20' : 'border-[#F0B90B]/15'}`}>
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <CryptoIcon symbol={sym} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[13px] font-bold text-on-surface truncate">{t.token_name || r?.token_name || sym}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[#1d1f26] text-on-surface-variant text-[10px] font-semibold">{sym}</span>
                          {isWin && <span className="px-2 py-0.5 rounded-full bg-[#3FE397]/15 text-[#3FE397] text-[10px] font-bold">✓ Allotted</span>}
                          {isLoss && <span className="px-2 py-0.5 rounded-full bg-[#F6465D]/15 text-[#F6465D] text-[10px] font-bold">✗ Refunded</span>}
                          {!isWin && !isLoss && (
                            <span className="px-2 py-0.5 rounded-full bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B] animate-pulse" />
                              Draw: {formatShortDate(drawDate)}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-on-surface-variant mt-0.5">
                          {t.lots_count} lot{Number(t.lots_count)>1?'s':''} · Paid ${formatUsd(paid)}
                          {isLoss && payout > 0 && ` · Refunded $${formatUsd(payout)}`}
                          {!isWin && !isLoss && daysUntilDraw !== null && r?.id === t.round_id && ` · In ${daysUntilDraw}d`}
                        </div>
                      </div>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      {(isWin || isLoss) && pnlPct !== null ? (
                        <>
                          <div className={`text-[13px] font-bold font-mono-tabular ${pnlColor(pnlAmt)}`}>{pnlAmt >= 0 ? '+' : ''}{formatUsd(pnlAmt)} ({pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(1)}%)</div>
                          <div className="text-[11px] text-on-surface-variant">{isWin ? `Value: $${formatUsd(payout)}` : `Refund: $${formatUsd(payout || Number(t.principal_paid||0))}`}</div>
                        </>
                      ) : (
                        <>
                          <div className="text-[13px] font-bold font-mono-tabular text-[#F0B90B]">${formatUsd(Number(t.principal_paid||0))} Locked</div>
                          <div className="text-[11px] text-on-surface-variant">Awaiting Draw</div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Draw + Allotments + Cashflow */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          {/* Next Draw */}
          <div className="relative overflow-hidden rounded-2xl border border-[#F0B90B]/20 bg-gradient-to-br from-[#1a1200] to-[#111111] p-5">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#F0B90B]/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wide text-[#F0B90B]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B] animate-pulse" />
              Next Draw
            </span>
            {nextPendingRound ? (
              <>
                <div className="mt-3 flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <CryptoIcon symbol={nextPendingRound.token_symbol} size="md" />
                    <div className="min-w-0">
                      <div className="text-[14px] font-bold text-on-surface truncate">{nextPendingRound.token_name}</div>
                      <div className="text-[11px] text-on-surface-variant">{nextPending!.lots_count} lot{Number(nextPending!.lots_count)>1?'s':''} applied</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[18px] font-bold font-mono-tabular text-on-surface">${formatUsd(Number(nextPending!.principal_paid||0))}</div>
                    <div className="text-[10px] text-on-surface-variant">committed</div>
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#111111]/80 px-3.5 py-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Calendar className="w-4 h-4 text-[#F0B90B] shrink-0" />
                    <div>
                      <div className="text-[10px] text-on-surface-variant uppercase tracking-wide">Draw date</div>
                      <div className="text-[13px] font-semibold text-on-surface">{formatShortDate(nextPendingRound.draw_date)}</div>
                    </div>
                  </div>
                  {daysUntilDraw !== null && (
                    <span className="shrink-0 rounded-lg bg-[#F0B90B]/15 px-2.5 py-1 text-[11px] font-bold text-[#F0B90B] font-mono-tabular">
                      {daysUntilDraw === 0 ? 'Today' : `In ${daysUntilDraw}d`}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="mt-3 rounded-xl border border-dashed border-white/[0.1] bg-[#0a0a0a]/80 px-4 py-6 text-center">
                <p className="text-[13px] font-semibold text-on-surface">No pending draws</p>
                <p className="mt-1 text-[12px] text-on-surface-variant">Your applied lots settle here after the draw.</p>
                <button type="button" onClick={onViewUpcoming} className="mt-2 text-[11px] font-semibold text-[#F0B90B] hover:underline">View upcoming IPOs →</button>
              </div>
            )}
          </div>

          {/* Allotments & Refunds */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111111] p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-on-surface">Allotments &amp; Refunds</h2>
              <span className="px-2.5 py-1 rounded-full bg-[#3FE397]/10 border border-[#3FE397]/20 text-[#3FE397] text-[10px] font-bold">Live Sync</span>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0d0d] border border-white/[0.06] px-3.5 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#3FE397]/15 text-[#3FE397] shrink-0"><Trophy className="w-4 h-4" /></span>
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-on-surface">Allocated Shares Won</div>
                  <div className="text-[11px] text-on-surface-variant truncate">{wonTickets.length > 0 ? wonTickets.map(t => `${t.token_symbol} (${t.lots_count} lot${Number(t.lots_count)>1?'s':''})`).join(' · ') : 'No allotments yet'}</div>
                </div>
              </div>
              <span className="text-[14px] font-bold text-[#3FE397] shrink-0">{wonTickets.length}</span>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0d0d0d] border border-white/[0.06] px-3.5 py-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1d1f26] text-[#F0B90B] shrink-0"><Undo2 className="w-4 h-4" /></span>
                <div className="min-w-0">
                  <div className="text-[12px] font-bold text-on-surface">Auto-Refund Credited</div>
                  <div className="text-[11px] text-on-surface-variant truncate">{lostTickets.length > 0 ? lostTickets.map(t => `${t.token_symbol} · ${formatShortDate(roundById.get(t.round_id)?.draw_date||'')}`).join(' · ') : 'No refunds yet'}</div>
                </div>
              </div>
              <span className={`text-[14px] font-bold shrink-0 ${totalRefunded > 0 ? 'text-[#F0B90B]' : 'text-on-surface-variant'}`}>{totalRefunded > 0 ? `+$${formatUsd(totalRefunded)}` : '—'}</span>
            </div>
          </div>

          {/* Financial Cashflow */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#111111] p-5 flex flex-col gap-3">
            <h2 className="text-[14px] font-bold text-on-surface">Financial Cashflow</h2>
            <div className="space-y-2 text-[12px]">
              {[
                { label: 'Total Applied Across IPOs', val: `$${formatUsd(totalInvested)}`, cls: 'text-on-surface' },
                { label: 'Confirmed Share Allocations', val: `$${formatUsd(confirmedAlloc)}`, cls: 'text-on-surface' },
                { label: 'Refunded (Unallocated Lots)', val: totalRefunded > 0 ? `+$${formatUsd(totalRefunded)}` : '—', cls: totalRefunded > 0 ? 'text-[#F0B90B]' : 'text-on-surface-variant' },
                { label: 'Locked in Pending Draw', val: totalLocked > 0 ? `$${formatUsd(totalLocked)}` : '—', cls: 'text-on-surface' },
                { label: 'Realized Gains (Won IPOs)', val: realizedGain !== 0 ? `${realizedGain>0?'+':''}$${formatUsd(realizedGain)}` : '—', cls: pnlColor(realizedGain) },
                { label: 'Unrealized P&L (Open Lots)', val: unrealizedPnl !== 0 ? `${unrealizedPnl>0?'+':''}$${formatUsd(unrealizedPnl)}` : '—', cls: pnlColor(unrealizedPnl) },
              ].map(({ label, val, cls }) => (
                <div key={label} className="flex items-center justify-between gap-2">
                  <span className="text-on-surface-variant">{label}</span>
                  <span className={`font-medium font-mono-tabular ${cls}`}>{val} USDT</span>
                </div>
              ))}
              <div className="mt-1 flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0d0d0d] px-3.5 py-3">
                <span className="text-[13px] font-bold text-on-surface">Total Net P/L</span>
                <span className={`text-[18px] font-bold font-mono-tabular ${pnlColor(netPnl)}`}>{netPnl >= 0 ? '+' : ''}{formatUsd(netPnl)}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Upcoming launches ── */}
      {upcomingRounds.length > 0 && (
        <section className="rounded-2xl border border-white/[0.08] bg-[#111111] p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-[16px] font-bold text-on-surface">Coming Soon</h2>
              <p className="text-[12px] text-on-surface-variant mt-0.5">Verified offerings preparing to launch.</p>
            </div>
            <button type="button" onClick={onViewUpcoming} className="text-[11px] font-semibold text-[#F0B90B] hover:underline shrink-0">View all →</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {upcomingRounds.slice(0, 3).map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#0d0d0d] px-3.5 py-3">
                <CryptoIcon symbol={r.token_symbol} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-bold text-on-surface truncate">{r.token_name}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[#1d1f26] text-[#F0B90B] text-[10px] font-bold shrink-0">{r.token_symbol}</span>
                  </div>
                  <div className="text-[11px] text-on-surface-variant mt-0.5">Draw {formatShortDate(r.draw_date)} · ${formatUsd(perLotPriceOf(r))} / lot</div>
                </div>
                <span className="shrink-0 rounded-full bg-[#F0B90B]/15 px-2 py-0.5 text-[10px] font-bold text-[#F0B90B]">Soon</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Ledger ── */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#111111] p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-[16px] font-bold text-on-surface">IPO Buy, Allocation &amp; Refund History</h2>
            <p className="text-[12px] text-on-surface-variant mt-0.5">Complete financial activity log for all IPO subscriptions and refunds.</p>
          </div>
          <button type="button" onClick={onViewBids} className="text-[11px] font-semibold text-[#F0B90B] hover:underline shrink-0">View all bids →</button>
        </div>
        <div className="overflow-x-auto rounded-xl border border-white/[0.06] bg-[#0a0a0a]">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#111111] text-[10px] uppercase tracking-wider text-on-surface-variant">
                {['Date','Type','IPO Share','Lots / Qty','Lot Price','Total (USDT)','P&L / Status'].map((h, i) => (
                  <th key={h} className={`px-4 py-3 font-semibold ${i === 6 ? 'text-right' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-[12px]">
              {ledgerRows.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-on-surface-variant">No IPO activity yet.</td></tr>
              ) : ledgerRows.map((t) => {
                const r = roundById.get(t.round_id);
                const isWin = t.result === 'WIN'; const isLoss = t.result === 'LOSS';
                const paid = Number(t.principal_paid || 0) + Number(t.fee_paid || 0);
                const payout = Number(t.payout_amount || 0);
                const pnlAmt = isWin ? payout - paid : 0;
                const sym = t.token_symbol || r?.token_symbol || '?';
                return (
                  <tr key={t.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-3.5 text-on-surface-variant whitespace-nowrap">{formatShortDate(t.created_at)}</td>
                    <td className="px-4 py-3.5">
                      {isLoss ? <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold">Refund</span>
                      : isWin ? <span className="px-2 py-0.5 rounded bg-[#3FE397]/15 text-[#3FE397] text-[10px] font-bold">Allotted</span>
                      : <span className="px-2 py-0.5 rounded bg-[#F0B90B]/15 text-[#F0B90B] text-[10px] font-bold">Buy (IPO)</span>}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-on-surface">{t.token_name || r?.token_name || sym} ({sym})</td>
                    <td className="px-4 py-3.5 font-mono-tabular text-on-surface whitespace-nowrap">{t.lots_count} Lot{Number(t.lots_count)>1?'s':''} ({Number(t.lots_count) * Number(t.tokens_per_lot||0)} {sym})</td>
                    <td className="px-4 py-3.5 font-mono-tabular text-on-surface whitespace-nowrap">${formatUsd(r?.lot_price || 0)}</td>
                    <td className="px-4 py-3.5 font-mono-tabular whitespace-nowrap">
                      {isLoss ? <span className="text-[#F0B90B] font-medium">+${formatUsd(payout || Number(t.principal_paid||0))}</span>
                      : <span className="text-on-surface">${formatUsd(paid)}</span>}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular whitespace-nowrap">
                      {isWin ? <span className={`font-semibold ${pnlColor(pnlAmt)}`}>{pnlAmt>=0?'+':''}{formatUsd(pnlAmt)} P&amp;L</span>
                      : isLoss ? <span className="text-[#3FE397] font-medium">Credited</span>
                      : <span className="text-[#F0B90B] font-medium">Draw {formatShortDate(r?.draw_date||'')}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

'''

result = src[:start_idx] + new_component + src[end_idx:]

with open(r'd:\Nepefy\src\components\PresaleView.tsx', 'w', encoding='utf-8') as f:
    f.write(result)

print('Done replacing IpoDashboard')
