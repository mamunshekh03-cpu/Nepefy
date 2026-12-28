import React, { useMemo } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowUpRight, ListOrdered } from 'lucide-react';
import { formatUsd } from '../lib/api';
import type { LedgerEntry } from '../types';
import { TransactionHistoryTable } from './TransactionHistoryTable';

interface TransactionHistoryViewProps {
  ledger: LedgerEntry[];
  onBack?: () => void;
}

export const TransactionHistoryView: React.FC<TransactionHistoryViewProps> = ({
  ledger,
  onBack,
}) => {
  const stats = useMemo(() => {
    let inflows = 0;
    let outflows = 0;
    let completedCount = 0;
    for (const entry of ledger) {
      const status = String(entry.status || 'SUCCESS').toUpperCase();
      if (status === 'REJECTED' || status === 'FAILED') continue;
      if (status === 'SUCCESS' || status === 'COMPLETED' || status === 'APPROVED') {
        completedCount += 1;
      }
      const amt = Number(entry.amount || 0);
      if (amt > 0) inflows += amt;
      else if (amt < 0) outflows += Math.abs(amt);
    }
    return {
      total: ledger.length,
      completedCount,
      inflows: Number(inflows.toFixed(2)),
      outflows: Number(outflows.toFixed(2)),
    };
  }, [ledger]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Overview"
              className="w-9 h-9 rounded-full flex items-center justify-center border border-[#16181f] bg-[#000000] text-[#f4f5f7] hover:border-[#ffb732]/50 hover:text-[#ffb732] transition-colors shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-[#f4f5f7] truncate">
              Transaction History
            </h1>
            <p className="text-xs text-[#a1a5b4] truncate">
              All deposits, withdrawals, transfers, trades, and reward ledger entries
            </p>
          </div>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="rounded-xl border border-[#16181f] bg-[#000000] p-3 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] font-medium text-[#a1a5b4] uppercase tracking-wider truncate">
              Entries
            </div>
            <div className="text-base sm:text-xl font-bold text-[#f4f5f7] font-mono-tabular mt-0.5 sm:mt-1 truncate">
              {stats.total}
            </div>
          </div>
          <div className="hidden sm:flex w-10 h-10 rounded-full bg-[#ffb732]/10 items-center justify-center shrink-0">
            <ListOrdered className="w-5 h-5 text-[#ffb732]" />
          </div>
        </div>

        <div className="rounded-xl border border-[#16181f] bg-[#000000] p-3 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] font-medium text-[#a1a5b4] uppercase tracking-wider truncate">
              Inflows
            </div>
            <div className="text-base sm:text-xl font-bold text-[#059669] font-mono-tabular mt-0.5 sm:mt-1 truncate">
              +${formatUsd(stats.inflows)}
            </div>
          </div>
          <div className="hidden sm:flex w-10 h-10 rounded-full bg-[#059669]/10 items-center justify-center shrink-0">
            <ArrowDownLeft className="w-5 h-5 text-[#059669]" />
          </div>
        </div>

        <div className="rounded-xl border border-[#16181f] bg-[#000000] p-3 sm:p-4 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] sm:text-[11px] font-medium text-[#a1a5b4] uppercase tracking-wider truncate">
              Outflows
            </div>
            <div className="text-base sm:text-xl font-bold text-[#ff6b6b] font-mono-tabular mt-0.5 sm:mt-1 truncate">
              -${formatUsd(stats.outflows)}
            </div>
          </div>
          <div className="hidden sm:flex w-10 h-10 rounded-full bg-[#ff6b6b]/10 items-center justify-center shrink-0">
            <ArrowUpRight className="w-5 h-5 text-[#ff6b6b]" />
          </div>
        </div>
      </div>

      {/* Full Transaction Ledger */}
      <TransactionHistoryTable ledger={ledger} title="All Transactions" />
    </div>
  );
};
