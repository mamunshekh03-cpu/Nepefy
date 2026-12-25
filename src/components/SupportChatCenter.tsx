import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Headphones,
  ImagePlus,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type {
  ContactInquiry,
  SupportLiveSignal,
  SupportMessage,
  SupportThread,
  SupportThreadCategory,
  UserProfile,
} from '../types';
import { SelectDropdown } from './SelectDropdown';

interface SupportChatCenterProps {
  mode: 'USER' | 'ADMIN';
  currentUser: UserProfile;
  liveSignal: SupportLiveSignal | null;
  allUsers?: UserProfile[];
  initialUserId?: string | null;
  onClearInitialUser?: () => void;
  onUnreadChange?: (count: number) => void;
}

const CATEGORY_OPTIONS: { value: SupportThreadCategory; label: string }[] = [
  { value: 'GENERAL', label: 'General Support' },
  { value: 'DEPOSIT_WITHDRAW', label: 'Deposit & Withdrawal' },
  { value: 'P2P_DISPUTE', label: 'P2P Order & Appeal' },
  { value: 'ACCOUNT_KYC', label: 'Account & Verification' },
  { value: 'TRADING', label: 'Spot & Fixed Plan' },
];

const CATEGORY_LABELS: Record<SupportThreadCategory, string> = {
  GENERAL: 'General',
  DEPOSIT_WITHDRAW: 'Funding',
  P2P_DISPUTE: 'P2P Appeal',
  ACCOUNT_KYC: 'Account & KYC',
  TRADING: 'Trading',
};

