import React, { useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Eye,
  FileCheck2,
  MessageSquare,
  Search,
  Shield,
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
      <div className="border border-[#33353B] rounded-xl bg-[#191B21] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-[#33353B]">
        {[
          { label: 'Total Accounts', value: data.users.length, color: 'text-[#E2E2EA]', action: () => { setSubView('ACCOUNTS'); setUserFilter('ALL'); } },
          { label: 'Active Status', value: metrics.activeUsers, color: 'text-[#3FE397]', action: () => { setSubView('ACCOUNTS'); setUserFilter('ACTIVE'); } },
          { label: 'KYC Verified', value: metrics.verifiedUsers, color: 'text-[#F0B90B]', action: () => { setSubView('ACCOUNTS'); setUserFilter('VERIFIED'); } },
          { label: 'Pending ID Reviews', value: pendingKycCount, color: pendingKycCount > 0 ? 'text-[#F0B90B]' : 'text-[#D3C5AC]', action: () => { setSubView('KYC_QUEUE'); setKycStatusFilter('PENDING'); } },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.action}
            className="p-4 text-left hover:bg-[#33353B]/60 transition-colors"
          >
            <div className="text-xs text-[#9B8F79]">{item.label}</div>
            <div className={`mt-1 text-xl font-bold font-mono-tabular ${item.color}`}>{item.value}</div>
          </button>
        ))}
      </div>

      {/* Section Switcher */}
      <div className="flex items-center gap-1 p-1 bg-[#282A30] rounded-lg w-fit border border-[#33353B]">
        <button
          type="button"
          onClick={() => setSubView('ACCOUNTS')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subView === 'ACCOUNTS' ? 'bg-[#33353B] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
          }`}
        >
          User Accounts ({data.users.length})
        </button>
        <button
          type="button"
          onClick={() => setSubView('KYC_QUEUE')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            subView === 'KYC_QUEUE' ? 'bg-[#33353B] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          <span>KYC Document Queue</span>
          {pendingKycCount > 0 && (
            <span className="font-mono-tabular font-bold text-[#F0B90B]">{pendingKycCount}</span>
          )}
        </button>
      </div>

      {subView === 'ACCOUNTS' ? (
        /* Unified User Table Card */
        <div className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#282A30] rounded-lg">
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
                    userFilter === f ? 'bg-[#33353B] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-3.5 h-3.5 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search name, email, ID, ref code..."
                className="w-full h-9 pl-9 pr-3 text-xs bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>

          {/* Mobile: Account cards (< md) */}
          <div className="md:hidden divide-y divide-[#33353B]">
            {filteredUsers.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#9B8F79] text-xs">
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
                        <div className="font-semibold text-[#E2E2EA] truncate">{u.full_name}</div>
                        <div className="text-xs text-[#9B8F79] font-mono-tabular truncate">{u.id}</div>
                        <div className="text-xs text-[#9B8F79] font-mono-tabular truncate">{u.email}</div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 text-xs font-medium ${
                          isActive ? 'text-[#3FE397]' : 'text-[#F6465D]'
                        }`}
                      >
                        {isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                        <span>{isActive ? 'Active' : 'Inactive'}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-mono-tabular ${isAdmin ? 'text-[#F0B90B] font-semibold' : 'text-[#E2E2EA] font-medium'}`}>
                        {u.role}
                      </span>
                      <span className="text-[#4A4D55]">·</span>
                      <span className="font-mono-tabular text-[#9B8F79]">{u.referral_code}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isVerified ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                        }`}
                      >
                        {isVerified ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                        <span>{isVerified ? 'Verified' : 'Unverified'}</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Main</span>
                        <span className="font-mono-tabular font-semibold text-[#E2E2EA]">${formatUsd(u.main_balance)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Profit</span>
                        <span className="font-mono-tabular font-medium text-[#3FE397]">${formatUsd(u.profit_balance || 0)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Claimable</span>
                        <span className="font-mono-tabular text-[#F0B90B]">${formatUsd(u.claimable_balance)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9B8F79]">Escrow</span>
                        <span className="font-mono-tabular text-[#D3C5AC]">${formatUsd(u.locked_balance)}</span>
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
                        className={`inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap disabled:opacity-40 ${
                          isActive
                            ? 'border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D]'
                            : 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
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
                        className="inline-flex items-center justify-center min-h-[44px] px-3 rounded-lg border border-[#33353B] bg-[#282A30] text-[#D3C5AC] text-xs font-medium whitespace-nowrap"
                      >
                        {isVerified ? 'Unverify' : 'Verify KYC'}
                      </button>

                      <button
                        type="button"
                        disabled={isSelf}
                        onClick={() =>
                          runAction(async () => {
                            const nextRole = isAdmin ? 'USER' : 'ADMIN';
                            await apiFetch(`/api/admin/users/${u.id}/status`, {
                              method: 'POST',
                              body: JSON.stringify({ role: nextRole }),
                            });
                            return `Updated ${u.full_name} role to ${nextRole}.`;
                          })
                        }
                        className={`inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap disabled:opacity-40 ${
                          isAdmin
                            ? 'border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#F0B90B]'
                            : 'border-[#33353B] bg-[#282A30] text-[#D3C5AC]'
                        }`}
                      >
                        <Shield className="w-3.5 h-3.5" />
                        <span>{isAdmin ? 'Set User' : 'Make Admin'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenWalletAdjust(u)}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg bg-[#F0B90B] text-[#111319] text-xs font-bold whitespace-nowrap"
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
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#33353B] bg-[#282A30] text-[#E2E2EA] text-xs font-medium whitespace-nowrap"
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
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D] text-xs font-medium whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed"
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

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                  <th className="py-3 px-4">Account</th>
                  <th className="py-3 px-4">Role · Ref Code</th>
                  <th className="py-3 px-4">Account Status</th>
                  <th className="py-3 px-4">KYC Status</th>
                  <th className="py-3 px-4 text-right">Main Balance</th>
                  <th className="py-3 px-4 text-right">Profit Balance</th>
                  <th className="py-3 px-4 text-right">Claimable</th>
                  <th className="py-3 px-4 text-right">Escrow</th>
                  <th className="py-3 px-4 text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#33353B] text-xs">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 px-4 text-center text-[#9B8F79]">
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
                      <tr key={u.id} className="hover:bg-[#33353B]/60">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#E2E2EA]">{u.full_name}</div>
                          <div className="text-[#9B8F79] font-mono-tabular">
                            {u.id} · {u.email}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular text-[#9B8F79]">
                          <span className={isAdmin ? 'text-[#F0B90B] font-semibold' : 'text-[#E2E2EA] font-medium'}>
                            {u.role}
                          </span>{' '}
                          · {u.referral_code}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              isActive ? 'text-[#3FE397]' : 'text-[#F6465D]'
                            }`}
                          >
                            {isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Ban className="w-3.5 h-3.5" />}
                            <span>{isActive ? 'Active' : 'Inactive'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              isVerified ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                            }`}
                          >
                            {isVerified ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                            <span>{isVerified ? 'Verified' : 'Unverified'}</span>
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA]">
                          ${formatUsd(u.main_balance)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular font-medium text-[#3FE397]">
                          ${formatUsd(u.profit_balance || 0)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#F0B90B]">
                          ${formatUsd(u.claimable_balance)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#D3C5AC]">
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
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium whitespace-nowrap disabled:opacity-40 ${
                                isActive
                                  ? 'border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D] hover:bg-[#F6465D]/20'
                                  : 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397] hover:bg-[#3FE397]/20'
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
                              className="px-2.5 py-1.5 rounded-lg border border-[#33353B] bg-[#282A30] text-[#D3C5AC] hover:bg-[#33353B] hover:text-[#E2E2EA] font-medium whitespace-nowrap"
                            >
                              {isVerified ? 'Unverify' : 'Verify KYC'}
                            </button>

                            <button
                              type="button"
                              disabled={isSelf}
                              title={isSelf ? 'Cannot demote active admin session' : 'Toggle User/Admin role'}
                              onClick={() =>
                                runAction(async () => {
                                  const nextRole = isAdmin ? 'USER' : 'ADMIN';
                                  await apiFetch(`/api/admin/users/${u.id}/status`, {
                                    method: 'POST',
                                    body: JSON.stringify({ role: nextRole }),
                                  });
                                  return `Updated ${u.full_name} role to ${nextRole}.`;
                                })
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border font-medium whitespace-nowrap disabled:opacity-40 ${
                                isAdmin
                                  ? 'border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#F0B90B] hover:bg-[#F0B90B]/20'
                                  : 'border-[#33353B] bg-[#282A30] text-[#D3C5AC] hover:bg-[#33353B] hover:text-[#E2E2EA]'
                              }`}
                            >
                              <Shield className="w-3 h-3" />
                              <span>{isAdmin ? 'Set User' : 'Make Admin'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onOpenWalletAdjust(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#111319] font-bold whitespace-nowrap"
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
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#33353B] bg-[#282A30] hover:bg-[#33353B] text-[#E2E2EA] font-medium whitespace-nowrap"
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
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F6465D]/30 bg-[#F6465D]/10 hover:bg-[#F6465D]/20 text-[#F6465D] font-medium whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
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
        <div className="border border-[#33353B] rounded-xl bg-[#191B21] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#33353B] bg-[#1D1F26] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#282A30] rounded-lg">
              {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setKycStatusFilter(status)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    kycStatusFilter === status ? 'bg-[#33353B] text-[#F0B90B] font-semibold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                  }`}
                >
                  {status === 'ALL' ? `All (${kycSubmissions.length})` : status}
                </button>
              ))}
            </div>
            <span className="text-xs text-[#9B8F79]">
              Inspect government ID photos before approving account verification
            </span>
          </div>

          {/* Mobile: KYC cards (< md) */}
          <div className="md:hidden divide-y divide-[#33353B]">
            {filteredKyc.length === 0 ? (
              <div className="py-10 px-4 text-center text-[#9B8F79] text-xs">
                No KYC document submissions match this status filter.
              </div>
            ) : (
              filteredKyc.map((sub) => {
                const noteVal = kycNoteMap[sub.id] ?? '';
                return (
                  <div key={sub.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#E2E2EA] truncate">{sub.legal_name}</div>
                        <div className="text-xs text-[#9B8F79] font-mono-tabular truncate">
                          {sub.user_name || sub.user_id} · {sub.user_email}
                        </div>
                        <div className="text-xs text-[#9B8F79] font-mono-tabular">{formatDateTime(sub.created_at)}</div>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-semibold ${
                          sub.status === 'APPROVED'
                            ? 'text-[#3FE397]'
                            : sub.status === 'REJECTED'
                            ? 'text-[#F6465D]'
                            : 'text-[#F0B90B]'
                        }`}
                      >
                        {sub.status}
                      </span>
                    </div>

                    <div className="text-xs">
                      <span className="font-semibold text-[#E2E2EA]">{sub.doc_type.replace('_', ' ')}</span>
                      <span className="font-mono-tabular text-[#D3C5AC]"> · #{sub.doc_number}</span>
                      {sub.admin_note && <div className="text-[#9B8F79] mt-0.5">Note: {sub.admin_note}</div>}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPreviewImage(sub.doc_front_data)}
                        className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#33353B] bg-[#282A30] text-[#F0B90B] text-xs font-medium whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>ID Front</span>
                      </button>
                      {sub.doc_back_data && (
                        <button
                          type="button"
                          onClick={() => onPreviewImage(sub.doc_back_data!)}
                          className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#33353B] bg-[#282A30] text-[#F0B90B] text-xs font-medium whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>ID Back</span>
                        </button>
                      )}
                      {sub.selfie_data && (
                        <button
                          type="button"
                          onClick={() => onPreviewImage(sub.selfie_data!)}
                          className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 rounded-lg border border-[#33353B] bg-[#282A30] text-[#F0B90B] text-xs font-medium whitespace-nowrap"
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
                          className="w-full h-11 px-3 text-xs border border-[#33353B] rounded-lg bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] focus:outline-none focus:border-[#F0B90B]"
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
                            className="inline-flex items-center justify-center gap-1 flex-1 min-h-[44px] px-3 rounded-lg bg-[#00C77E] text-white text-xs font-semibold whitespace-nowrap"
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
                            className="inline-flex items-center justify-center gap-1 flex-1 min-h-[44px] px-3 rounded-lg border border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D] text-xs font-semibold whitespace-nowrap"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs text-[#9B8F79] font-mono-tabular">
                        {sub.reviewed_at ? formatDateTime(sub.reviewed_at) : 'Reviewed'}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                  <th className="py-3 px-4">Applicant</th>
                  <th className="py-3 px-4">Document Type · ID Number</th>
                  <th className="py-3 px-4">Submitted Photos</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Review Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#33353B] text-xs">
                {filteredKyc.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-[#9B8F79]">
                      No KYC document submissions match this status filter.
                    </td>
                  </tr>
                ) : (
                  filteredKyc.map((sub) => {
                    const noteVal = kycNoteMap[sub.id] ?? '';
                    return (
                      <tr key={sub.id} className="hover:bg-[#282A30] align-top">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#E2E2EA]">{sub.legal_name}</div>
                          <div className="text-[#9B8F79] font-mono-tabular">
                            {sub.user_name || sub.user_id} · {sub.user_email}
                          </div>
                          <div className="text-xs text-[#9B8F79] font-mono-tabular mt-0.5">
                            {formatDateTime(sub.created_at)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-[#E2E2EA]">{sub.doc_type.replace('_', ' ')}</div>
                          <div className="font-mono-tabular text-[#D3C5AC] mt-0.5">#{sub.doc_number}</div>
                          {sub.admin_note && (
                            <div className="text-xs text-[#9B8F79] mt-1">Note: {sub.admin_note}</div>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onPreviewImage(sub.doc_front_data)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#33353B] bg-[#282A30] hover:bg-[#33353B] text-[#F0B90B] font-medium whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>ID Front</span>
                            </button>
                            {sub.doc_back_data && (
                              <button
                                type="button"
                                onClick={() => onPreviewImage(sub.doc_back_data!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#33353B] bg-[#282A30] hover:bg-[#33353B] text-[#F0B90B] font-medium whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>ID Back</span>
                              </button>
                            )}
                            {sub.selfie_data && (
                              <button
                                type="button"
                                onClick={() => onPreviewImage(sub.selfie_data!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#33353B] bg-[#282A30] hover:bg-[#33353B] text-[#F0B90B] font-medium whitespace-nowrap"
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
                                ? 'text-[#3FE397]'
                                : sub.status === 'REJECTED'
                                ? 'text-[#F6465D]'
                                : 'text-[#F0B90B]'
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
                                className="h-8 px-2.5 text-xs border border-[#33353B] rounded-lg bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] w-44 focus:outline-none focus:border-[#F0B90B]"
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
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00C77E] hover:bg-[#00A96B] text-white font-semibold whitespace-nowrap"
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
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D] hover:bg-[#F6465D]/20 font-semibold whitespace-nowrap"
                                >
                                  <XCircle className="w-3 h-3" />
                                  <span>Reject</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#9B8F79] font-mono-tabular">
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
            className="bg-[#191B21] border border-[#33353B] rounded-t-2xl sm:rounded-xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#33353B] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-[#F6465D]/10 border border-[#F6465D]/30 flex items-center justify-center text-[#F6465D] shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#E2E2EA]">Delete User Permanently</h3>
                  <p className="text-xs text-[#9B8F79] mt-0.5">This action cannot be undone.</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingUser}
                onClick={() => setDeleteTarget(null)}
                className="p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="border border-[#33353B] bg-[#1D1F26] rounded-lg p-3 space-y-1.5 text-xs">
              <div className="font-semibold text-[#E2E2EA]">{deleteTarget.full_name}</div>
              <div className="text-[#D3C5AC] font-mono-tabular break-all">
                {deleteTarget.email} · {deleteTarget.id}
              </div>
              <div className="flex flex-wrap gap-3 pt-1 text-xs font-mono-tabular text-[#9B8F79]">
                <span>Main: ${formatUsd(deleteTarget.main_balance)}</span>
                <span>Claimable: ${formatUsd(deleteTarget.claimable_balance)}</span>
                <span>Escrow: ${formatUsd(deleteTarget.locked_balance)}</span>
              </div>
            </div>

            <p className="text-xs text-[#D3C5AC] leading-relaxed">
              Deleting this account removes the user profile, sessions, ledger records, KYC submissions, and OTP logs,
              allowing the email to be registered again. Accounts with active or disputed P2P escrow orders cannot be
              deleted until resolved.
            </p>

            {deleteError && (
              <div className="border border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D] text-xs px-3 py-2 rounded-lg">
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
                <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                  Type <span className="font-mono-tabular font-bold text-[#F6465D]">DELETE</span> to confirm
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F6465D] focus:ring-1 focus:ring-[#F6465D]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={deletingUser}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 h-9 text-xs font-medium border border-[#33353B] bg-[#282A30] rounded-lg text-[#D3C5AC] hover:bg-[#33353B] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deletingUser || deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                  className="inline-flex items-center gap-1.5 px-4 h-9 text-xs font-semibold bg-[#F6465D] hover:bg-[#E03A50] disabled:opacity-45 text-white rounded-lg cursor-pointer disabled:cursor-not-allowed"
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

