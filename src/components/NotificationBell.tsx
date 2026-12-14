import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell } from 'lucide-react';
import { formatDateTime } from '../lib/api';
import {
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  showBrowserNotification,
  type BrowserNotificationPermission,
} from '../lib/browserNotifications';
import {
  isNotificationSoundEnabled,
  playNotificationSound,
  setNotificationSoundEnabled,
  unlockNotificationAudio,
} from '../lib/sound';
import type { UserNotification } from '../types';
import { NepefyMark } from './NepefyLogo';

interface NotificationBellProps {
  notifications: UserNotification[];
  unreadCount: number;
  onMarkRead: (id?: string) => Promise<void>;
  onNavigateTab: (tab: string) => void;
  onOpen?: () => void;
}

type NotifFilter = 'unread' | 'read';

function matchesReadFilter(isRead: number, filter: NotifFilter): boolean {
  return filter === 'unread' ? isRead === 0 : isRead !== 0;
}

function getCategoryMeta(category: UserNotification['category']): { icon: string; tint: string; dot: string } {
  switch (category) {
    case 'PRICE_ALERT':
      return { icon: 'trending_up', tint: 'bg-[#3FE397]/15 text-[#3FE397]', dot: 'bg-[#3FE397]' };
    case 'TRADING':
      return { icon: 'task_alt', tint: 'bg-[#F0B90B]/15 text-[#F0B90B]', dot: 'bg-[#F0B90B]' };
    case 'P2P':
      return { icon: 'swap_horiz', tint: 'bg-sky-400/15 text-sky-400', dot: 'bg-sky-400' };
    case 'FUNDING':
      return { icon: 'account_balance_wallet', tint: 'bg-[#00C77E]/20 text-[#3FE397]', dot: 'bg-[#3FE397]' };
    case 'STAKING':
      return { icon: 'savings', tint: 'bg-sky-400/15 text-sky-400', dot: 'bg-sky-400' };
    case 'REWARDS':
      return { icon: 'rocket_launch', tint: 'bg-[#F0B90B]/15 text-[#F0B90B]', dot: 'bg-[#F0B90B]' };
    case 'KYC':
      return { icon: 'badge', tint: 'bg-[#F0B90B]/15 text-[#F0B90B]', dot: 'bg-[#F0B90B]' };
    case 'SECURITY':
      return { icon: 'security_update_warning', tint: 'bg-[#ff3b3b]/15 text-[#ff3b3b]', dot: 'bg-[#ff3b3b]' };
    default:
      return { icon: 'notifications', tint: 'bg-[#262626] text-[#9B8F79]', dot: 'bg-[#9B8F79]' };
  }
}

