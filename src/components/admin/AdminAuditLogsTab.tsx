import React, { useMemo, useState } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import { formatDateTime } from '../../lib/api';
import type { AdminAuditLog } from '../../types';

interface AdminAuditLogsTabProps {
  logs: AdminAuditLog[];
}

export const AdminAuditLogsTab: React.FC<AdminAuditLogsTabProps> = ({ logs }) => {
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');

  const actionTypes = useMemo(() => {
    const set = new Set<string>(logs.map((l) => l.action_type));
    return ['ALL', ...Array.from(set).sort()];
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter !== 'ALL' && log.action_type !== actionFilter) return false;
      if (!q) return true;
      return (
        log.admin_email.toLowerCase().includes(q) ||
        log.action_type.toLowerCase().includes(q) ||
        log.target_type.toLowerCase().includes(q) ||
        log.target_id.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.ip_address.toLowerCase().includes(q)
      );
    });
  }, [logs, search, actionFilter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#EAECEF] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#F7A600]" />
            <span>Admin Security &amp; Audit Trail</span>
          </h2>
          <p className="text-xs text-[#848E9C] mt-0.5">
            Immutable operational log of administrative approvals, balance adjustments, KYC reviews, role changes, and settings updates.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="h-9 px-3 text-xs bg-[#1E2329] text-[#EAECEF] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
          >
            {actionTypes.map((type) => (
              <option key={type} value={type} className="bg-[#161A1E] text-[#EAECEF]">
                {type === 'ALL' ? 'All Action Types' : type}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#848E9C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search admin, target ID, IP..."
              className="h-9 pl-8 pr-3 w-56 text-xs bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
            />
          </div>
        </div>
      </div>

      <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
              <th className="py-3 px-4">Timestamp</th>
              <th className="py-3 px-4">Administrator</th>
              <th className="py-3 px-4">Action</th>
              <th className="py-3 px-4">Target</th>
              <th className="py-3 px-4">Summary</th>
              <th className="py-3 px-4">IP Address</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#2B3139] text-xs">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 px-4 text-center text-[#848E9C]">
                  No matching audit log entries recorded yet.
                </td>
              </tr>
            ) : (
              filtered.map((entry) => (
                <tr key={entry.id} className="hover:bg-[#252A32]/60">
                  <td className="py-3 px-4 font-mono-tabular text-[#848E9C] whitespace-nowrap">
                    {formatDateTime(entry.created_at)}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-[#EAECEF]">{entry.admin_email}</div>
                    <div className="text-[11px] font-mono-tabular text-[#707A8A]">{entry.admin_id}</div>
                  </td>
                  <td className="py-3 px-4">
                    <span className="font-mono-tabular font-semibold text-[#F7A600] bg-[#F7A600]/10 border border-[#F7A600]/25 px-2 py-0.5 rounded">
                      {entry.action_type}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-[#B7BDC6]">
                    <div>{entry.target_type}</div>
                    <div className="text-[11px] text-[#707A8A]">{entry.target_id}</div>
                  </td>
                  <td className="py-3 px-4 text-[#EAECEF] max-w-md">{entry.summary}</td>
                  <td className="py-3 px-4 font-mono-tabular text-[#848E9C] whitespace-nowrap">{entry.ip_address}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
