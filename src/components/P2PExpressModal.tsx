import React, { useState } from 'react';
import { ArrowRight, BadgeCheck, Search, ShieldCheck, X, Zap } from 'lucide-react';
import { apiFetch, formatUsd } from '../lib/api';
import type { P2POffer } from '../types';

interface ExpressMatchOffer extends P2POffer {
  estimated_fiat_total?: number;
  is_verified_merchant?: number | boolean;
  completed_orders?: number;
  total_orders?: number;
}

interface P2PExpressModalProps {
  open: boolean;
  defaultCurrency: string;
  onClose: () => void;
  onSelectMatchedOffer: (offer: P2POffer, amountUsdt: number) => void;
}

const EXPRESS_FIATS = ['BDT', 'USD', 'EUR', 'GBP', 'INR', 'AED', 'SAR', 'MYR', 'SGD'];
const EXPRESS_METHODS = ['', 'bKash', 'Nagad', 'Rocket', 'Bank Transfer', 'Binance Pay', 'Bybit'];

export const P2PExpressModal: React.FC<P2PExpressModalProps> = ({
  open,
  defaultCurrency,
  onClose,
  onSelectMatchedOffer,
}) => {
  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [amount, setAmount] = useState('50');
  const [fiatCurrency, setFiatCurrency] = useState(defaultCurrency || 'BDT');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [matched, setMatched] = useState<ExpressMatchOffer | null>(null);
  const [alternatives, setAlternatives] = useState<ExpressMatchOffer[]>([]);
  const [notice, setNotice] = useState('');
  const [searched, setSearched] = useState(false);

  if (!open) return null;

  const handleMatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError('Enter a valid USDT amount.');
      return;
    }
    setLoading(true);
    setError('');
    setSearched(false);
    try {
      const res = await apiFetch<{
        matched: boolean;
        offer: ExpressMatchOffer | null;
        alternatives?: ExpressMatchOffer[];
        notice?: string;
      }>('/api/p2p/express/match', {
        method: 'POST',
        body: JSON.stringify({
          side,
          amount_usdt: num,
          fiat_currency: fiatCurrency,
          payment_method: paymentMethod || undefined,
        }),
      });
      setMatched(res.offer || null);
      setAlternatives(Array.isArray(res.alternatives) ? res.alternatives : []);
      setNotice(res.notice || '');
      setSearched(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to match an active offer.');
    } finally {
      setLoading(false);
    }
  };

  const renderOfferCard = (offer: ExpressMatchOffer, isBest: boolean) => {
    const num = Number(amount) || 0;
    const estTotal = offer.estimated_fiat_total ?? Number((num * Number(offer.rate_usd || 0)).toFixed(2));
    return (
      <div
        key={offer.id}
        className={`rounded-xl border p-3.5 space-y-2.5 ${
          isBest ? 'border-[#ffb732]/50 bg-[#ffb732]/[0.06]' : 'border-[#16181f] bg-[#030304]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-semibold text-[#f4f5f7] truncate">{offer.creator_name}</span>
            {Boolean(offer.is_verified_merchant) && (
              <BadgeCheck className="w-4 h-4 text-[#ffb732] shrink-0" aria-label="Verified Merchant" />
            )}
            {isBest && (
              <span className="px-1.5 py-0.5 rounded bg-[#ffb732]/15 text-[#ffb732] text-[10px] font-bold uppercase">
                Best Match
              </span>
            )}
          </div>
          <span className="text-xs font-mono-tabular text-[#10b981] font-semibold">
            {offer.fiat_currency} {Number(offer.rate_usd || 0).toFixed(2)}/USDT
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#a1a5b4]">
          <span>{offer.payment_method}</span>
          <span className="font-mono-tabular">
            Est. Total: <strong className="text-[#f4f5f7]">{offer.fiat_currency} {estTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] text-[#a1a5b4]">
          <span>
            Completed: {Number(offer.completed_orders || 0)} · Limit ${formatUsd(offer.min_limit)}–${formatUsd(offer.max_limit ?? offer.available_amount)}
          </span>
          <button
            type="button"
            onClick={() => {
              onSelectMatchedOffer(offer, num);
              onClose();
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#ffb732] hover:bg-[#ffb732] text-[#000000] text-xs font-bold cursor-pointer"
          >
            <span>Proceed</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[calc(100dvh-1.5rem)] rounded-2xl border border-[#16181f] bg-[#000000] text-[#f4f5f7] shadow-2xl overflow-y-auto my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#16181f]">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#ffb732]/15 flex items-center justify-center">
              <Zap className="w-4 h-4 text-[#ffb732]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#f4f5f7]">P2P Express Match</h3>
              <p className="text-[11px] text-[#a1a5b4]">Find the best active offer instantly with escrow protection</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close P2P Express"
            className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-lg text-[#a1a5b4] hover:text-[#f4f5f7] hover:bg-[#030304] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleMatch} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#030304] border border-[#16181f]">
            {(['BUY', 'SELL'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSide(s);
                  setMatched(null);
                  setAlternatives([]);
                  setSearched(false);
                }}
                className={`h-9 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  side === s
                    ? s === 'BUY'
                      ? 'bg-[#10b981] text-white'
                      : 'bg-[#ff6b6b] text-white'
                    : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                {s === 'BUY' ? 'Buy USDT' : 'Sell USDT'}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1 sm:col-span-1">
              <span className="text-[11px] text-[#a1a5b4]">Amount (USDT)</span>
              <input
                type="number"
                step="any"
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#030304] border border-[#16181f] text-xs font-mono-tabular text-[#f4f5f7] focus:outline-none focus:border-[#ffb732]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[#a1a5b4]">Fiat Currency</span>
              <select
                value={fiatCurrency}
                onChange={(e) => setFiatCurrency(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-[#030304] border border-[#16181f] text-xs text-[#f4f5f7] focus:outline-none focus:border-[#ffb732]"
              >
                {EXPRESS_FIATS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[#a1a5b4]">Payment Method</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-[#030304] border border-[#16181f] text-xs text-[#f4f5f7] focus:outline-none focus:border-[#ffb732]"
              >
                <option value="">Any method</option>
                {EXPRESS_METHODS.filter(Boolean).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error && (
            <div className="rounded-lg border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-3 py-2 text-xs text-[#ff6b6b]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-lg bg-[#ffb732] hover:bg-[#ffb732] text-[#000000] text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>{loading ? 'Finding best offer...' : `Find Best ${side} Offer`}</span>
          </button>

          {searched && (
            <div className="space-y-2.5 pt-2 border-t border-[#16181f] max-h-64 overflow-y-auto">
              {matched ? (
                <>
                  {renderOfferCard(matched, true)}
                  {alternatives.map((alt) => renderOfferCard(alt, false))}
                </>
              ) : (
                <div className="py-4 text-center text-xs text-[#a1a5b4]">
                  No active offers matched {amount} USDT in {fiatCurrency}. Try another amount or payment method.
                </div>
              )}
              {notice && (
                <div className="flex items-start gap-2 rounded-lg bg-[#0a0b0e] border border-[#16181f] px-3 py-2 text-[11px] text-[#a1a5b4]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#10b981] shrink-0 mt-0.5" />
                  <span>{notice}</span>
                </div>
              )}
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
