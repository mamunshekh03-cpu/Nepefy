import React, { useState } from 'react';
import { MessageSquare, Plus, Search, ShieldCheck } from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd, getPriceDecimals } from '../../lib/api';
import { CryptoIcon } from '../CryptoIcon';
import type { MarketPair, P2POffer, P2POrder, SpotTrade } from '../../types';
import type { AdminCoinHolding, AdminOverviewData, RunActionFn, SpotStats } from './adminTypes';

/** Currency prefix for P2P fiat prices (BDT merchants price in Tk). */
const fiatPrefix = (cur?: string | null) => {
  const code = String(cur || 'USD').toUpperCase();
  return code === 'BDT' ? 'Tk ' : `${code} `;
};

interface AdminP2PTabProps {
  data: AdminOverviewData;
  p2pSubTab: 'ORDERS' | 'OFFERS';
  setP2pSubTab: (v: 'ORDERS' | 'OFFERS') => void;
  p2pOrderFilter: 'ALL' | 'DISPUTED' | 'ESCROW_LOCKED' | 'PAID' | 'COMPLETED';
  setP2pOrderFilter: (v: 'ALL' | 'DISPUTED' | 'ESCROW_LOCKED' | 'PAID' | 'COMPLETED') => void;
  filteredP2pOrders: P2POrder[];
  openAdminOrderChat: (ord: P2POrder) => void;
  runAction: RunActionFn;
}

