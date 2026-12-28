import React, { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  FileCheck2,
  MessageSquare,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../../lib/api';
import type { UserProfile } from '../../types';
import type { AdminMetrics, AdminOverviewData, AdminTab, RunActionFn, UserFilter } from './adminTypes';

interface AdminUsersTabProps {
  currentUserId: string;
  data: AdminOverviewData;
  metrics: AdminMetrics;
  filteredUsers: UserProfile[];
  userFilter: UserFilter;
  setUserFilter: (f: UserFilter) => void;
  userSearch: string;
  setUserSearch: (s: string) => void;
  runAction: RunActionFn;
  onOpenWalletAdjust: (u: UserProfile) => void;
  onOpenChat: (userId: string) => void;
  onPreviewImage: (src: string) => void;
  setTab: (t: AdminTab) => void;
}

export const AdminUsersTab: React.FC<AdminUsersTabProps> = ({
  currentUserId,
  data,
  metrics,
  filteredUsers,
  userFilter,
  setUserFilter,
  userSearch,
  setUserSearch,
  runAction,
  onOpenWalletAdjust,
  onOpenChat,
  onPreviewImage,
  setTab,
}) => {
  const [subView, setSubView] = useState<'ACCOUNTS' | 'KYC_QUEUE'>('ACCOUNTS');
  const [kycStatusFilter, setKycStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [kycNoteMap, setKycNoteMap] = useState<Record<string, string>>({});
  const [deleteTarget, setDeleteTarget] = useState<UserProfile | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletingUser, setDeletingUser] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const kycSubmissions = data.kycSubmissions || [];
  const pendingKycCount = kycSubmissions.filter((k) => k.status === 'PENDING').length;
  const filteredKyc = kycSubmissions.filter(
    (k) => kycStatusFilter === 'ALL' || k.status === kycStatusFilter
  );

  return (
    <div className="space-y-5">
      {/* Hairline-Divided User Cohort Strip */}
      <div className="border border-[#16181f] rounded-xl bg-[#000000] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-[#030304]">
        {[
          { label: 'Total Accounts', value: data.users.length, color: 'text-[#f4f5f7]', action: () => { setSubView('ACCOUNTS'); setUserFilter('ALL'); } },
          { label: 'Active Status', value: metrics.activeUsers, color: 'text-[#059669]', action: () => { setSubView('ACCOUNTS'); setUserFilter('ACTIVE'); } },
          { label: 'KYC Verified', value: metrics.verifiedUsers, color: 'text-[#ffb732]', action: () => { setSubView('ACCOUNTS'); setUserFilter('VERIFIED'); } },
          { label: 'Pending ID Reviews', value: pendingKycCount, color: pendingKycCount > 0 ? 'text-[#ffb732]' : 'text-[#f4f5f7]', action: () => { setSubView('KYC_QUEUE'); setKycStatusFilter('PENDING'); } },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.action}
            className="p-4 text-left hover:bg-[#030304]/60 transition-colors"
          >
            <div className="text-xs text-[#a1a5b4]">{item.label}</div>
            <div className={`mt-1 text-xl font-bold font-mono-tabular ${item.color}`}>{item.value}</div>
          </button>
        ))}
      </div>

      {/* Section Switcher */}
      <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg w-fit border border-[#16181f]">
        <button
          type="button"
          onClick={() => setSubView('ACCOUNTS')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subView === 'ACCOUNTS' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
          }`}
        >
          User Accounts ({data.users.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('KYC_QUEUE')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            subView === 'KYC_QUEUE' ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          <span>KYC Document Queue</span>
          {pendingKycCount > 0 && (
            <span className="font-mono-tabular font-bold text-[#ffb732]">{pendingKycCount}</span>
          )}
        </button>
      </div>

      {subView === 'ACCOUNTS' ? (
        /* Unified User Table Card */
        <div className="border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#030304] rounded-lg">
              {(
                [
                  ['ALL', `All (${data.users.length})`],
                  ['ACTIVE', `Active (${metrics.activeUsers})`],
                  ['INACTIVE', `Inactive (${metrics.inactiveUsers})`],
                  ['VERIFIED', `Verified (${metrics.verifiedUsers})`],
                  ['UNVERIFIED', `Unverified (${metrics.unverifiedUsers})`],
                ] as [UserFilter, string][]
              ).map(([f, label]) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setUserFilter(f)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    userFilter === f ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-3.5 h-3.5 text-[#a1a5b4] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, email, ID, ref code..."
                className="w-full h-9 pl-9 pr-3 text-xs bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ffb732]"
              />
            </div>
          </div>

          {/* Mobile: Account cards (< md) */}
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredUsers.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">
                No user accounts match the selected filter.
              </div>
            ) : (
              filteredUsers.map((u) => {
                const isActive = (u.status || 'ACTIVE') === 'ACTIVE';
                const isVerified = (u.kyc_status || 'UNVERIFIED') === 'VERIFIED';
                const isSelf = u.id === currentUserId;
                const isAdmin = u.role === 'ADMIN';
                return (
                  <div key={u.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#f4f5f7] truncate">{u.full_name}</div>
                        <div className="text-xs text-[#a1a5b4] font-mono-tabular truncate">UID: {u.uid || u.id}</div>
                        <div className="text-xs text-[#a1a5b4] font-mono-tabular truncate">{u.email}</div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 text-xs font-medium ${
                          isActive ? 'text-[#059669]' : 'text-[#ff3b3b]'
                        }`}
                      >
                        {isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                        <span>{isActive ? 'Active' : 'Inactive'}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isVerified ? 'text-[#059669]' : 'text-[#ffb732]'
                        }`}
                      >
                        {isVerified ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                        <span>KYC {isVerified ? 'Verified' : 'Unverified'}</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#a1a5b4]">Main</span>
                        <span className="font-mono-tabular font-semibold text-[#f4f5f7]">${formatUsd(u.main_balance)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#a1a5b4]">Profit</span>
                        <span
                          className={`font-mono-tabular font-medium ${
                            Number(u.profit_balance || 0) > 0
                              ? 'text-[#059669]'
                              : Number(u.profit_balance || 0) < 0
                                ? 'text-[#ff3b3b]'
                                : 'text-[#f4f5f7]'
                          }`}
                        >
                          ${formatUsd(u.profit_balance || 0)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#a1a5b4]">Claimable</span>
                        <span className="font-mono-tabular text-[#ffb732]">${formatUsd(u.claimable_balance)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#a1a5b4]">Escrow</span>
                        <span className="font-mono-tabular text-[#f4f5f7]">${formatUsd(u.locked_balance)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() =>
                          runAction(async () => {
                            const next = isActive ? 'INACTIVE' : 'ACTIVE';
                            await apiFetch(`/api/admin/users/${u.id}/status`, {
                              method: 'POST',
                              body: JSON.stringify({ status: next }),
                            });
                            return `Set ${u.full_name} account status to ${next}.`;
                          })
                        }
                        className={`inline-flex items-center justify-center gap-1 min-h-[44px] px-2 text-xs font-medium whitespace-nowrap disabled:opacity-40 ${
                          isActive ? 'text-[#ff3b3b]' : 'text-[#059669]'
                        }`}
                      >
                        {isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                        <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          runAction(async () => {
                            const next = isVerified ? 'UNVERIFIED' : 'VERIFIED';
                            await apiFetch(`/api/admin/users/${u.id}/status`, {
                              method: 'POST',
                              body: JSON.stringify({ kyc_status: next }),
                            });
                            return `Marked ${u.full_name} KYC as ${next}.`;
                          })
                        }
                        className="inline-flex items-center justify-center min-h-[44px] px-2 text-[#f4f5f7] text-xs font-medium whitespace-nowrap"
                      >
                        {isVerified ? 'Unverify' : 'Verify KYC'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenWalletAdjust(u)}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-2 text-[#ffb732] text-xs font-bold whitespace-nowrap"
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5" />
                        <span>Wallet</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onOpenChat(u.id);
                          setTab('SUPPORT');
                        }}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-2 text-[#f4f5f7] text-xs font-medium whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Chat</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSelf || isAdmin}
                        onClick={() => {
                          setDeleteTarget(u);
                          setDeleteConfirmText('');
                          setDeleteError(null);
                        }}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-2 text-[#ff3b3b] text-xs font-medium whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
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
                  <th className="py-3 px-4">Account</th>
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4">KYC Status</th>
                  <th className="py-3 px-4 text-right">Main Balance</th>
                  <th className="py-3 px-4 text-right">Profit Balance</th>
                  <th className="py-3 px-4 text-right">Claimable</th>
                  <th className="py-3 px-4 text-right">Escrow</th>
                  <th className="py-3 px-4 text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No user accounts match the selected filter.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isActive = (u.status || 'ACTIVE') === 'ACTIVE';
                    const isVerified = (u.kyc_status || 'UNVERIFIED') === 'VERIFIED';
                    const isSelf = u.id === currentUserId;
                    const isAdmin = u.role === 'ADMIN';
                    return (
                      <tr key={u.id} className="hover:bg-[#030304]/60">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#f4f5f7]">{u.full_name}</div>
                          <div className="text-[#a1a5b4] font-mono-tabular">UID: {u.uid || u.id}</div>
                          <div className="text-[#a1a5b4] font-mono-tabular">{u.email}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              isActive ? 'text-[#059669]' : 'text-[#ff3b3b]'
                            }`}
                          >
                            {isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                            <span>{isActive ? 'Active' : 'Inactive'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              isVerified ? 'text-[#059669]' : 'text-[#ffb732]'
                            }`}
                          >
                            {isVerified ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                            <span>{isVerified ? 'Verified' : 'Unverified'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#f4f5f7]">
                          ${formatUsd(u.main_balance)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono-tabular font-medium ${
                            Number(u.profit_balance || 0) > 0
                              ? 'text-[#059669]'
                              : Number(u.profit_balance || 0) < 0
                                ? 'text-[#ff3b3b]'
                                : 'text-[#f4f5f7]'
                          }`}
                        >
                          ${formatUsd(u.profit_balance || 0)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#ffb732]">
                          ${formatUsd(u.claimable_balance)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#f4f5f7]">
                          ${formatUsd(u.locked_balance)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() =>
                                runAction(async () => {
                                  const next = isActive ? 'INACTIVE' : 'ACTIVE';
                                  await apiFetch(`/api/admin/users/${u.id}/status`, {
                                    method: 'POST',
                                    body: JSON.stringify({ status: next }),
                                  });
                                  return `Set ${u.full_name} account status to ${next}.`;
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2 py-1.5 font-medium whitespace-nowrap hover:underline disabled:opacity-40 ${
                                isActive ? 'text-[#ff3b3b]' : 'text-[#059669]'
                              }`}
                            >
                              {isActive ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                              <span>{isActive ? 'Deactivate' : 'Activate'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                runAction(async () => {
                                  const next = isVerified ? 'UNVERIFIED' : 'VERIFIED';
                                  await apiFetch(`/api/admin/users/${u.id}/status`, {
                                    method: 'POST',
                                    body: JSON.stringify({ kyc_status: next }),
                                  });
                                  return `Marked ${u.full_name} KYC as ${next}.`;
                                })
                              }
                              className="px-2 py-1.5 text-[#f4f5f7] hover:text-[#f4f5f7] hover:underline font-medium whitespace-nowrap"
                            >
                              {isVerified ? 'Unverify' : 'Verify KYC'}
                            </button>

                            <button
                              type="button"
                              onClick={() => onOpenWalletAdjust(u)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-[#ffb732] hover:underline font-bold whitespace-nowrap"
                            >
                              <SlidersHorizontal className="w-3 h-3" />
                              <span>Wallet</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                onOpenChat(u.id);
                                setTab('SUPPORT');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-[#f4f5f7] hover:underline font-medium whitespace-nowrap"
                            >
                              <MessageSquare className="w-3 h-3" />
                              <span>Chat</span>
                            </button>

                            <button
                              type="button"
                              disabled={isSelf || isAdmin}
                              title={
                                isSelf
                                  ? 'Cannot delete your active admin session'
                                  : isAdmin
                                  ? 'Demote admin to USER before deleting'
                                  : 'Permanently delete user account'
                              }
                              onClick={() => {
                                setDeleteTarget(u);
                                setDeleteConfirmText('');
                                setDeleteError(null);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1.5 text-[#ff3b3b] hover:underline font-medium whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Document KYC Submission Queue */
        <div className="border border-[#16181f] rounded-xl bg-[#000000] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#16181f] bg-[#000000] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#030304] rounded-lg">
              {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setKycStatusFilter(status)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    kycStatusFilter === status ? 'bg-[#030304] text-[#ffb732] font-semibold' : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                  }`}
                >
                  {status === 'ALL' ? `All (${kycSubmissions.length})` : status}
                </button>
              ))}
            </div>
            <span className="text-xs text-[#a1a5b4]">
              Inspect government ID photos before approving account verification
            </span>
          </div>

          {/* Mobile: KYC cards (< md) */}
          <div className="md:hidden divide-y divide-[#030304]">
            {filteredKyc.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#a1a5b4] text-xs">
                No KYC document submissions match this status filter.
              </div>
            ) : (
              filteredKyc.map((sub) => {
                const noteVal = kycNoteMap[sub.id] ?? '';
                return (
                  <div key={sub.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#f4f5f7] truncate">{sub.legal_name}</div>
                        <div className="text-xs text-[#a1a5b4] font-mono-tabular truncate">
                          {sub.user_name || sub.user_id} · {sub.user_email}
                        </div>
                        <div className="text-xs text-[#a1a5b4] font-mono-tabular">{formatDateTime(sub.created_at)}</div>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-semibold ${
                          sub.status === 'APPROVED'
                            ? 'text-[#059669]'
                            : sub.status === 'REJECTED'
                            ? 'text-[#ff3b3b]'
                            : 'text-[#ffb732]'
                        }`}
                      >
                        {sub.status}
                      </span>
                    </div>

                    <div className="text-xs">
                      <span className="font-semibold text-[#f4f5f7]">{sub.doc_type.replace('_', ' ')}</span>
                      <span className="font-mono-tabular text-[#f4f5f7]"> · #{sub.doc_number}</span>
                      {sub.admin_note && <div className="text-[#a1a5b4] mt-0.5">Note: {sub.admin_note}</div>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPreviewImage(sub.doc_front_data)}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#16181f] bg-[#030304] text-[#ffb732] text-xs font-medium whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>ID Front</span>
                      </button>
                      {sub.doc_back_data && (
                        <button
                          type="button"
                          onClick={() => onPreviewImage(sub.doc_back_data!)}
                          className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#16181f] bg-[#030304] text-[#ffb732] text-xs font-medium whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>ID Back</span>
                        </button>
                      )}
                      {sub.selfie_data && (
                        <button
                          type="button"
                          onClick={() => onPreviewImage(sub.selfie_data!)}
                          className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#16181f] bg-[#030304] text-[#ffb732] text-xs font-medium whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Selfie</span>
                        </button>
                      )}
                    </div>

                    {sub.status === 'PENDING' ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={noteVal}
                          onChange={(e) => setKycNoteMap((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                          placeholder="Optional review note..."
                          className="w-full h-11 px-3 text-xs border border-[#16181f] rounded-lg bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] focus:outline-none focus:border-[#ffb732]"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              runAction(async () => {
                                await apiFetch(`/api/admin/kyc/${sub.id}/review`, {
                                  method: 'POST',
                                  body: JSON.stringify({ decision: 'APPROVE', admin_note: noteVal }),
                                });
                                return `Approved KYC for ${sub.legal_name}.`;
                              })
                            }
                            className="inline-flex items-center justify-center gap-1 flex-1 min-h-[44px] px-3 rounded-lg bg-[#059669] text-white text-xs font-semibold whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              runAction(async () => {
                                await apiFetch(`/api/admin/kyc/${sub.id}/review`, {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    decision: 'REJECT',
                                    admin_note: noteVal || 'Document unclear or mismatched',
                                  }),
                                });
                                return `Rejected KYC submission for ${sub.legal_name}.`;
                              })
                            }
                            className="inline-flex items-center justify-center gap-1 flex-1 min-h-[44px] px-3 rounded-lg border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b] text-xs font-semibold whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-[#a1a5b4] font-mono-tabular">
                        {sub.reviewed_at ? formatDateTime(sub.reviewed_at) : 'Reviewed'}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="overview-table-scroll hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#16181f] text-xs font-medium text-[#a1a5b4] bg-[#030304]">
                  <th className="py-3 px-4">Applicant</th>
                  <th className="py-3 px-4">Document Type · ID Number</th>
                  <th className="py-3 px-4">Submitted Photos</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Review Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#030304] text-xs">
                {filteredKyc.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-[#a1a5b4]">
                      No KYC document submissions match this status filter.
                    </td>
                  </tr>
                ) : (
                  filteredKyc.map((sub) => {
                    const noteVal = kycNoteMap[sub.id] ?? '';
                    return (
                      <tr key={sub.id} className="hover:bg-[#030304] align-top">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#f4f5f7]">{sub.legal_name}</div>
                          <div className="text-[#a1a5b4] font-mono-tabular">
                            {sub.user_name || sub.user_id} · {sub.user_email}
                          </div>
                          <div className="text-xs text-[#a1a5b4] font-mono-tabular mt-0.5">
                            {formatDateTime(sub.created_at)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#f4f5f7]">{sub.doc_type.replace('_', ' ')}</div>
                          <div className="font-mono-tabular text-[#f4f5f7] mt-0.5">#{sub.doc_number}</div>
                          {sub.admin_note && (
                            <div className="text-xs text-[#a1a5b4] mt-1">Note: {sub.admin_note}</div>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onPreviewImage(sub.doc_front_data)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#ffb732] font-medium whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>ID Front</span>
                            </button>
                            {sub.doc_back_data && (
                              <button
                                type="button"
                                onClick={() => onPreviewImage(sub.doc_back_data!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#ffb732] font-medium whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>ID Back</span>
                              </button>
                            )}
                            {sub.selfie_data && (
                              <button
                                type="button"
                                onClick={() => onPreviewImage(sub.selfie_data!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#ffb732] font-medium whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Selfie</span>
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              sub.status === 'APPROVED'
                                ? 'text-[#059669]'
                                : sub.status === 'REJECTED'
                                ? 'text-[#ff3b3b]'
                                : 'text-[#ffb732]'
                            }`}
                          >
                            {sub.status}
                          </span>
                        </td>

                        <td className="py-3.5 px-4 text-right">
                          {sub.status === 'PENDING' ? (
                            <div className="inline-flex flex-col sm:flex-row items-end sm:items-center gap-1.5">
                              <input
                                type="text"
                                value={noteVal}
                                onChange={(e) =>
                                  setKycNoteMap((prev) => ({ ...prev, [sub.id]: e.target.value }))
                                }
                                placeholder="Optional review note..."
                                className="h-8 px-2.5 text-xs border border-[#16181f] rounded-lg bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] w-44 focus:outline-none focus:border-[#ffb732]"
                              />
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    runAction(async () => {
                                      await apiFetch(`/api/admin/kyc/${sub.id}/review`, {
                                        method: 'POST',
                                        body: JSON.stringify({
                                          decision: 'APPROVE',
                                          admin_note: noteVal,
                                        }),
                                      });
                                      return `Approved KYC for ${sub.legal_name}.`;
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#059669] text-white font-semibold whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Approve</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    runAction(async () => {
                                      await apiFetch(`/api/admin/kyc/${sub.id}/review`, {
                                        method: 'POST',
                                        body: JSON.stringify({
                                          decision: 'REJECT',
                                          admin_note: noteVal || 'Document unclear or mismatched',
                                        }),
                                      });
                                      return `Rejected KYC submission for ${sub.legal_name}.`;
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b] hover:bg-[#ff3b3b]/20 font-semibold whitespace-nowrap"
                                >
                                  <XCircle className="w-3 h-3" />
                                  <span>Reject</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#a1a5b4] font-mono-tabular">
                              {sub.reviewed_at ? formatDateTime(sub.reviewed_at) : 'Reviewed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Safe Delete User Confirmation Modal */}
      {deleteTarget && (
        <div
          onClick={() => {
            if (!deletingUser) setDeleteTarget(null);
          }}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#000000] border border-[#16181f] rounded-t-2xl sm:rounded-xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#16181f] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#ff3b3b]/10 border border-[#ff3b3b]/30 flex items-center justify-center text-[#ff3b3b] shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#f4f5f7]">Delete User Permanently</h3>
                  <p className="text-xs text-[#a1a5b4] mt-0.5">This action cannot be undone.</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingUser}
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-[#a1a5b4] hover:text-[#f4f5f7] rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border border-[#16181f] bg-[#000000] rounded-lg p-3 space-y-1.5 text-xs">
              <div className="font-semibold text-[#f4f5f7]">{deleteTarget.full_name}</div>
              <div className="text-[#f4f5f7] font-mono-tabular break-all">
                {deleteTarget.email} · {deleteTarget.id}
              </div>
              <div className="flex flex-wrap gap-3 pt-1 text-xs font-mono-tabular text-[#a1a5b4]">
                <span>Main: ${formatUsd(deleteTarget.main_balance)}</span>
                <span>Claimable: ${formatUsd(deleteTarget.claimable_balance)}</span>
                <span>Escrow: ${formatUsd(deleteTarget.locked_balance)}</span>
              </div>
            </div>

            <p className="text-xs text-[#f4f5f7] leading-relaxed">
              Deleting this account removes the user profile, sessions, ledger records, KYC submissions, and OTP logs,
              allowing the email to be registered again. Accounts with active or disputed P2P escrow orders cannot be
              deleted until resolved.
            </p>

            {deleteError && (
              <div className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b] text-xs px-3 py-2 rounded-lg">
                {deleteError}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (deleteConfirmText.trim().toUpperCase() !== 'DELETE' || deletingUser) return;
                const target = deleteTarget;
                setDeletingUser(true);
                setDeleteError(null);
                try {
                  await apiFetch(`/api/admin/users/${target.id}`, {
                    method: 'DELETE',
                  });
                  setDeleteTarget(null);
                  setDeleteConfirmText('');
                  await runAction(async () => `Permanently deleted user ${target.full_name} (${target.email}).`);
                } catch (err: any) {
                  setDeleteError(err?.message || 'Failed to delete user account');
                } finally {
                  setDeletingUser(false);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-[#f4f5f7] mb-1.5">
                  Type <span className="font-mono-tabular font-bold text-[#ff3b3b]">DELETE</span> to confirm
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#030304] text-[#f4f5f7] placeholder-[#a1a5b4] border border-[#16181f] rounded-lg focus:outline-none focus:border-[#ff3b3b] focus:ring-1 focus:ring-[#ff3b3b]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deletingUser}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 h-9 text-xs font-medium border border-[#16181f] bg-[#030304] rounded-lg text-[#f4f5f7] hover:bg-[#030304] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deletingUser || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                  className="inline-flex items-center gap-1.5 px-4 h-9 text-xs font-semibold bg-[#ff3b3b] hover:bg-[#ff6b6b] disabled:opacity-45 text-white rounded-lg cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{deletingUser ? 'Deleting...' : 'Delete Permanently'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