export const SupportChatCenter: React.FC<SupportChatCenterProps> = ({
  mode,
  currentUser,
  liveSignal,
  allUsers = [],
  initialUserId = null,
  onClearInitialUser,
  onUnreadChange,
}) => {
  const isAdminMode = mode === 'ADMIN';

  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED' | 'UNREAD'>('ALL');
  const [error, setError] = useState<string | null>(null);

  // New conversation modal
  const [showNewModal, setShowNewModal] = useState(false);
  const [newSubject, setNewSubject] = useState('');
  const [newCategory, setNewCategory] = useState<SupportThreadCategory>('GENERAL');
  const [newMessage, setNewMessage] = useState('');
  const [newTargetUserId, setNewTargetUserId] = useState('');
  const [creatingThread, setCreatingThread] = useState(false);

  // Composer state
  const [draftText, setDraftText] = useState('');
  const [draftImage, setDraftImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [previewImg, setPreviewImg] = useState<string | null>(null);
  const [copiedTicketId, setCopiedTicketId] = useState(false);

  // Admin sub-view: User live chat tickets vs Guest Contact Desk inquiries
  const [adminView, setAdminView] = useState<'TICKETS' | 'INQUIRIES'>('TICKETS');
  const [inquiries, setInquiries] = useState<ContactInquiry[]>([]);
  const [loadingInquiries, setLoadingInquiries] = useState(false);
  const [selectedInquiryId, setSelectedInquiryId] = useState<string | null>(null);
  const [inquirySearch, setInquirySearch] = useState('');
  const [inquiryFilter, setInquiryFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');
  const [inquiryAdminNote, setInquiryAdminNote] = useState('');
  const [savingInquiry, setSavingInquiry] = useState(false);
  const [copiedInquiryEmail, setCopiedInquiryEmail] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const selectedThreadIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedThreadIdRef.current = selectedThreadId;
  }, [selectedThreadId]);

  const computeUnreadTotal = useCallback(
    (list: SupportThread[]) =>
      list.reduce((sum, t) => sum + Number(isAdminMode ? t.admin_unread || 0 : t.user_unread || 0), 0),
    [isAdminMode]
  );

  useEffect(() => {
    onUnreadChange?.(computeUnreadTotal(threads));
  }, [threads, computeUnreadTotal, onUnreadChange]);

  const fetchThreads = useCallback(
    async (silent = false) => {
      if (!silent) setRefreshing(true);
      try {
        const endpoint = isAdminMode ? '/api/admin/support/threads' : '/api/support/threads';
        const res = await apiFetch<{ threads?: SupportThread[] }>(endpoint);
        const list = Array.isArray(res?.threads) ? res.threads : [];
        setThreads(list);
        return list;
      } catch (err: any) {
        setError(err?.message || 'Unable to load support conversations.');
        return [];
      } finally {
        setLoadingThreads(false);
        setRefreshing(false);
      }
    },
    [isAdminMode]
  );

  const loadMessages = useCallback(async (threadId: string) => {
    setLoadingMessages(true);
    setError(null);
    try {
      const res = await apiFetch<{ thread?: SupportThread; messages?: SupportMessage[] }>(
        `/api/support/threads/${threadId}/messages`
      );
      if (Array.isArray(res?.messages)) {
        setMessages(res.messages);
      }
      if (res?.thread) {
        setThreads((prev) => prev.map((t) => (t.id === res.thread!.id ? res.thread! : t)));
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load messages.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const fetchInquiries = useCallback(
    async (silent = false) => {
      if (!isAdminMode) return [];
      if (!silent) setLoadingInquiries(true);
      try {
        const res = await apiFetch<{ inquiries?: ContactInquiry[] }>('/api/admin/contact-inquiries');
        const list = Array.isArray(res?.inquiries) ? res.inquiries : [];
        setInquiries(list);
        return list;
      } catch {
        return [];
      } finally {
        setLoadingInquiries(false);
      }
    },
    [isAdminMode]
  );

  useEffect(() => {
    fetchThreads().then((list) => {
      if (list.length > 0 && !selectedThreadIdRef.current && !initialUserId) {
        setSelectedThreadId(list[0].id);
      }
    });
    if (isAdminMode) {
      fetchInquiries().then((list) => {
        if (list.length > 0) {
          setSelectedInquiryId((prev) => prev || list[0].id);
        }
      });
    }
  }, [fetchThreads, fetchInquiries, initialUserId, isAdminMode]);

  // If Admin navigated here from Users table with a target user ID
  useEffect(() => {
    if (!isAdminMode || !initialUserId || loadingThreads) return;
    const existing = threads.find((t) => t.user_id === initialUserId);
    if (existing) {
      setSelectedThreadId(existing.id);
    } else {
      setNewTargetUserId(initialUserId);
      setNewCategory('GENERAL');
      setNewSubject('Account Support Message');
      setNewMessage('');
      setShowNewModal(true);
    }
    onClearInitialUser?.();
  }, [isAdminMode, initialUserId, loadingThreads, threads, onClearInitialUser]);

  useEffect(() => {
    if (!selectedThreadId) {
      setMessages([]);
      return;
    }
    loadMessages(selectedThreadId);
  }, [selectedThreadId, loadMessages]);

  // Real-time WebSocket updates
  useEffect(() => {
    if (!liveSignal) return;
    const incomingThread = liveSignal.thread;
    const incomingMsg = liveSignal.message;

    if (incomingThread) {
      if (!isAdminMode && incomingThread.user_id !== currentUser.id) return;

      setThreads((prev) => {
        const exists = prev.some((t) => t.id === incomingThread.id);
        const updated = exists
          ? prev.map((t) => (t.id === incomingThread.id ? incomingThread : t))
          : [incomingThread, ...prev];
        return [...updated].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
      });
    }

    if (
      liveSignal.type === 'SUPPORT_CHAT_MESSAGE' &&
      incomingMsg &&
      selectedThreadIdRef.current &&
      incomingMsg.thread_id === selectedThreadIdRef.current
    ) {
      setMessages((prev) => (prev.some((m) => m.id === incomingMsg.id) ? prev : [...prev, incomingMsg]));

      const isFromCounterparty = isAdminMode
        ? incomingMsg.sender_role === 'USER'
        : incomingMsg.sender_role === 'ADMIN';
      if (isFromCounterparty) {
        apiFetch<{ thread?: SupportThread }>(`/api/support/threads/${incomingMsg.thread_id}/read`, {
          method: 'POST',
        })
          .then((res) => {
            if (res?.thread) {
              setThreads((prev) => prev.map((t) => (t.id === res.thread!.id ? res.thread! : t)));
            }
          })
          .catch(() => {});
      }
    }

    if (
      isAdminMode &&
      (liveSignal.type === 'CONTACT_INQUIRY_NEW' || liveSignal.type === 'CONTACT_INQUIRY_UPDATED') &&
      liveSignal.inquiry
    ) {
      const incoming = liveSignal.inquiry;
      setInquiries((prev) => {
        const exists = prev.some((item) => item.id === incoming.id);
        const next = exists
          ? prev.map((item) => (item.id === incoming.id ? incoming : item))
          : [incoming, ...prev];
        return [...next].sort((a, b) => {
          if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
          return Date.parse(b.created_at) - Date.parse(a.created_at);
        });
      });
      if (liveSignal.type === 'CONTACT_INQUIRY_NEW') {
        setSelectedInquiryId((prev) => prev || incoming.id);
      }
    }
  }, [liveSignal, isAdminMode, currentUser.id]);

  // Auto-scroll message feed
  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages.length, selectedThreadId]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) || null,
    [threads, selectedThreadId]
  );

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      if (statusFilter === 'OPEN' && t.status !== 'OPEN') return false;
      if (statusFilter === 'RESOLVED' && t.status !== 'RESOLVED') return false;
      const unread = isAdminMode ? Number(t.admin_unread || 0) : Number(t.user_unread || 0);
      if (statusFilter === 'UNREAD' && unread === 0) return false;
      if (!q) return true;
      return (
        t.subject.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        (t.user_name || '').toLowerCase().includes(q) ||
        (t.user_email || '').toLowerCase().includes(q) ||
        (t.user_uid || '').toLowerCase().includes(q) ||
        (t.last_message || '').toLowerCase().includes(q)
      );
    });
  }, [threads, searchQuery, statusFilter, isAdminMode]);

  const selectableUsers = useMemo(
    () =>
      allUsers
        .filter((u) => u.id !== currentUser.id && u.role !== 'ADMIN')
        .map((u) => ({
          value: u.id,
          label: `${u.full_name} (${u.email})`,
        })),
    [allUsers, currentUser.id]
  );

  const activeInquiry = useMemo(
    () => inquiries.find((i) => i.id === selectedInquiryId) || null,
    [inquiries, selectedInquiryId]
  );

  useEffect(() => {
    setInquiryAdminNote(activeInquiry?.admin_note || '');
  }, [activeInquiry?.id, activeInquiry?.admin_note]);

  const filteredInquiries = useMemo(() => {
    const q = inquirySearch.trim().toLowerCase();
    return inquiries.filter((i) => {
      if (inquiryFilter !== 'ALL' && i.status !== inquiryFilter) return false;
      if (!q) return true;
      return (
        i.id.toLowerCase().includes(q) ||
        `${i.first_name} ${i.last_name}`.toLowerCase().includes(q) ||
        i.email.toLowerCase().includes(q) ||
        i.message.toLowerCase().includes(q)
      );
    });
  }, [inquiries, inquirySearch, inquiryFilter]);

  const openInquiriesCount = useMemo(
    () => inquiries.filter((i) => i.status === 'OPEN').length,
    [inquiries]
  );

  const handleUpdateInquiryStatus = async (nextStatus: 'OPEN' | 'RESOLVED') => {
    if (!activeInquiry || savingInquiry) return;
    setSavingInquiry(true);
    setError(null);
    try {
      const res = await apiFetch<{ inquiry?: ContactInquiry }>(
        `/api/admin/contact-inquiries/${activeInquiry.id}/status`,
        {
          method: 'POST',
          body: JSON.stringify({
            status: nextStatus,
            admin_note: inquiryAdminNote,
          }),
        }
      );
      if (res?.inquiry) {
        setInquiries((prev) =>
          prev.map((item) => (item.id === res.inquiry!.id ? res.inquiry! : item))
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to update guest inquiry.');
    } finally {
      setSavingInquiry(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(file.type)) {
      setError('Please choose a PNG, JPG, GIF, or WebP image.');
      return;
    }
    if (file.size > 1_500_000) {
      setError('Attachment image must be smaller than 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setError(null);
        setDraftImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateThread = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isAdminMode && !newTargetUserId) {
      setError('Please select a user to start the conversation.');
      return;
    }
    if (!newSubject.trim()) {
      setError('Please enter a conversation subject.');
      return;
    }
    setCreatingThread(true);
    try {
      const endpoint = isAdminMode ? '/api/admin/support/threads' : '/api/support/threads';
      const payload = isAdminMode
        ? {
            user_id: newTargetUserId,
            subject: newSubject.trim(),
            category: newCategory,
            initial_message: newMessage.trim(),
          }
        : {
            subject: newSubject.trim(),
            category: newCategory,
            initial_message: newMessage.trim(),
          };
      const res = await apiFetch<{ thread: SupportThread }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res?.thread) {
        setThreads((prev) =>
          prev.some((t) => t.id === res.thread.id) ? prev : [res.thread, ...prev]
        );
        setSelectedThreadId(res.thread.id);
      }
      setShowNewModal(false);
      setNewSubject('');
      setNewMessage('');
      setNewCategory('GENERAL');
    } catch (err: any) {
      setError(err?.message || 'Unable to start support conversation.');
    } finally {
      setCreatingThread(false);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeThread || sending) return;
    const text = draftText.trim();
    if (!text && !draftImage) return;

    setSending(true);
    setError(null);
    try {
      const res = await apiFetch<{ thread: SupportThread; message: SupportMessage }>(
        `/api/support/threads/${activeThread.id}/messages`,
        {
          method: 'POST',
          body: JSON.stringify({
            body: text,
            ...(draftImage ? { attachment_data: draftImage } : {}),
          }),
        }
      );
      setDraftText('');
      setDraftImage(null);
      if (res?.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
      if (res?.thread) {
        setThreads((prev) => {
          const next = prev.map((t) => (t.id === res.thread.id ? res.thread : t));
          return [...next].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
        });
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!activeThread || updatingStatus) return;
    const nextStatus = activeThread.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED';
    setUpdatingStatus(true);
    setError(null);
    try {
      const res = await apiFetch<{ thread: SupportThread; message?: SupportMessage }>(
        `/api/support/threads/${activeThread.id}/status`,
        {
          method: 'POST',
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      if (res?.thread) {
        setThreads((prev) => prev.map((t) => (t.id === res.thread.id ? res.thread : t)));
      }
      if (res?.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === res.message!.id) ? prev : [...prev, res.message!]
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to update conversation status.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const totalUnread = computeUnreadTotal(threads);

  return (
    <div className="space-y-4">
      {/* Top Header Strip */}
      <div className="bg-[#0a0a0a] border border-[#262626] rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#F0B90B]/10 border border-[#F0B90B]/25 flex items-center justify-center shrink-0">
            <Headphones className="w-5 h-5 text-[#F0B90B]" />
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-bold text-[#E2E2EA]">
                {isAdminMode ? 'Admin Support Chat Center' : 'User-to-Admin Support Chat Center'}
              </h2>
              {totalUnread > 0 && (
                <span className="px-2 py-0.5 text-xs font-semibold font-mono-tabular bg-[#F0B90B]/15 text-[#F0B90B] border border-[#F0B90B]/30 rounded-md">
                  {totalUnread} unread
                </span>
              )}
            </div>
            <p className="text-xs text-[#9B8F79] mt-0.5">
              {isAdminMode
                ? 'Respond in real time to user inquiries, deposit/withdrawal checks, KYC questions, and P2P appeals.'
                : 'Direct real-time chat with Nepefy Support Administrators for deposits, withdrawals, P2P disputes, and account help.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isAdminMode && (
            <div className="inline-flex items-center p-1 rounded-lg bg-[#171717] border border-[#262626]">
              <button
                type="button"
                onClick={() => setAdminView('TICKETS')}
                className={`inline-flex min-h-[44px] items-center px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  adminView === 'TICKETS'
                    ? 'bg-[#262626] text-[#F0B90B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                User Tickets{totalUnread > 0 ? ` (${totalUnread})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setAdminView('INQUIRIES')}
                className={`inline-flex min-h-[44px] items-center px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  adminView === 'INQUIRIES'
                    ? 'bg-[#262626] text-[#F0B90B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                Guest Inquiries{openInquiriesCount > 0 ? ` (${openInquiriesCount})` : ''}
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => (isAdminMode && adminView === 'INQUIRIES' ? fetchInquiries() : fetchThreads())}
            disabled={refreshing || loadingInquiries}
            className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#E2E2EA] bg-[#171717] border border-[#262626] hover:bg-[#262626] hover:border-[#4A4D55] rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing || loadingInquiries ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {(!isAdminMode || adminView === 'TICKETS') && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                if (isAdminMode && !newTargetUserId && selectableUsers.length > 0) {
                  setNewTargetUserId(selectableUsers[0].value);
                }
                setShowNewModal(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#000000] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isAdminMode ? 'Message a User' : 'New Support Chat'}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b] text-xs px-4 py-2.5 rounded-lg flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="font-semibold hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {isAdminMode && adminView === 'INQUIRIES' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden min-h-[580px] lg:h-[640px]">
          <aside className="lg:col-span-4 lg:order-2 border-t lg:border-t-0 lg:border-l border-[#262626] flex flex-col bg-[#0d0d0d] min-h-[260px] lg:min-h-0">
            <div className="p-3.5 border-b border-[#262626] space-y-2.5 bg-[#0a0a0a]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={inquirySearch}
                  onChange={(e) => setInquirySearch(e.target.value)}
                  placeholder="Search INQ ID, guest name, email..."
                  className="w-full h-9 pl-8 pr-3 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
              </div>

              <div className="flex items-center gap-1 bg-[#171717] p-1 rounded-lg border border-[#262626]">
                {(['ALL', 'OPEN', 'RESOLVED'] as const).map((tabKey) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setInquiryFilter(tabKey)}
                    className={`flex min-h-[44px] flex-1 items-center justify-center py-1 text-xs font-medium rounded-md transition-colors ${
                      inquiryFilter === tabKey
                        ? 'bg-[#262626] text-[#F0B90B] font-semibold'
                        : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                    }`}
                  >
                    {tabKey === 'ALL' ? 'All' : tabKey === 'OPEN' ? 'Open' : 'Resolved'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#262626]">
              {loadingInquiries ? (
                <div className="p-6 text-center text-xs text-[#9B8F79]">Loading guest inquiries...</div>
              ) : filteredInquiries.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <Mail className="w-7 h-7 text-[#4A4D55] mx-auto" />
                  <div className="text-xs font-medium text-[#E2E2EA]">No guest inquiries found</div>
                  <p className="text-xs text-[#9B8F79]">
                    Submissions from the landing page Direct Support Desk appear here in real time.
                  </p>
                </div>
              ) : (
                filteredInquiries.map((inq) => {
                  const active = inq.id === selectedInquiryId;
                  return (
                    <button
                      key={inq.id}
                      type="button"
                      onClick={() => setSelectedInquiryId(inq.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors space-y-1 ${
                        active ? 'bg-[#171717]' : 'hover:bg-[#0a0a0a]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#E2E2EA] truncate">
                          {inq.first_name} {inq.last_name}
                        </span>
                        <span className="text-xs text-[#9B8F79] font-mono-tabular shrink-0">
                          {new Date(inq.created_at).toLocaleDateString()}
                        </span>
                      </div>
                      <div className="text-xs text-[#D3C5AC] truncate">{inq.email}</div>
                      <div className="text-xs text-[#9B8F79] truncate">{inq.message}</div>
                      <div className="flex items-center justify-between pt-0.5 text-xs">
                        <span className="font-mono-tabular text-[#9B8F79]">{inq.id}</span>
                        <span
                          className={`font-semibold ${
                            inq.status === 'RESOLVED' ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                          }`}
                        >
                          {inq.status}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          <section className="lg:col-span-8 lg:order-1 flex flex-col bg-[#000000] min-h-[420px] lg:min-h-0">
            {!activeInquiry ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
                <div className="w-12 h-12 rounded-xl bg-[#171717] border border-[#262626] flex items-center justify-center">
                  <Mail className="w-6 h-6 text-[#9B8F79]" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#E2E2EA]">Select a Guest Inquiry</h3>
                  <p className="text-xs text-[#9B8F79] mt-1 max-w-sm">
                    Review visitor questions submitted via the landing page, copy their contact email, or mark inquiries resolved.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col justify-between p-6 overflow-y-auto space-y-5">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#262626]">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-[#E2E2EA]">
                          {activeInquiry.first_name} {activeInquiry.last_name}
                        </h3>
                        <span
                          className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${
                            activeInquiry.status === 'RESOLVED'
                              ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#3FE397]'
                              : 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#F0B90B]'
                          }`}
                        >
                          {activeInquiry.status}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#9B8F79]">
                        <span className="font-mono-tabular text-[#D3C5AC]">{activeInquiry.id}</span>
                        <span>·</span>
                        <span>{formatDateTime(activeInquiry.created_at)}</span>
                        {activeInquiry.ip_address && (
                          <>
                            <span>·</span>
                            <span className="font-mono-tabular">IP: {activeInquiry.ip_address}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(activeInquiry.email);
                          setCopiedInquiryEmail(true);
                          setTimeout(() => setCopiedInquiryEmail(false), 1800);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#171717] hover:bg-[#262626] border border-[#262626] text-[#E2E2EA] rounded-lg"
                      >
                        {copiedInquiryEmail ? (
                          <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-[#9B8F79]" />
                        )}
                        <span>{activeInquiry.email}</span>
                      </button>
                      <a
                        href={`mailto:${encodeURIComponent(activeInquiry.email)}?subject=${encodeURIComponent(`Re: Nepefy Support Inquiry (${activeInquiry.id})`)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] rounded-lg"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Reply via Email</span>
                      </a>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-4 space-y-2">
                    <div className="text-xs font-semibold text-[#9B8F79]">Visitor Message</div>
                    <p className="text-xs sm:text-sm text-[#E2E2EA] leading-relaxed whitespace-pre-wrap">
                      {activeInquiry.message}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-medium text-[#D3C5AC]">
                      Internal Admin Note
                    </label>
                    <textarea
                      rows={4}
                      value={inquiryAdminNote}
                      onChange={(e) => setInquiryAdminNote(e.target.value)}
                      placeholder="Record follow-up notes or email response details..."
                      className="w-full p-3 text-xs bg-[#0a0a0a] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-xl focus:outline-none focus:border-[#F0B90B] resize-none"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-[#262626] flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-[#9B8F79]">
                    Last updated {formatDateTime(activeInquiry.updated_at)}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingInquiry}
                      onClick={() => handleUpdateInquiryStatus(activeInquiry.status)}
                      className="px-3.5 py-2 text-xs font-medium border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] rounded-lg"
                    >
                      Save Note
                    </button>
                    <button
                      type="button"
                      disabled={savingInquiry}
                      onClick={() =>
                        handleUpdateInquiryStatus(activeInquiry.status === 'RESOLVED' ? 'OPEN' : 'RESOLVED')
                      }
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg transition-colors ${
                        activeInquiry.status === 'RESOLVED'
                          ? 'border border-[#262626] bg-[#171717] text-[#E2E2EA] hover:bg-[#262626]'
                          : 'bg-[#3FE397] hover:bg-[#3FE397]/90 text-[#000000]'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>
                        {activeInquiry.status === 'RESOLVED' ? 'Reopen Inquiry' : 'Mark Resolved'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        <>
      {/* Split 2-Column Chat Workspace: Active Conversation Left (8), Thread Inbox Right (4) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden min-h-[580px] lg:h-[640px]">
        {/* Right Sidebar: Thread Inbox */}
        <aside className="lg:col-span-4 lg:order-2 border-t lg:border-t-0 lg:border-l border-[#262626] flex flex-col bg-[#0d0d0d] min-h-[260px] lg:min-h-0">
          <div className="p-3.5 border-b border-[#262626] space-y-2.5 bg-[#0a0a0a]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isAdminMode
                    ? 'Search Ticket ID (SUP-...), user, UID, subject...'
                    : 'Search by Ticket ID (SUP-...) or subject...'
                }
                className="w-full h-9 pl-8 pr-3 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>

            <div className="flex items-center gap-1 bg-[#171717] p-1 rounded-lg border border-[#262626]">
              {(isAdminMode
                ? (['ALL', 'UNREAD', 'OPEN', 'RESOLVED'] as const)
                : (['ALL', 'OPEN', 'RESOLVED'] as const)
              ).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setStatusFilter(tabKey)}
                  className={`flex min-h-[44px] flex-1 items-center justify-center py-1 text-xs font-medium rounded-md transition-colors ${
                    statusFilter === tabKey
                      ? 'bg-[#262626] text-[#F0B90B] font-semibold'
                      : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                  }`}
                >
                  {tabKey === 'ALL'
                    ? 'All'
                    : tabKey === 'UNREAD'
                    ? 'Unread'
                    : tabKey === 'OPEN'
                    ? 'Open'
                    : 'Resolved'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-[#262626]">
            {loadingThreads ? (
              <div className="p-6 text-center text-xs text-[#9B8F79]">Loading conversations...</div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageSquare className="w-7 h-7 text-[#4A4D55] mx-auto" />
                <div className="text-xs font-medium text-[#E2E2EA]">No conversations found</div>
                <p className="text-xs text-[#9B8F79]">
                  {isAdminMode
                    ? 'User support messages will appear here immediately.'
                    : 'Start a new support chat to talk directly with an administrator.'}
                </p>
              </div>
            ) : (
              filteredThreads.map((t) => {
                const active = t.id === selectedThreadId;
                const unread = isAdminMode ? Number(t.admin_unread || 0) : Number(t.user_unread || 0);
                const initials = (t.user_name || 'U')
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0]?.toUpperCase())
                  .join('') || 'U';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedThreadId(t.id)}
                    className={`w-full text-left px-4 py-3.5 transition-colors flex items-start gap-3 ${
                      active ? 'bg-[#171717]' : 'hover:bg-[#0a0a0a]'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-lg border border-[#262626] bg-[#171717] flex items-center justify-center shrink-0 text-xs font-bold text-[#E2E2EA] overflow-hidden">
                      {isAdminMode ? (
                        t.user_avatar_url ? (
                          <img src={t.user_avatar_url} alt={t.user_name} className="w-full h-full object-cover" />
                        ) : (
                          initials
                        )
                      ) : (
                        <ShieldCheck className="w-4 h-4 text-[#F0B90B]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#E2E2EA] truncate">
                          {isAdminMode ? t.user_name || t.user_email : t.subject}
                        </span>
                        <span className="text-xs text-[#9B8F79] font-mono-tabular shrink-0">
                          {new Date(t.updated_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs font-mono-tabular text-[#9B8F79]">
                        <span className="text-[#9B8F79] font-sans">Ticket ID:</span>
                        <span className="font-semibold text-[#D3C5AC] truncate">{t.id}</span>
                      </div>

                      {isAdminMode && (
                        <div className="text-xs font-medium text-[#D3C5AC] truncate">{t.subject}</div>
                      )}

                      <div className="text-xs text-[#9B8F79] truncate">
                        {t.last_message || 'No messages yet'}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="px-1.5 py-0.5 rounded bg-[#171717] border border-[#262626] text-[#D3C5AC] font-medium">
                            {CATEGORY_LABELS[t.category] || t.category}
                          </span>
                          <span
                            className={`font-semibold ${
                              t.status === 'RESOLVED' ? 'text-[#3FE397]' : 'text-[#F0B90B]'
                            }`}
                          >
                            {t.status}
                          </span>
                        </div>
                        {unread > 0 && (
                          <span className="px-1.5 py-0.5 text-xs font-bold font-mono-tabular bg-[#F0B90B] text-[#000000] rounded-md">
                            {unread}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Left Pane: Active Conversation */}
        <section className="lg:col-span-8 lg:order-1 flex flex-col bg-[#000000] min-h-[420px] lg:min-h-0">
          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-[#171717] border border-[#262626] flex items-center justify-center">
                <MessageSquare className="w-6 h-6 text-[#9B8F79]" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#E2E2EA]">Select or Start a Conversation</h3>
                <p className="text-xs text-[#9B8F79] mt-1 max-w-sm">
                  {isAdminMode
                    ? 'Choose any user support ticket in the thread inbox on the right or click "Message a User" to start a live chat.'
                    : 'Choose an existing conversation in the thread inbox on the right or click "New Support Chat" to message an admin.'}
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Conversation Header */}
              <div className="px-5 py-3.5 border-b border-[#262626] flex flex-wrap items-center justify-between gap-3 bg-[#0a0a0a]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-[#E2E2EA] truncate">{activeThread.subject}</h3>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeThread.id);
                        setCopiedTicketId(true);
                        setTimeout(() => setCopiedTicketId(false), 1800);
                      }}
                      title="Copy Ticket ID"
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-mono-tabular bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] border border-[#262626] rounded-md transition-colors"
                    >
                      <span className="font-sans text-[#9B8F79]">Ticket ID:</span>
                      <span className="font-semibold text-[#E2E2EA]">{activeThread.id}</span>
                      {copiedTicketId ? (
                        <Check className="w-3 h-3 text-[#3FE397]" />
                      ) : (
                        <Copy className="w-3 h-3 text-[#9B8F79]" />
                      )}
                    </button>
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-md border ${
                        activeThread.status === 'RESOLVED'
                          ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#3FE397]'
                          : 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#F0B90B]'
                      }`}
                    >
                      {activeThread.status}
                    </span>
                  </div>
                  <div className="text-xs text-[#9B8F79] mt-0.5 flex flex-wrap items-center gap-2">
                    {isAdminMode ? (
                      <>
                        <span className="font-medium text-[#D3C5AC]">{activeThread.user_name}</span>
                        <span>·</span>
                        <span>{activeThread.user_email}</span>
                        <span>·</span>
                        <span className="font-mono-tabular">UID: {activeThread.user_uid || activeThread.user_id}</span>
                        <span>·</span>
                        <span className="font-mono-tabular text-[#D3C5AC]">
                          Balance: ${formatUsd(Number(activeThread.user_main_balance || 0))}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1 text-[#3FE397] font-medium">
                          <ShieldCheck className="w-3.5 h-3.5" /> Nepefy Official Support Desk
                        </span>
                        <span>·</span>
                        <span>Category: {CATEGORY_LABELS[activeThread.category] || activeThread.category}</span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={handleToggleStatus}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    activeThread.status === 'RESOLVED'
                      ? 'border-[#262626] bg-[#171717] text-[#E2E2EA] hover:bg-[#262626]'
                      : 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397] hover:bg-[#3FE397]/20'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{activeThread.status === 'RESOLVED' ? 'Reopen Chat' : 'Mark Resolved'}</span>
                </button>
              </div>

              {/* Message Feed */}
              <div
                ref={chatScrollRef}
                className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#000000]"
              >
                {loadingMessages ? (
                  <div className="text-center py-10 text-xs text-[#9B8F79]">Loading chat history...</div>
                ) : messages.length === 0 ? (
                  <div className="text-center py-10 text-xs text-[#9B8F79]">
                    No messages yet. Send the first message below.
                  </div>
                ) : (
                  messages.map((m) => {
                    if (m.sender_role === 'SYSTEM') {
                      return (
                        <div key={m.id} className="flex justify-center my-1">
                          <div className="px-3 py-1.5 rounded-lg bg-[#0a0a0a] border border-[#262626] text-xs text-[#9B8F79] text-center max-w-md">
                            {m.body}
                          </div>
                        </div>
                      );
                    }

                    const isMine = isAdminMode ? m.sender_role === 'ADMIN' : m.sender_role === 'USER';
                    return (
                      <div key={m.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                        <div className="flex items-center gap-1.5 mb-1 px-1 text-xs text-[#9B8F79]">
                          <span className="font-semibold text-[#D3C5AC]">
                            {m.sender_role === 'ADMIN'
                              ? `${m.sender_name || 'Administrator'} · Admin`
                              : m.sender_name || 'User'}
                          </span>
                          <span>·</span>
                          <span className="font-mono-tabular text-[#9B8F79]">{formatDateTime(m.created_at)}</span>
                        </div>

                        <div
                          className={`max-w-[80%] rounded-xl px-3.5 py-2.5 text-xs space-y-2 ${
                            isMine
                              ? 'bg-[#F0B90B] text-[#000000] font-medium'
                              : m.sender_role === 'ADMIN'
                              ? 'bg-[#0a0a0a] border border-[#F0B90B]/35 text-[#E2E2EA]'
                              : 'bg-[#171717] border border-[#262626] text-[#E2E2EA]'
                          }`}
                        >
                          {m.body && <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>}
                          {m.attachment_data && (
                            <button
                              type="button"
                              onClick={() => setPreviewImg(m.attachment_data || null)}
                              className="block border border-[#262626] rounded-lg overflow-hidden bg-[#000000]"
                            >
                              <img
                                src={m.attachment_data}
                                alt="Chat attachment"
                                className="max-h-48 object-contain"
                              />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Message Composer */}
              <form
                onSubmit={handleSendMessage}
                className="p-3.5 border-t border-[#262626] bg-[#0a0a0a] space-y-2.5"
              >
                {draftImage && (
                  <div className="flex items-center gap-3 p-2 bg-[#171717] border border-[#262626] rounded-lg">
                    <img src={draftImage} alt="Attachment preview" className="h-12 w-12 object-cover rounded border border-[#262626]" />
                    <span className="text-xs text-[#D3C5AC] flex-1">Screenshot ready to send</span>
                    <button
                      type="button"
                      onClick={() => setDraftImage(null)}
                      className="p-1 text-[#9B8F79] hover:text-[#E2E2EA]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach screenshot"
                    className="h-10 w-10 shrink-0 inline-flex items-center justify-center border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#D3C5AC] rounded-lg transition-colors"
                  >
                    <ImagePlus className="w-4 h-4" />
                  </button>

                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder={
                      isAdminMode
                        ? 'Write a reply to the user...'
                        : 'Type your message to Support Admin...'
                    }
                    className="flex-1 h-10 px-3.5 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />

                  <button
                    type="submit"
                    disabled={sending || (!draftText.trim() && !draftImage)}
                    className="h-10 px-4 inline-flex items-center gap-1.5 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-50 text-[#000000] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'Sending...' : 'Send'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>
        </>
      )}

      {/* Modal: Start New Conversation */}
      {showNewModal && (
        <div
          onClick={() => !creatingThread && setShowNewModal(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0a0a0a] border border-[#262626] rounded-xl max-w-md w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 sm:p-6 space-y-4 shadow-2xl my-auto"
          >
            <div className="flex items-center justify-between border-b border-[#262626] pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#E2E2EA]">
                  {isAdminMode ? 'Start Direct Chat with User' : 'New Support Conversation'}
                </h3>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  {isAdminMode
                    ? 'Send a direct real-time support message to any registered account.'
                    : 'Describe your issue and our admin support team will respond in real time.'}
                </p>
              </div>
              <button
                type="button"
                disabled={creatingThread}
                onClick={() => setShowNewModal(false)}
                aria-label="Close new conversation"
                className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA] rounded-md shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateThread} className="space-y-3.5">
              {isAdminMode && (
                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Select User</label>
                  <SelectDropdown
                    value={newTargetUserId}
                    onChange={(val) => setNewTargetUserId(val)}
                    options={
                      selectableUsers.length > 0
                        ? selectableUsers
                        : [{ value: '', label: 'No registered users found' }]
                    }
                    buttonClassName="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg text-[#E2E2EA]"
                    menuClassName="max-h-60 overflow-y-auto"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Topic Category</label>
                <SelectDropdown
                  value={newCategory}
                  onChange={(val) => setNewCategory(val)}
                  options={CATEGORY_OPTIONS}
                  buttonClassName="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] rounded-lg text-[#E2E2EA]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Subject</label>
                <input
                  type="text"
                  required
                  value={newSubject}
                  onChange={(e) => setNewSubject(e.target.value)}
                  placeholder="e.g., Deposit TrxID verification or P2P order help"
                  className="w-full h-9 px-3 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#D3C5AC] mb-1">Message</label>
                <textarea
                  rows={3}
                  required
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  placeholder="Write your message..."
                  className="w-full p-3 text-xs bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B] resize-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={creatingThread}
                  onClick={() => setShowNewModal(false)}
                  className="px-4 min-h-[44px] text-xs font-medium border border-[#262626] bg-[#171717] rounded-lg text-[#D3C5AC] hover:text-[#E2E2EA] hover:bg-[#262626]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingThread}
                  className="px-4 min-h-[44px] text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] rounded-lg"
                >
                  {creatingThread ? 'Starting...' : 'Start Chat'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Image Preview Lightbox */}
      {previewImg && (
        <div
          onClick={() => setPreviewImg(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0a0a0a] border border-[#262626] rounded-xl max-w-2xl w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-4 space-y-3 my-auto"
          >
            <div className="flex items-center justify-between border-b border-[#262626] pb-2">
              <span className="text-xs font-semibold text-[#E2E2EA]">Attachment Preview</span>
              <button
                type="button"
                onClick={() => setPreviewImg(null)}
                aria-label="Close attachment preview"
                className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA] rounded shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewImg}
              alt="Full size attachment"
              className="w-full max-h-[65dvh] object-contain rounded-lg border border-[#262626] bg-[#000000]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