export const AdminP2PTab: React.FC<AdminP2PTabProps> = ({
  data,
  p2pSubTab,
  setP2pSubTab,
  p2pOrderFilter,
  setP2pOrderFilter,
  filteredP2pOrders,
  openAdminOrderChat,
  runAction,
}) => {
  const disputedCount = data.p2pOrders.filter((o) => o.status === 'DISPUTED').length;
  const activeEscrowUsd = data.p2pOrders
    .filter((o) => o.status === 'ESCROW_LOCKED' || o.status === 'PAID' || o.status === 'DISPUTED')
    .reduce((s, o) => s + Number(o.amount_vusd || 0), 0);
  const activeOffersCount = data.p2pOffers.filter((o) => o.status === 'ACTIVE').length;

  // Marketplace offers: search + side/status filters
  const [offersQuery, setOffersQuery] = useState('');
  const [offersSide, setOffersSide] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [offersStatus, setOffersStatus] = useState<'ALL' | 'ACTIVE' | 'CLOSED'>('ALL');
  const filteredOffers = data.p2pOffers.filter((off) => {
    if (offersSide !== 'ALL' && off.side !== offersSide) return false;
    if (offersStatus !== 'ALL' && String(off.status || '').toUpperCase() !== offersStatus) return false;
    const q = offersQuery.trim().toLowerCase();
    if (!q) return true;
    return `${off.id} ${off.creator_name || ''} ${off.creator_email || ''} ${off.payment_method || ''}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="space-y-5">
      {/* Hairline P2P Metrics Strip */}
      <div className="border border-[#16181f] rounded-xl bg-[#000000] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-[#030304]">
        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Total P2P Orders</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#f4f5f7]">{data.p2pOrders.length}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Disputed Escrow</div>
          <div className={`mt-1 text-xl font-bold font-mono-tabular ${disputedCount > 0 ? 'text-[#ff3b3b]' : 'text-[#10b981]'}`}>
            {disputedCount}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Active Escrow Volume</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#f4f5f7]">${formatUsd(activeEscrowUsd)}</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Active Merchant Offers</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#ffb732]">
            {activeOffersCount} / {data.p2pOffers.length}
          </div>
        </div>
      </div>

      {/* Unified P2P Table Card */}
      <div className="border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
            <button
              type="button"
              onClick={() => setP2pSubTab('ORDERS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                p2pSubTab === 'ORDERS' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
              }`}
            >
              Escrow Orders &amp; Disputes ({data.p2pOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setP2pSubTab('OFFERS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                p2pSubTab === 'OFFERS' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
              }`}
            >
              Marketplace Offers ({data.p2pOffers.length})
            </button>
          </div>

          {p2pSubTab === 'ORDERS' && (
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#030304] rounded-lg">
              {(['ALL', 'DISPUTED', 'ESCROW_LOCKED', 'PAID', 'COMPLETED'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setP2pOrderFilter(f)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    p2pOrderFilter === f ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                  }`}
                >
                  {f === 'ALL' ? 'All' : f.replace('_', ' ')}
                </button>
              ))}
            </div>
          )}

          {p2pSubTab === 'OFFERS' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-lg border border-[#16181f] bg-[#030304] px-2.5 h-8">
                <Search className="w-3.5 h-3.5 text-[#a1a5b4] shrink-0" />
                <input
                  type="text"
                  value={offersQuery}
                  onChange={(e) => setOffersQuery(e.target.value)}
                  placeholder="Search offer ID / merchant..."
                  aria-label="Search marketplace offers"
                  className="w-44 bg-transparent text-xs text-[#f4f5f7] placeholder-[#a1a5b4] focus:outline-none"
                />
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
                {(['ALL', 'BUY', 'SELL'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setOffersSide(s)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      offersSide === s ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                    }`}
                  >
                    {s === 'ALL' ? 'All Sides' : s}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
                {(['ALL', 'ACTIVE', 'CLOSED'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setOffersStatus(s)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      offersStatus === s ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                    }`}
                  >
                    {s === 'ALL' ? 'All Status' : s.charAt(0) + s.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Mobile: P2P cards (< md) */}
        {p2pSubTab === 'ORDERS' ? (
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredP2pOrders.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">No P2P orders match this filter.</div>
            ) : (
              filteredP2pOrders.map((ord) => (
                <div key={ord.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-[#f4f5f7] font-mono-tabular truncate">{ord.id}</div>
                      <div className="text-xs text-[#a1a5b4] truncate">{ord.payment_method}</div>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-semibold ${
                        ord.status === 'DISPUTED'
                          ? 'text-[#ff3b3b]'
                          : ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER'
                          ? 'text-[#10b981]'
                          : 'text-[#ffb732]'
                      }`}
                    >
                      {ord.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-[#a1a5b4]">Buyer</div>
                      <div className="font-medium text-[#f4f5f7] truncate">{ord.buyer_name}</div>
                      <div className="text-[#a1a5b4] font-mono-tabular truncate">{ord.buyer_email}</div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[#a1a5b4]">Seller (Escrow)</div>
                      <div className="font-medium text-[#f4f5f7] truncate">{ord.seller_name}</div>
                      <div className="text-[#a1a5b4] font-mono-tabular truncate">{ord.seller_email}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Amount</span>
                      <span className="font-mono-tabular font-semibold text-[#f4f5f7]">${formatUsd(ord.amount_vusd)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Fee</span>
                      <span className="font-mono-tabular text-[#a1a5b4]">${formatUsd(ord.fee_usd ?? 0)}</span>
                    </div>
                  </div>

                  {ord.dispute_reason && <div className="text-xs text-[#f4f5f7]">Dispute: {ord.dispute_reason}</div>}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openAdminOrderChat(ord)}
                      className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 border border-[#16181f] bg-[#030304] text-[#f4f5f7] rounded-lg text-xs font-medium whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Chat</span>
                    </button>
                    {ord.status === 'DISPUTED' ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              await apiFetch(`/api/admin/p2p/orders/${ord.id}/resolve`, {
                                method: 'POST',
                                body: JSON.stringify({ winner: 'BUYER', note: 'Payment verified by Admin' }),
                              });
                              return `Resolved ${ord.id} in favor of Buyer (${ord.buyer_name}). Seller account frozen.`;
                            })
                          }
                          className="inline-flex items-center justify-center min-h-[44px] px-4 bg-[#10b981] text-white rounded-lg text-xs font-medium whitespace-nowrap"
                        >
                          Award Buyer
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              await apiFetch(`/api/admin/p2p/orders/${ord.id}/resolve`, {
                                method: 'POST',
                                body: JSON.stringify({ winner: 'SELLER', note: 'Escrow refunded to Seller' }),
                              });
                              return `Resolved ${ord.id} in favor of Seller (${ord.seller_name}).`;
                            })
                          }
                          className="inline-flex items-center justify-center min-h-[44px] px-4 border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b] rounded-lg text-xs font-medium whitespace-nowrap"
                        >
                          Refund Seller
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-[#a1a5b4]">{ord.admin_resolution_note || '—'}</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredOffers.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">No marketplace offers match this filter.</div>
            ) : (
              filteredOffers.map((off) => (
                <div key={off.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-[#f4f5f7] font-mono-tabular truncate">{off.id}</div>
                      <div className="text-[10px] text-[#a1a5b4]">{formatDateTime(off.created_at)}</div>
                    </div>
                    <span
                      className={`shrink-0 text-xs font-semibold ${off.status === 'ACTIVE' ? 'text-[#10b981]' : 'text-[#a1a5b4]'}`}
                    >
                      {off.status}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-xs font-bold text-[#ffb732]">
                      {(off.creator_name || 'U').charAt(0).toUpperCase()}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#000000] ${
                          off.creator_online ? 'bg-[#10b981]' : 'bg-[#0a0b0e]'
                        }`}
                        title={off.creator_online ? 'Online' : 'Offline'}
                      />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 text-xs">
                        <span className="truncate font-medium text-[#f4f5f7]">{off.creator_name}</span>
                        {off.creator_kyc_status === 'VERIFIED' && (
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#ffb732]" />
                        )}
                      </div>
                      <div className="truncate text-[10px] font-mono-tabular text-[#a1a5b4]">{off.creator_email}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Side</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          off.side === 'BUY' ? 'bg-[#10b981]/15 text-[#10b981]' : 'bg-[#ff3b3b]/15 text-[#ff6b6b]'
                        }`}
                      >
                        {off.side}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Method</span>
                      <span className="truncate text-[#f4f5f7]">{off.payment_method}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Available</span>
                      <span className="font-mono-tabular text-[#f4f5f7]">
                        ${formatUsd(off.creator_main_balance || 0)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Min Limit</span>
                      <span className="font-mono-tabular text-[#f4f5f7]">${formatUsd(off.min_limit)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Rate</span>
                      <span className="font-mono-tabular text-[#ffb732]">
                        {fiatPrefix(off.fiat_currency)}
                        {off.rate_usd.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Window</span>
                      <span className="font-mono-tabular text-[#f4f5f7]">{Number(off.payment_window_min || 15)} min</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Orders</span>
                      <span className="font-mono-tabular text-[#f4f5f7]">{Number(off.creator_orders_count || 0)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#a1a5b4]">Disputed</span>
                      <span className="font-mono-tabular text-[#f4f5f7]">{Number(off.creator_disputed_count || 0)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      runAction(async () => {
                        const next = off.status === 'ACTIVE' ? 'CLOSED' : 'ACTIVE';
                        await apiFetch(`/api/admin/p2p/offers/${off.id}/status`, {
                          method: 'POST',
                          body: JSON.stringify({ status: next }),
                        });
                        return `P2P offer ${off.id} set to ${next}.`;
                      })
                    }
                    className="inline-flex items-center justify-center min-h-[44px] px-4 border border-[#16181f] bg-[#030304] text-[#f4f5f7] rounded-lg text-xs font-medium whitespace-nowrap"
                  >
                    {off.status === 'ACTIVE' ? 'Close Offer' : 'Reopen Offer'}
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        <div className="overview-table-scroll hidden md:block overflow-x-auto">
          {p2pSubTab === 'ORDERS' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-3 px-4">Order ID</th>
                  <th className="py-3 px-4">Buyer</th>
                  <th className="py-3 px-4">Seller (Escrow)</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status / Dispute Reason</th>
                  <th className="py-3 px-4 text-right">Arbitration</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredP2pOrders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No P2P orders match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredP2pOrders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-[#030304]/60">
                      <td className="py-3 px-4 font-mono-tabular">
                        <div className="font-medium text-[#f4f5f7]">{ord.id}</div>
                        <div className="text-[#a1a5b4]">{ord.payment_method}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#f4f5f7]">{ord.buyer_name}</div>
                        <div className="text-[#a1a5b4] font-mono-tabular">{ord.buyer_email}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#f4f5f7]">{ord.seller_name}</div>
                        <div className="text-[#a1a5b4] font-mono-tabular">{ord.seller_email}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular">
                        <div className="font-semibold text-[#f4f5f7]">${formatUsd(ord.amount_vusd)}</div>
                        <div className="text-[#a1a5b4]">Fee ${formatUsd(ord.fee_usd ?? 0)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`font-semibold ${
                            ord.status === 'DISPUTED'
                              ? 'text-[#ff3b3b]'
                              : ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER'
                              ? 'text-[#10b981]'
                              : 'text-[#ffb732]'
                          }`}
                        >
                          {ord.status}
                        </span>
                        {ord.dispute_reason && <div className="text-[#f4f5f7] mt-0.5">{ord.dispute_reason}</div>}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openAdminOrderChat(ord)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] rounded-lg font-medium whitespace-nowrap"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Chat</span>
                          </button>
                          {ord.status === 'DISPUTED' ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(async () => {
                                    await apiFetch(`/api/admin/p2p/orders/${ord.id}/resolve`, {
                                      method: 'POST',
                                      body: JSON.stringify({ winner: 'BUYER', note: 'Payment verified by Admin' }),
                                    });
                                    return `Resolved ${ord.id} in favor of Buyer (${ord.buyer_name}). Seller account frozen.`;
                                  })
                                }
                                className="px-3 py-1.5 bg-[#10b981] hover:bg-[#10b981] text-white rounded-lg font-medium whitespace-nowrap"
                              >
                                Award Buyer
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  runAction(async () => {
                                    await apiFetch(`/api/admin/p2p/orders/${ord.id}/resolve`, {
                                      method: 'POST',
                                      body: JSON.stringify({ winner: 'SELLER', note: 'Escrow refunded to Seller' }),
                                    });
                                    return `Resolved ${ord.id} in favor of Seller (${ord.seller_name}).`;
                                  })
                                }
                                className="px-3 py-1.5 border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 hover:bg-[#ff3b3b]/20 text-[#ff3b3b] rounded-lg font-medium whitespace-nowrap"
                              >
                                Refund Seller
                              </button>
                            </>
                          ) : (
                            <span className="text-[#a1a5b4]">{ord.admin_resolution_note || '—'}</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-3 px-4">Offer</th>
                  <th className="py-3 px-4">Merchant</th>
                  <th className="py-3 px-4">Side</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Available</th>
                  <th className="py-3 px-4 text-right">Min</th>
                  <th className="py-3 px-4 text-right">Rate</th>
                  <th className="py-3 px-4 text-right">Window</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Moderation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredOffers.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No marketplace offers match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredOffers.map((off) => (
                    <tr key={off.id} className="hover:bg-[#030304]/60">
                      <td className="py-3 px-4 font-mono-tabular">
                        <div className="font-medium text-[#f4f5f7]">{off.id}</div>
                        <div className="text-[#a1a5b4]">{formatDateTime(off.created_at)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#16181f] bg-[#030304] text-[10px] font-bold text-[#ffb732]">
                            {(off.creator_name || 'U').charAt(0).toUpperCase()}
                            <span
                              className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full ring-2 ring-[#000000] ${
                                off.creator_online ? 'bg-[#10b981]' : 'bg-[#0a0b0e]'
                              }`}
                              title={off.creator_online ? 'Online' : 'Offline'}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 font-medium text-[#f4f5f7]">
                              <span className="truncate">{off.creator_name}</span>
                              {off.creator_kyc_status === 'VERIFIED' && (
                                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#ffb732]" aria-label="KYC verified" />
                              )}
                            </div>
                            <div className="truncate font-mono-tabular text-[#a1a5b4]">{off.creator_email}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            off.side === 'BUY' ? 'bg-[#10b981]/15 text-[#10b981]' : 'bg-[#ff3b3b]/15 text-[#ff6b6b]'
                          }`}
                        >
                          {off.side}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[#f4f5f7]">{off.payment_method}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                        ${formatUsd(off.creator_main_balance || 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                        ${formatUsd(off.min_limit)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-[#ffb732]">
                        {fiatPrefix(off.fiat_currency)}
                        {off.rate_usd.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                        {Number(off.payment_window_min || 15)} min
                      </td>
                      <td className="py-3 px-4 font-medium">
                        <span className={off.status === 'ACTIVE' ? 'text-[#10b981]' : 'text-[#a1a5b4]'}>
                          {off.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            runAction(async () => {
                              const next = off.status === 'ACTIVE' ? 'CLOSED' : 'ACTIVE';
                              await apiFetch(`/api/admin/p2p/offers/${off.id}/status`, {
                                method: 'POST',
                                body: JSON.stringify({ status: next }),
                              });
                              return `P2P offer ${off.id} set to ${next}.`;
                            })
                          }
                          className="px-3 py-1.5 border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] rounded-lg font-medium whitespace-nowrap"
                        >
                          {off.status === 'ACTIVE' ? 'Close Offer' : 'Reopen Offer'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

interface AdminSpotTabProps {
  data: AdminOverviewData;
  spotStats: SpotStats;
  displayMarkets: MarketPair[];
  filteredMarkets: MarketPair[];
  filteredTrades: SpotTrade[];
  filteredHoldings: AdminCoinHolding[];
  spotSubTab: 'MARKETS' | 'TRADES' | 'HOLDINGS';
  setSpotSubTab: (v: 'MARKETS' | 'TRADES' | 'HOLDINGS') => void;
  marketSearch: string;
  setMarketSearch: (v: string) => void;
  holdingSearch: string;
  setHoldingSearch: (v: string) => void;
  newCoinSymbol: string;
  setNewCoinSymbol: (v: string) => void;
  newCoinName: string;
  setNewCoinName: (v: string) => void;
  addingCoin: boolean;
  setAddingCoin: (b: boolean) => void;
  tradeViewFilter: 'ALL' | 'TAKER' | 'MAKER' | 'LIQUIDATED' | 'OPEN';
  setTradeViewFilter: (v: 'ALL' | 'TAKER' | 'MAKER' | 'LIQUIDATED' | 'OPEN') => void;
  tradeSearch: string;
  setTradeSearch: (v: string) => void;
  marketPriceMap: Map<string, number>;
  computeLiveTradePnl: (t: SpotTrade) => number;
  runAction: RunActionFn;
}

export const AdminSpotTab: React.FC<AdminSpotTabProps> = ({
  data,
  spotStats,
  displayMarkets,
  filteredMarkets,
  filteredTrades,
  filteredHoldings,
  spotSubTab,
  setSpotSubTab,
  marketSearch,
  setMarketSearch,
  holdingSearch,
  setHoldingSearch,
  newCoinSymbol,
  setNewCoinSymbol,
  newCoinName,
  setNewCoinName,
  addingCoin,
  setAddingCoin,
  tradeViewFilter,
  setTradeViewFilter,
  tradeSearch,
  setTradeSearch,
  marketPriceMap,
  computeLiveTradePnl,
  runAction,
}) => {
  return (
    <div className="space-y-5">
      {/* Hairline Spot Trading Summary Strip */}
      <div className="border border-[#16181f] rounded-xl bg-[#000000] grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#030304]">
        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Trading Volume &amp; Exposure</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#f4f5f7]">
            ${formatUsd(data.projectSummary?.spot.totalVolumeUsd ?? spotStats.totalVolumeUsd)}
          </div>
          <div className="mt-1 text-xs text-[#a1a5b4] font-mono-tabular">
            Open ${formatUsd(spotStats.openExposureUsd)} ({spotStats.openPositionCount} pos · {spotStats.openLimitCount} limit)
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Taker &amp; Maker Fee Revenue</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#10b981]">
            +${formatUsd(data.projectSummary?.spot.totalFeeUsd ?? spotStats.totalFeeUsd)}
          </div>
          <div className="mt-1 text-xs text-[#a1a5b4] font-mono-tabular">
            Taker ${formatUsd(data.projectSummary?.spot.takerFeeUsd ?? spotStats.takerFeeUsd)} · Maker $
            {formatUsd(data.projectSummary?.spot.makerFeeUsd ?? spotStats.makerFeeUsd)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Liquidation Revenue</div>
          <div className="mt-1 text-xl font-bold font-mono-tabular text-[#10b981]">
            +${formatUsd(data.projectSummary?.spot.liquidationUsd ?? spotStats.liquidationUsd)}
          </div>
          <div className="mt-1 text-xs text-[#a1a5b4] font-mono-tabular">
            {data.projectSummary?.spot.liquidationCount ?? spotStats.liquidationCount} liquidated ·{' '}
            <span className={spotStats.liveUnrealizedPnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}>
              Open {spotStats.liveUnrealizedPnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(spotStats.liveUnrealizedPnl))}
            </span>
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#a1a5b4]">Spot Module Platform Net P&amp;L</div>
          <div
            className={`mt-1 text-xl font-bold font-mono-tabular ${
              (data.projectSummary?.spot.platformNetPnl ?? 0) >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
            }`}
          >
            {(data.projectSummary?.spot.platformNetPnl ?? 0) >= 0 ? '+' : '-'}$
            {formatUsd(Math.abs(data.projectSummary?.spot.platformNetPnl ?? 0))}
          </div>
          <div className="mt-1 text-xs text-[#a1a5b4] font-mono-tabular">
            Fees + Liquidations − Non-Liq Trader Profit
          </div>
        </div>
      </div>

      {/* Add Live Coin Form (when viewing Global Live Markets) */}
      {spotSubTab === 'MARKETS' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newCoinSymbol.trim() || addingCoin) return;
            setAddingCoin(true);
            await runAction(async () => {
              const res = await apiFetch<{ pair: MarketPair }>('/api/admin/markets', {
                method: 'POST',
                body: JSON.stringify({
                  symbol: newCoinSymbol.trim(),
                  name: newCoinName.trim() || undefined,
                }),
              });
              setNewCoinSymbol('');
              setNewCoinName('');
              return `Listed ${res.pair.symbol} with global live Binance feed.`;
            });
            setAddingCoin(false);
          }}
          className="border border-[#16181f] rounded-xl bg-[#000000] p-4 flex flex-wrap items-end justify-between gap-3"
        >
          <div>
            <div className="text-xs font-semibold text-[#f4f5f7]">List New Global Live Coin</div>
            <div className="text-xs text-[#a1a5b4]">
              Connects directly to the global Binance live price stream (prices cannot be manually altered).
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              required
              value={newCoinSymbol}
              onChange={(e) => setNewCoinSymbol(e.target.value.toUpperCase())}
              placeholder="Symbol (e.g. WIF, TIA)"
              className="w-36 h-9 px-3 text-xs font-mono-tabular uppercase bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
            />
            <input
              type="text"
              value={newCoinName}
              onChange={(e) => setNewCoinName(e.target.value)}
              placeholder="Coin name (optional)"
              className="w-44 h-9 px-3 text-xs bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
            />
            <button
              type="submit"
              disabled={addingCoin}
              className="h-9 px-4 bg-[#ffb732] hover:bg-[#ffb732] disabled:opacity-60 text-[#000000] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              {addingCoin ? 'Syncing Live Feed...' : 'Add Live Coin'}
            </button>
          </div>
        </form>
      )}

      {/* Unified Markets & Trades Table Card */}
      <div className="border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
            <button
              type="button"
              onClick={() => setSpotSubTab('MARKETS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                spotSubTab === 'MARKETS' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
              }`}
            >
              Global Live Markets ({displayMarkets.length})
            </button>
            <button
              type="button"
              onClick={() => setSpotSubTab('TRADES')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                spotSubTab === 'TRADES' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
              }`}
            >
              User Trades &amp; Positions ({data.trades.length})
            </button>
            <button
              type="button"
              onClick={() => setSpotSubTab('HOLDINGS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                spotSubTab === 'HOLDINGS' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
              }`}
            >
              Spot Holdings ({data.spotHoldings?.length ?? 0})
            </button>
          </div>

          {spotSubTab === 'MARKETS' ? (
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#a1a5b4] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={marketSearch}
                onChange={(e) => setMarketSearch(e.target.value)}
                placeholder="Search pair (e.g. BTC, SOL)..."
                className="w-full h-9 pl-9 pr-3 text-xs bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
              />
            </div>
          ) : spotSubTab === 'HOLDINGS' ? (
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#a1a5b4] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={holdingSearch}
                onChange={(e) => setHoldingSearch(e.target.value)}
                placeholder="Search user or asset (e.g. BTC)..."
                className="w-full h-9 pl-9 pr-3 text-xs bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
              />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'TAKER', label: 'Taker' },
                    { id: 'MAKER', label: 'Maker' },
                    { id: 'LIQUIDATED', label: 'Liquidated' },
                    { id: 'OPEN', label: 'Open' },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setTradeViewFilter(st.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      tradeViewFilter === st.id ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-60">
                <Search className="w-3.5 h-3.5 text-[#a1a5b4] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={tradeSearch}
                  onChange={(e) => setTradeSearch(e.target.value)}
                  placeholder="Search user, pair, or trade ID..."
                  className="w-full h-9 pl-9 pr-3 text-xs bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
                />
              </div>
            </div>
          )}
        </div>

        {/* Mobile: Spot cards (< md) */}
        {spotSubTab === 'MARKETS' ? (
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredMarkets.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">No market pairs match your search.</div>
            ) : (
              filteredMarkets.map((m) => {
                const dec = getPriceDecimals(m.current_price);
                const chg = Number(m.change_24h_pct || 0);
                return (
                  <div key={m.symbol} className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CryptoIcon symbol={m.base_asset} size="sm" />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#f4f5f7] truncate">{m.symbol}</div>
                          <div className="text-xs text-[#a1a5b4] truncate">{m.name}</div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono-tabular font-bold ${
                            chg >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                          }`}
                        >
                          ${formatUsd(m.current_price, dec)}
                        </div>
                        <div className={`font-mono-tabular text-xs font-semibold ${chg >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}`}>
                          {chg >= 0 ? '+' : ''}
                          {chg.toFixed(2)}%
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="shrink-0 text-[#a1a5b4]">Bid / Ask</span>
                        <span className="font-mono-tabular text-[#f4f5f7] text-right truncate">
                          ${formatUsd(m.bid, dec)} / ${formatUsd(m.ask, dec)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="shrink-0 text-[#a1a5b4]">24h H / L</span>
                        <span className="font-mono-tabular text-[#f4f5f7] text-right truncate">
                          ${formatUsd(Number(m.high_24h ?? m.current_price), dec)} / $
                          {formatUsd(Number(m.low_24h ?? m.current_price), dec)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[#a1a5b4]">24h Turnover</span>
                      <span className="font-mono-tabular text-[#f4f5f7]">${formatUsd(Number(m.turnover_24h ?? 0), 0)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : spotSubTab === 'HOLDINGS' ? (
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredHoldings.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">No active user spot coin holdings found.</div>
            ) : (
              filteredHoldings.map((h) => {
                const livePrice = marketPriceMap.get(`${h.asset}/USDT`) ?? h.avg_entry_price;
                const dec = getPriceDecimals(livePrice || h.avg_entry_price || 1);
                const costBasis = Number(h.quantity) * Number(h.avg_entry_price);
                const currentVal = Number(h.quantity) * Number(livePrice);
                const livePnl = Number((currentVal - costBasis).toFixed(2));
                const pnlPct = costBasis > 0 ? (livePnl / costBasis) * 100 : 0;

                return (
                  <div key={`${h.user_id}-${h.asset}`} className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-[#f4f5f7] truncate">{h.user_name || h.user_id}</div>
                        <div className="text-xs text-[#a1a5b4] font-mono-tabular truncate">{h.user_email || '—'}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <CryptoIcon symbol={h.asset} size="sm" />
                        <span className="font-semibold text-[#f4f5f7]">{h.asset}</span>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="shrink-0 text-[#a1a5b4]">Quantity</span>
                        <span className="font-mono-tabular font-semibold text-[#f4f5f7] text-right truncate">
                          {Number(h.quantity).toFixed(6)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="shrink-0 text-[#a1a5b4]">Avg Entry</span>
                        <span className="font-mono-tabular text-[#f4f5f7] text-right truncate">
                          ${formatUsd(h.avg_entry_price, dec)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="shrink-0 text-[#a1a5b4]">Live Price</span>
                        <span
                          className={`font-mono-tabular font-semibold text-right truncate ${
                            livePrice >= h.avg_entry_price ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                          }`}
                        >
                          ${formatUsd(livePrice, dec)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="shrink-0 text-[#a1a5b4]">Current Value</span>
                        <span className="font-mono-tabular font-bold text-[#f4f5f7] text-right truncate">
                          ${formatUsd(currentVal)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-[#a1a5b4]">Live Unrealized P&amp;L</span>
                      <span className={`font-mono-tabular font-semibold ${livePnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}`}>
                        {livePnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(livePnl))} ({pnlPct >= 0 ? '+' : ''}
                        {pnlPct.toFixed(2)}%)
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredTrades.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">No trades match your filter or search query.</div>
            ) : (
              filteredTrades.map((t) => {
                const dec = getPriceDecimals(t.entry_price || 1);
                const livePrice = marketPriceMap.get(t.symbol) ?? t.entry_price;
                const livePnl = computeLiveTradePnl(t);
                const priceChangePct = t.entry_price > 0 ? ((livePrice - t.entry_price) / t.entry_price) * 100 : 0;
                const feeRole = t.fee_role || 'TAKER';
                const currentValueUsd =
                  t.status === 'OPEN' && t.order_mode === 'POSITION'
                    ? Math.max(0, t.amount_usd + livePnl)
                    : t.status === 'SETTLED' && t.order_mode === 'POSITION'
                    ? Math.max(0, t.amount_usd + t.pnl_usd)
                    : t.amount_usd;

                return (
                  <div key={t.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-mono-tabular font-medium text-[#f4f5f7] truncate">{t.id}</div>
                        <div className="text-xs text-[#a1a5b4] truncate">
                          {t.user_name} ({t.user_email})
                        </div>
                      </div>
                      <span className="shrink-0 text-xs text-[#a1a5b4] font-mono-tabular text-right">
                        {formatDateTime(t.settled_at || t.created_at)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-[#f4f5f7]">{t.symbol}</span>
                      <span className="text-[#f4f5f7]">· {t.order_mode} ·</span>
                      <span
                        className={
                          t.side === 'LONG' || t.side === 'BUY' ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'
                        }
                      >
                        {t.side}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                      <div className="min-w-0">
                        <div className="text-[#a1a5b4]">Entry</div>
                        <div className="font-mono-tabular font-medium text-[#f4f5f7]">${formatUsd(t.entry_price, dec)}</div>
                        {t.status === 'OPEN' ? (
                          t.order_mode === 'LIMIT' && t.limit_price ? (
                            <div className="text-[#a1a5b4]">Target ${formatUsd(t.limit_price, dec)}</div>
                          ) : (
                            <div className="text-[#a1a5b4]">
                              Live ${formatUsd(livePrice, dec)}{' '}
                              <span className={priceChangePct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}>
                                ({priceChangePct >= 0 ? '+' : ''}
                                {priceChangePct.toFixed(2)}%)
                              </span>
                            </div>
                          )
                        ) : t.exit_price ? (
                          <div className="text-[#a1a5b4]">Closed ${formatUsd(t.exit_price, dec)}</div>
                        ) : (
                          <div className="text-[#a1a5b4]">Instant Fill</div>
                        )}
                      </div>
                      <div className="min-w-0 text-right">
                        <div className="text-[#a1a5b4]">Value &amp; Qty</div>
                        <div className="font-mono-tabular font-semibold text-[#f4f5f7]">
                          ${formatUsd(currentValueUsd)}
                          {t.order_mode === 'POSITION' && currentValueUsd !== t.amount_usd && (
                            <span className="text-[#a1a5b4] font-normal"> (Fixed Plan ${formatUsd(t.amount_usd)})</span>
                          )}
                        </div>
                        <div className="text-[#a1a5b4]">
                          {t.quantity.toFixed(4)} {t.symbol.split('/')[0]}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[#a1a5b4]">Role &amp; Fee</div>
                        <div className={`font-mono-tabular font-semibold ${feeRole === 'MAKER' ? 'text-[#ffb732]' : 'text-[#f4f5f7]'}`}>
                          {feeRole}
                        </div>
                        <div className="text-[#a1a5b4]">${formatUsd(t.fee_usd || 0)}</div>
                      </div>
                      <div className="min-w-0 text-right">
                        <div className="text-[#a1a5b4]">Status</div>
                        <div className="font-mono-tabular">
                          {t.status === 'OPEN' ? (
                            t.order_mode === 'POSITION' ? (
                              <div>
                                <div className="text-[#ffb732] font-semibold">OPEN POSITION</div>
                                <div className={livePnl >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                                  Live {livePnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(livePnl))}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[#ffb732] font-semibold">OPEN · Limit Resting</div>
                            )
                          ) : t.is_liquidated === 1 ? (
                            <span className="text-[#ff3b3b] font-semibold">
                              LIQUIDATED (-${formatUsd(Math.abs(t.pnl_usd))})
                            </span>
                          ) : t.status === 'CANCELLED' ? (
                            <span className="text-[#a1a5b4] font-medium">CANCELLED</span>
                          ) : (
                            <span className={t.pnl_usd >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                              SETTLED ({t.pnl_usd >= 0 ? '+' : '-'}${formatUsd(Math.abs(t.pnl_usd))})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        <div className="overview-table-scroll hidden md:block overflow-x-auto">
          {spotSubTab === 'MARKETS' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-3 px-4">Pair</th>
                  <th className="py-3 px-4 text-right">Global Live Price</th>
                  <th className="py-3 px-4 text-right">24h Change</th>
                  <th className="py-3 px-4 text-right">Bid / Ask</th>
                  <th className="py-3 px-4 text-right">24h High / Low</th>
                  <th className="py-3 px-4 text-right">24h Turnover</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredMarkets.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No market pairs match your search.
                    </td>
                  </tr>
                ) : (
                  filteredMarkets.map((m) => {
                    const dec = getPriceDecimals(m.current_price);
                    const chg = Number(m.change_24h_pct || 0);
                    return (
                      <tr key={m.symbol} className="hover:bg-[#030304]">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <CryptoIcon symbol={m.base_asset} size="sm" />
                            <div>
                              <div className="font-semibold text-[#f4f5f7]">{m.symbol}</div>
                              <div className="text-[#a1a5b4]">{m.name}</div>
                            </div>
                          </div>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono-tabular font-bold ${
                            chg >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'
                          }`}
                        >
                          ${formatUsd(m.current_price, dec)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                          <span className={chg >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}>
                            {chg >= 0 ? '+' : ''}
                            {chg.toFixed(2)}%
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                          ${formatUsd(m.bid, dec)} / ${formatUsd(m.ask, dec)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                          ${formatUsd(Number(m.high_24h ?? m.current_price), dec)} / $
                          {formatUsd(Number(m.low_24h ?? m.current_price), dec)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                          ${formatUsd(Number(m.turnover_24h ?? 0), 0)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : spotSubTab === 'HOLDINGS' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Asset</th>
                  <th className="py-3 px-4 text-right">Quantity</th>
                  <th className="py-3 px-4 text-right">Avg Entry Price</th>
                  <th className="py-3 px-4 text-right">Live Price</th>
                  <th className="py-3 px-4 text-right">Current Value</th>
                  <th className="py-3 px-4 text-right">Live Unrealized P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredHoldings.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No active user spot coin holdings found.
                    </td>
                  </tr>
                ) : (
                  filteredHoldings.map((h) => {
                    const livePrice = marketPriceMap.get(`${h.asset}/USDT`) ?? h.avg_entry_price;
                    const dec = getPriceDecimals(livePrice || h.avg_entry_price || 1);
                    const costBasis = Number(h.quantity) * Number(h.avg_entry_price);
                    const currentVal = Number(h.quantity) * Number(livePrice);
                    const livePnl = Number((currentVal - costBasis).toFixed(2));
                    const pnlPct = costBasis > 0 ? (livePnl / costBasis) * 100 : 0;

                    return (
                      <tr key={`${h.user_id}-${h.asset}`} className="hover:bg-[#030304]">
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#f4f5f7]">{h.user_name || h.user_id}</div>
                          <div className="text-[#a1a5b4] font-mono-tabular">{h.user_email || '—'}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <CryptoIcon symbol={h.asset} size="sm" />
                            <span className="font-semibold text-[#f4f5f7]">{h.asset}</span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#f4f5f7]">
                          {Number(h.quantity).toFixed(6)} {h.asset}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                          ${formatUsd(h.avg_entry_price, dec)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                          <span className={livePrice >= h.avg_entry_price ? 'text-[#10b981]' : 'text-[#ff3b3b]'}>
                            ${formatUsd(livePrice, dec)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-bold text-[#f4f5f7]">
                          ${formatUsd(currentVal)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold">
                          <span className={livePnl >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}>
                            {livePnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(livePnl))} ({pnlPct >= 0 ? '+' : ''}
                            {pnlPct.toFixed(2)}%)
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-3 px-4">Trade / User</th>
                  <th className="py-3 px-4">Pair · Mode · Side</th>
                  <th className="py-3 px-4 text-right">Entry / Closed Price</th>
                  <th className="py-3 px-4 text-right">Value &amp; Qty</th>
                  <th className="py-3 px-4 text-right">Role &amp; Fee</th>
                  <th className="py-3 px-4">Status / Liquidation / P&amp;L</th>
                  <th className="py-3 px-4 text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredTrades.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No trades match your filter or search query.
                    </td>
                  </tr>
                ) : (
                  filteredTrades.map((t) => {
                    const dec = getPriceDecimals(t.entry_price || 1);
                    const livePrice = marketPriceMap.get(t.symbol) ?? t.entry_price;
                    const livePnl = computeLiveTradePnl(t);
                    const priceChangePct = t.entry_price > 0 ? ((livePrice - t.entry_price) / t.entry_price) * 100 : 0;
                    const feeRole = t.fee_role || 'TAKER';
                    const currentValueUsd =
                      t.status === 'OPEN' && t.order_mode === 'POSITION'
                        ? Math.max(0, t.amount_usd + livePnl)
                        : t.status === 'SETTLED' && t.order_mode === 'POSITION'
                        ? Math.max(0, t.amount_usd + t.pnl_usd)
                        : t.amount_usd;

                    return (
                      <tr key={t.id} className="hover:bg-[#030304]">
                        <td className="py-3 px-4">
                          <div className="font-mono-tabular font-medium text-[#f4f5f7]">{t.id}</div>
                          <div className="text-[#a1a5b4]">
                            {t.user_name} ({t.user_email})
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-semibold text-[#f4f5f7]">{t.symbol}</span>{' '}
                          <span className="text-[#f4f5f7]">· {t.order_mode} ·</span>{' '}
                          <span className={t.side === 'LONG' || t.side === 'BUY' ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                            {t.side}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular">
                          <div className="text-[#f4f5f7] font-medium">Entry ${formatUsd(t.entry_price, dec)}</div>
                          {t.status === 'OPEN' ? (
                            <div className="text-[#a1a5b4]">
                              {t.order_mode === 'LIMIT' && t.limit_price ? (
                                <>Target ${formatUsd(t.limit_price, dec)} · Live ${formatUsd(livePrice, dec)}</>
                              ) : (
                                <>
                                  Live ${formatUsd(livePrice, dec)}{' '}
                                  <span className={priceChangePct >= 0 ? 'text-[#10b981]' : 'text-[#ff3b3b]'}>
                                    ({priceChangePct >= 0 ? '+' : ''}
                                    {priceChangePct.toFixed(2)}%)
                                  </span>
                                </>
                              )}
                            </div>
                          ) : t.exit_price ? (
                            <div className="text-[#a1a5b4]">Closed ${formatUsd(t.exit_price, dec)}</div>
                          ) : (
                            <div className="text-[#a1a5b4]">Instant Fill</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular">
                          <div className="font-semibold text-[#f4f5f7]">
                            ${formatUsd(currentValueUsd)}
                            {t.order_mode === 'POSITION' && currentValueUsd !== t.amount_usd && (
                              <span className="text-[#a1a5b4] font-normal"> (Fixed Plan ${formatUsd(t.amount_usd)})</span>
                            )}
                          </div>
                          <div className="text-[#a1a5b4]">
                            {t.quantity.toFixed(4)} {t.symbol.split('/')[0]}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular">
                          <div className={feeRole === 'MAKER' ? 'font-semibold text-[#ffb732]' : 'font-semibold text-[#f4f5f7]'}>
                            {feeRole}
                          </div>
                          <div className="text-[#a1a5b4]">${formatUsd(t.fee_usd || 0)}</div>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular">
                          {t.status === 'OPEN' ? (
                            t.order_mode === 'POSITION' ? (
                              <div>
                                <div className="text-[#ffb732] font-semibold">OPEN POSITION</div>
                                <div className={livePnl >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                                  Live {livePnl >= 0 ? '+' : '-'}${formatUsd(Math.abs(livePnl))}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[#ffb732] font-semibold">OPEN · Limit Resting</div>
                            )
                          ) : t.is_liquidated === 1 ? (
                            <span className="text-[#ff3b3b] font-semibold">
                              LIQUIDATED (-${formatUsd(Math.abs(t.pnl_usd))})
                            </span>
                          ) : t.status === 'CANCELLED' ? (
                            <span className="text-[#a1a5b4] font-medium">CANCELLED</span>
                          ) : (
                            <span className={t.pnl_usd >= 0 ? 'text-[#10b981] font-semibold' : 'text-[#ff3b3b] font-semibold'}>
                              SETTLED ({t.pnl_usd >= 0 ? '+' : '-'}${formatUsd(Math.abs(t.pnl_usd))})
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right text-[#a1a5b4] font-mono-tabular">
                          {formatDateTime(t.settled_at || t.created_at)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