function fmtClockTime(d: Date): string {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function getDayInfo(iso: string): { bucket: string; timeLabel: string; dateLabel: string } {
  const d = new Date(iso);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  const dateLabel = d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  if (diffDays <= 0) return { bucket: 'TODAY', timeLabel: fmtClockTime(d), dateLabel };
  if (diffDays === 1) return { bucket: 'YESTERDAY', timeLabel: `Yesterday ${fmtClockTime(d)}`, dateLabel };
  return { bucket: dateLabel.toUpperCase(), timeLabel: formatDateTime(iso), dateLabel };
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  notifications,
  unreadCount,
  onMarkRead,
  onNavigateTab,
  onOpen,
}) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotifFilter>('unread');
  const [browserPermission, setBrowserPermission] = useState<BrowserNotificationPermission>(() =>
    getBrowserNotificationPermission()
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isNotificationSoundEnabled());

  useEffect(() => {
    if (open) setBrowserPermission(getBrowserNotificationPermission());
  }, [open]);

  const previewNotificationSound = () => {
    if (getBrowserNotificationPermission() === 'granted') {
      void showBrowserNotification({
        id: `preview-${Date.now()}`,
        user_id: '',
        category: 'SYSTEM',
        title: 'Nepefy alerts on',
        message: 'New alerts will play your phone default notification sound.',
        link_tab: 'overview',
        is_read: 0,
        created_at: new Date().toISOString(),
      });
    } else {
      playNotificationSound('success');
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      unlockNotificationAudio();
      window.setTimeout(previewNotificationSound, 30);
    }
  };

  const handleEnableAlerts = async () => {
    unlockNotificationAudio();
    const result = await requestBrowserNotificationPermission();
    setBrowserPermission(result);
    if (result === 'granted') previewNotificationSound();
  };
  const [markingAll, setMarkingAll] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (containerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const mq = window.matchMedia('(max-width: 639px)');
    if (!mq.matches) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Mobile: make the notification panel participate in browser/app back/forward navigation.
  const overlayHistoryRef = useRef<'idle' | 'pushed'>('idle');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    if (!mq.matches) return;

    const cur = (window.history.state || {}) as { nepefyOverlay?: string };

    if (open) {
      if (cur.nepefyOverlay !== 'notifications') {
        window.history.pushState({ ...window.history.state, nepefyOverlay: 'notifications' }, '', window.location.href);
      }
      overlayHistoryRef.current = 'pushed';
    } else {
      if (overlayHistoryRef.current === 'pushed' && cur.nepefyOverlay === 'notifications') {
        overlayHistoryRef.current = 'idle';
        window.history.back();
      } else {
        overlayHistoryRef.current = 'idle';
      }
    }
  }, [open]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    if (!mq.matches) return;
    const onPopState = (e: PopStateEvent) => {
      const st = (e.state || {}) as { nepefyOverlay?: string };
      if (st.nepefyOverlay === 'notifications') {
        overlayHistoryRef.current = 'pushed';
        setOpen(true);
      } else if (overlayHistoryRef.current === 'pushed') {
        overlayHistoryRef.current = 'idle';
        setOpen(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleMarkAll = async () => {
    if (unreadCount <= 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await onMarkRead();
    } finally {
      setMarkingAll(false);
    }
  };

  const handleItemClick = async (item: UserNotification) => {
    if (item.is_read === 0) {
      await onMarkRead(item.id).catch(() => {});
    }
    if (item.link_tab) {
      onNavigateTab(item.link_tab);
    }
    setOpen(false);
  };

  const counts = useMemo(() => {
    const unread = notifications.filter((n) => n.is_read === 0).length;
    return { unread, read: notifications.length - unread };
  }, [notifications]);

  const filtered = useMemo(
    () => notifications.filter((n) => matchesReadFilter(n.is_read, filter)),
    [notifications, filter]
  );

  const feedGroups = useMemo(() => {
    const groups: { key: string; bucket: string; dateLabel: string; items: UserNotification[] }[] = [];
    const index = new Map<string, number>();
    for (const item of filtered) {
      const info = getDayInfo(item.created_at);
      const key = `${info.bucket}|${info.dateLabel}`;
      let gi = index.get(key);
      if (gi === undefined) {
        gi = groups.length;
        index.set(key, gi);
        groups.push({ key, bucket: info.bucket, dateLabel: info.dateLabel, items: [] });
      }
      groups[gi].items.push(item);
    }
    return groups;
  }, [filtered]);

  const chipClass = (active: boolean) =>
    `flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors ${
      active ? 'bg-[#ffd87f] text-[#3f2e00]' : 'bg-[#171717] text-[#d3c5ac] hover:bg-[#262626]'
    }`;

  const panel = (
    <div
      ref={panelRef}
      data-notif-panel
      className="fixed inset-0 z-[80] overflow-y-auto bg-[#0d0d0d] text-left sm:inset-auto sm:right-3 sm:top-[68px] sm:max-h-[80vh] sm:w-[440px] sm:rounded-2xl sm:border sm:border-[#262626] sm:bg-[#0a0a0a] sm:shadow-2xl"
    >
      {/* Mobile header */}
      <div className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-[#262626] bg-[#0d0d0d]/95 px-3 backdrop-blur-md sm:hidden">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            aria-label="Close notifications"
            onClick={() => setOpen(false)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#e2e2ea] transition-colors hover:text-[#F0B90B]"
          >
            <span className="material-symbols-outlined text-[22px]">arrow_back</span>
          </button>
          <div className="min-w-0">
            <h3 className="flex min-w-0 items-center gap-1.5 text-[16px] font-semibold text-on-surface">
              <NepefyMark size={18} />
              <span className="truncate">Nepefy Exchange</span>
            </h3>
            <p className="truncate text-[11px] text-[#9B8F79]">
              Notifications{unreadCount > 0 ? ` · ${unreadCount} unread` : ''}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={unreadCount <= 0 || markingAll}
          onClick={handleMarkAll}
          className="shrink-0 rounded-full px-2.5 py-1.5 text-[12px] font-medium text-[#F0B90B] transition-colors hover:bg-[#171717] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {markingAll ? 'Marking...' : 'Mark all read'}
        </button>
      </div>

      <div className="px-3 pb-6 pt-3 sm:px-4 sm:pb-8 sm:pt-4">
        {/* Desktop title row */}
        <div className="mb-3 hidden items-center justify-between gap-3 sm:flex">
          <div className="flex min-w-0 items-center gap-2">
            <NepefyMark size={24} />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-[#E2E2EA]">Nepefy Exchange</h3>
              <p className="mt-0.5 text-xs font-mono-tabular text-[#9B8F79]">
                Notification &amp; Alert Center ·{' '}
                {unreadCount > 0 ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}` : 'All caught up'}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close notifications"
            onClick={() => setOpen(false)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#9B8F79] transition-colors hover:bg-[#262626] hover:text-[#E2E2EA]"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Unread ribbon (desktop) */}
        <div className="mb-3 hidden items-center justify-between px-0.5 sm:mb-4 sm:flex">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#F0B90B]" />
            <span className="text-[11px] font-medium tracking-wide text-on-surface-variant">
              {unreadCount} Unread
            </span>
          </div>
          <button
            type="button"
            disabled={unreadCount <= 0 || markingAll}
            onClick={handleMarkAll}
            className="flex items-center gap-1.5 rounded-full bg-[#171717] px-2.5 py-1 text-[11px] font-medium text-on-surface transition-colors hover:bg-[#262626] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="material-symbols-outlined text-[16px] text-[#F0B90B]">done_all</span>
            <span>{markingAll ? 'Marking...' : 'Mark all as read'}</span>
          </button>
        </div>

        {/* Sound + system notification controls */}
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#262626] bg-[#0d0d0d] px-3 py-2.5">
          <button
            type="button"
            onClick={handleToggleSound}
            aria-pressed={soundEnabled}
            className="flex items-center gap-2 text-[12px] font-medium text-on-surface transition-opacity active:opacity-70"
          >
            <span className="material-symbols-outlined text-[18px] leading-none text-[#F0B90B]">
              {soundEnabled ? 'volume_up' : 'volume_off'}
            </span>
            <span>Notification sound</span>
            <span
              aria-hidden="true"
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${soundEnabled ? 'bg-[#F0B90B]' : 'bg-[#262626]'}`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${soundEnabled ? 'left-[18px]' : 'left-0.5'}`}
              />
            </span>
          </button>

          {browserPermission === 'default' && (
            <button
              type="button"
              onClick={handleEnableAlerts}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-[#F0B90B] px-3 py-1.5 text-[11px] font-semibold text-[#000000] transition-colors hover:bg-[#FFD87F]"
            >
              <span className="material-symbols-outlined text-[14px] leading-none">notifications_active</span>
              Enable alerts
            </button>
          )}
          {browserPermission === 'granted' && (
            <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-medium text-secondary">
              <span className="material-symbols-outlined text-[14px] leading-none">check_circle</span>
              Alerts on
            </span>
          )}
          {browserPermission === 'denied' && (
            <span className="ml-auto text-[11px] font-medium text-on-surface-variant">
              Alerts blocked in browser settings
            </span>
          )}
        </div>

        {/* Filter chips */}
        <div
          className="-mx-4 mb-5 flex items-center gap-2 overflow-x-auto px-4 py-0.5"
          style={{ scrollbarWidth: 'none' }}
        >
          <button type="button" onClick={() => setFilter('unread')} className={chipClass(filter === 'unread')}>
            <span className="h-1.5 w-1.5 rounded-full bg-[#F0B90B]" />
            <span>Unread ({counts.unread})</span>
          </button>
          <button type="button" onClick={() => setFilter('read')} className={chipClass(filter === 'read')}>
            <span className="material-symbols-outlined text-[15px]">done_all</span>
            <span>Read ({counts.read})</span>
          </button>
        </div>

        {/* Notifications feed */}
        {notifications.length === 0 ? (
          <div className="rounded-xl border border-[#262626] bg-[#0d0d0d] px-4 py-10 text-center">
            <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-[#171717]">
              <span className="material-symbols-outlined text-[28px] text-on-surface-variant">notifications_off</span>
            </div>
            <h4 className="mb-1 text-[15px] font-semibold text-on-surface">No notifications yet</h4>
            <p className="mx-auto max-w-xs text-[12px] leading-relaxed text-on-surface-variant">
              Deposits, stake yields, KYC reviews, and trade settlements will appear here.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-[#262626] bg-[#0d0d0d] px-4 py-10 text-center">
            <div className="mx-auto mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-[#171717]">
              <span className="material-symbols-outlined text-[28px] text-on-surface-variant">notifications_off</span>
            </div>
            <h4 className="mb-1 text-[15px] font-semibold text-on-surface">
              {filter === 'unread' ? 'No Unread Notifications' : 'No Read Notifications'}
            </h4>
            <p className="mx-auto max-w-xs text-[12px] leading-relaxed text-on-surface-variant">
              {filter === 'unread'
                ? 'You are all caught up. New events will appear here in real time.'
                : 'Notifications you mark as read will appear here.'}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {feedGroups.map((group) => (
              <div key={group.key} className="flex flex-col gap-2">
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[12px] font-bold uppercase tracking-wider text-on-surface">
                    {group.bucket} • {group.items.length} Notification{group.items.length === 1 ? '' : 's'}
                  </span>
                  <span className="text-[11px] text-on-surface-variant">{group.dateLabel}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {group.items.map((n) => {
                    const meta = getCategoryMeta(n.category);
                    const isUnread = n.is_read === 0;
                    return (
                      <article
                        key={n.id}
                        onClick={() => handleItemClick(n)}
                        className="cursor-pointer rounded-xl border border-[#262626] bg-[#0d0d0d] p-3.5 transition-colors hover:bg-[#111111]"
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${meta.tint}`}
                          >
                            <span
                              className="material-symbols-outlined text-[20px]"
                              style={n.category === 'PRICE_ALERT' ? { fontVariationSettings: "'FILL' 1" } : undefined}
                            >
                              {meta.icon}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <h4 className="truncate text-[15px] font-semibold leading-tight text-on-surface">
                                {n.title}
                              </h4>
                              {isUnread && <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`} />}
                            </div>
                            <p className="mt-0.5 text-[13px] leading-relaxed text-on-surface-variant">{n.message}</p>
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-end gap-1 pt-0.5 text-[11px] text-on-surface-variant">
                          <span className="material-symbols-outlined shrink-0 text-[14px]">schedule</span>
                          <span className="truncate">{getDayInfo(n.created_at).timeLabel}</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const unreadBadge = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) onOpen?.();
        }}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
        title="Notifications"
        className="relative inline-flex h-11 min-h-[44px] w-11 min-w-[44px] shrink-0 items-center justify-center rounded-none border-0 bg-transparent p-0 text-[#E2E2EA] transition-colors hover:text-[#F0B90B]"
      >
        <Bell className={`h-5 w-5 ${unreadCount > 0 ? 'text-[#F0B90B]' : 'text-[#9B8F79]'}`} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#F0B90B] px-1 text-[10px] font-bold leading-none text-[#0d0d0d] ring-2 ring-[#0d0d0d]">
            {unreadBadge}
          </span>
        )}
      </button>

      {open && createPortal(panel, document.body)}
    </div>
  );
};
