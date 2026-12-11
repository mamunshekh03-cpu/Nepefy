import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell } from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { isNotificationSoundEnabled, playNotificationSound, setNotificationSoundEnabled } from '../lib/sound';
import type { AlertSymbolPrice, PriceAlert, UserNotification } from '../types';
import { SelectDropdown } from './SelectDropdown';

interface NotificationBellProps {
  notifications: UserNotification[];
  unreadCount: number;
  onMarkRead: (id?: string) => Promise<void>;
  onNavigateTab: (tab: string) => void;
  onOpen?: () => void;
}

type NotifFilter = 'all' | 'price' | 'orders' | 'system' | 'campaign';

const PUSH_PREF_KEY = 'nepefy_push_enabled';

function categoryMatchesFilter(category: UserNotification['category'], filter: NotifFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'price':
      return category === 'PRICE_ALERT';
    case 'orders':
      return category === 'TRADING' || category === 'P2P';
    case 'system':
      return category === 'SYSTEM' || category === 'SECURITY' || category === 'KYC' || category === 'FUNDING';
    case 'campaign':
      return category === 'STAKING' || category === 'REWARDS';
    default:
      return true;
  }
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

function getActionMeta(n: UserNotification): { label: string; danger?: boolean } | null {
  if (n.category === 'SECURITY') return { label: 'Manage Devices', danger: true };
  if (!n.link_tab) return null;
  const map: Record<string, string> = {
    spot: 'Trade',
    market: 'View Market',
    funding: 'View Wallet',
    staking: 'View Stake',
    presale: 'View IPO',
    p2p: 'View P2P',
    rewards: 'View Rewards',
    referrals: 'View Referrals',
    profile: 'View Profile',
    overview: 'View',
    support: 'View Support',
    admin: 'Open Admin',
  };
  return { label: map[n.link_tab] || 'View' };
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

function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
        checked ? 'bg-[#F0B90B]' : 'bg-[#33353b]'
      } ${disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
    >
      <span
        className={`absolute left-[2px] top-[2px] h-5 w-5 rounded-full transition-transform ${
          checked ? 'translate-x-4 bg-[#1d1f26]' : 'bg-[#e2e2ea]'
        }`}
      />
    </button>
  );
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  notifications,
  unreadCount,
  onMarkRead,
  onNavigateTab,
  onOpen,
}) => {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<NotifFilter>('all');
  const [markingAll, setMarkingAll] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => isNotificationSoundEnabled());
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    try {
      return (
        window.localStorage.getItem(PUSH_PREF_KEY) === '1' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      );
    } catch {
      return false;
    }
  });
  const [alerts, setAlerts] = useState<PriceAlert[]>([]);
  const [symbols, setSymbols] = useState<AlertSymbolPrice[]>([]);
  const [busyAlertIds, setBusyAlertIds] = useState<string[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [formSymbol, setFormSymbol] = useState('');
  const [formCondition, setFormCondition] = useState<'ABOVE' | 'BELOW'>('ABOVE');
  const [formTarget, setFormTarget] = useState('');
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prefsRef = useRef<HTMLDivElement | null>(null);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      playNotificationSound('success');
    }
  };

  const togglePush = async () => {
    if (pushEnabled) {
      setPushEnabled(false);
      try {
        window.localStorage.setItem(PUSH_PREF_KEY, '0');
      } catch {
        /* ignore */
      }
      return;
    }
    if (!('Notification' in window)) return;
    try {
      const permission = await Notification.requestPermission();
      const granted = permission === 'granted';
      setPushEnabled(granted);
      window.localStorage.setItem(PUSH_PREF_KEY, granted ? '1' : '0');
    } catch {
      setPushEnabled(false);
    }
  };

  const loadAlerts = async () => {
    try {
      const res = await apiFetch<{ alerts?: PriceAlert[]; symbols?: AlertSymbolPrice[] }>('/api/price-alerts');
      setAlerts(Array.isArray(res?.alerts) ? res.alerts : []);
      setSymbols(Array.isArray(res?.symbols) ? res.symbols : []);
    } catch {
      setAlerts([]);
      setSymbols([]);
    }
  };

  useEffect(() => {
    if (open) {
      loadAlerts().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, notifications.length]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (containerRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
      setCreateOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (createOpen) {
        setCreateOpen(false);
      } else {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [createOpen]);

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
        overlayHistoryRef.current = 'pushed';
      } else {
        overlayHistoryRef.current = 'pushed';
      }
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
        setCreateOpen(false);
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

  const setAlertBusy = (id: string, busy: boolean) =>
    setBusyAlertIds((prev) => (busy ? [...prev, id] : prev.filter((x) => x !== id)));

  const handleToggleAlert = async (alert: PriceAlert, next: boolean) => {
    setAlertBusy(alert.id, true);
    try {
      const res = await apiFetch<{ alert: PriceAlert }>(`/api/price-alerts/${alert.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next ? 'ACTIVE' : 'PAUSED' }),
      });
      setAlerts((prev) => prev.map((a) => (a.id === alert.id ? res.alert : a)));
    } catch {
      /* keep previous state */
    } finally {
      setAlertBusy(alert.id, false);
    }
  };

  const handleResetAlert = async (alert: PriceAlert) => {
    setAlertBusy(alert.id, true);
    try {
      const res = await apiFetch<{ alert: PriceAlert }>(`/api/price-alerts/${alert.id}/reset`, { method: 'POST' });
      setAlerts((prev) => prev.map((a) => (a.id === alert.id ? res.alert : a)));
    } catch {
      /* keep previous state */
    } finally {
      setAlertBusy(alert.id, false);
    }
  };

  const handleDeleteAlert = async (alert: PriceAlert) => {
    setAlertBusy(alert.id, true);
    try {
      await apiFetch(`/api/price-alerts/${alert.id}`, { method: 'DELETE' });
      setAlerts((prev) => prev.filter((a) => a.id !== alert.id));
    } catch {
      /* keep previous state */
    } finally {
      setAlertBusy(alert.id, false);
    }
  };

  const openCreateModal = () => {
    setFormError('');
    setFormTarget('');
    setFormCondition('ABOVE');
    setFormSymbol((prev) => prev || symbols[0]?.symbol || '');
    setCreateOpen(true);
  };

  const handleCreateAlert = async () => {
    const target = Number(formTarget);
    if (!formSymbol) {
      setFormError('Select a trading pair');
      return;
    }
    if (!Number.isFinite(target) || target <= 0) {
      setFormError('Enter a valid target price above 0');
      return;
    }
    setCreating(true);
    setFormError('');
    try {
      const res = await apiFetch<{ alert: PriceAlert }>('/api/price-alerts', {
        method: 'POST',
        body: JSON.stringify({ symbol: formSymbol, condition: formCondition, targetPrice: target }),
      });
      setAlerts((prev) => [res.alert, ...prev]);
      setCreateOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Could not create price alert');
    } finally {
      setCreating(false);
    }
  };

  const counts = useMemo(() => {
    const by = (f: NotifFilter) => notifications.filter((n) => categoryMatchesFilter(n.category, f)).length;
    return {
      all: notifications.length,
      price: by('price'),
      orders: by('orders'),
      system: by('system'),
      campaign: by('campaign'),
    };
  }, [notifications]);

  const filtered = useMemo(
    () => notifications.filter((n) => categoryMatchesFilter(n.category, filter)),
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

  const activeAlertCount = alerts.filter((a) => a.status === 'ACTIVE').length;
  const selectedSymbolInfo = symbols.find((s) => s.symbol === formSymbol);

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
            <h3 className="truncate text-[16px] font-semibold text-on-surface">Notifications</h3>
            {unreadCount > 0 && (
              <p className="text-[11px] text-[#9B8F79]">{unreadCount} unread</p>
            )}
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
          <div>
            <h3 className="text-sm font-semibold text-[#E2E2EA]">Notification &amp; Alert Center</h3>
            <p className="mt-0.5 text-xs font-mono-tabular text-[#9B8F79]">
              {unreadCount > 0 ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}` : 'All caught up'}
            </p>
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
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={unreadCount <= 0 || markingAll}
              onClick={handleMarkAll}
              className="flex items-center gap-1.5 rounded-full bg-[#171717] px-2.5 py-1 text-[11px] font-medium text-on-surface transition-colors hover:bg-[#262626] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span className="material-symbols-outlined text-[16px] text-[#F0B90B]">done_all</span>
              <span>{markingAll ? 'Marking...' : 'Mark all as read'}</span>
            </button>
            <button
              type="button"
              aria-label="Notification preferences"
              onClick={() => prefsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[#171717] text-on-surface-variant transition-colors hover:bg-[#262626] hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-[17px]">tune</span>
            </button>
          </div>
        </div>

        {/* Filter chips */}
        <div
          className="-mx-4 mb-5 flex items-center gap-2 overflow-x-auto px-4 py-0.5"
          style={{ scrollbarWidth: 'none' }}
        >
          <button type="button" onClick={() => setFilter('all')} className={chipClass(filter === 'all')}>
            <span>All ({counts.all})</span>
          </button>
          <button type="button" onClick={() => setFilter('price')} className={chipClass(filter === 'price')}>
            <span className="material-symbols-outlined text-[15px] text-[#3FE397]">trending_up</span>
            <span>Price Alerts</span>
            {notifications.some((n) => n.category === 'PRICE_ALERT' && n.is_read === 0) && (
              <span className="h-1.5 w-1.5 rounded-full bg-[#3FE397]" />
            )}
          </button>
          <button type="button" onClick={() => setFilter('orders')} className={chipClass(filter === 'orders')}>
            <span className="material-symbols-outlined text-[15px] text-[#F0B90B]">swap_horiz</span>
            <span>Orders</span>
          </button>
          <button type="button" onClick={() => setFilter('system')} className={chipClass(filter === 'system')}>
            <span className="material-symbols-outlined text-[15px] text-[#ff6b6b]">shield</span>
            <span>System</span>
          </button>
          <button type="button" onClick={() => setFilter('campaign')} className={chipClass(filter === 'campaign')}>
            <span className="material-symbols-outlined text-[15px] text-[#F0B90B]">rocket_launch</span>
            <span>Stake &amp; Rewards</span>
          </button>
        </div>

        {/* Active Price Alerts */}
        {(filter === 'all' || filter === 'price') && (
          <section className="mb-6">
            <div className="mb-2 flex items-center justify-between px-0.5">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[18px] text-[#F0B90B]">notifications_active</span>
                <h4 className="text-[15px] font-semibold tracking-tight text-on-surface">Active Price Alerts</h4>
              </div>
              <span className="text-[11px] font-semibold text-[#F0B90B]">{activeAlertCount} Active</span>
            </div>
            <div className="flex flex-col gap-2 rounded-xl border border-[#262626] bg-[#0d0d0d] p-3">
              {alerts.length === 0 ? (
                <p className="px-1 py-2 text-center text-[12px] leading-relaxed text-on-surface-variant">
                  No price alerts yet. Get notified when a coin hits your target price.
                </p>
              ) : (
                alerts.map((alert) => {
                  const busy = busyAlertIds.includes(alert.id);
                  const isAbove = alert.condition === 'ABOVE';
                  return (
                    <div
                      key={alert.id}
                      className="flex items-center justify-between gap-3 rounded-lg bg-[#171717] p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                            alert.status === 'PAUSED'
                              ? 'bg-[#262626] text-[#9B8F79]'
                              : isAbove
                                ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                                : 'bg-[#ff3b3b]/15 text-[#ff6b6b]'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[20px]">
                            {alert.status === 'PAUSED' ? 'pause' : isAbove ? 'north_east' : 'south_east'}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[15px] font-bold tracking-tight text-on-surface">
                              {alert.symbol}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                isAbove
                                  ? 'bg-[#3FE397]/15 text-[#3FE397]'
                                  : 'bg-[#ff3b3b]/15 text-[#ff6b6b]'
                              }`}
                            >
                              {isAbove ? 'Rise >' : 'Drop <'} ${formatUsd(alert.target_price)}
                            </span>
                          </div>
                          {alert.status === 'TRIGGERED' ? (
                            <span className="mt-0.5 block truncate text-[12px] text-on-surface-variant">
                              Triggered • {alert.triggered_at ? formatDateTime(alert.triggered_at) : ''}
                            </span>
                          ) : alert.status === 'PAUSED' ? (
                            <span className="mt-0.5 block text-[12px] text-on-surface-variant">Paused</span>
                          ) : (
                            <span className="mt-0.5 block truncate text-[12px] text-on-surface-variant">
                              Current:{' '}
                              <span className="font-semibold text-on-surface">
                                {alert.current_price != null ? `$${formatUsd(alert.current_price)}` : '—'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {alert.status === 'TRIGGERED' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleResetAlert(alert)}
                            className="rounded-md bg-[#262626] px-2.5 py-1 text-[11px] font-medium text-on-surface transition-colors hover:bg-[#333333] disabled:opacity-50"
                          >
                            Reset
                          </button>
                        ) : (
                          <Switch
                            label={`${alert.symbol} price alert ${alert.status === 'ACTIVE' ? 'pause' : 'activate'}`}
                            checked={alert.status === 'ACTIVE'}
                            disabled={busy}
                            onChange={(next) => handleToggleAlert(alert, next)}
                          />
                        )}
                        <button
                          type="button"
                          aria-label={`Delete ${alert.symbol} price alert`}
                          disabled={busy}
                          onClick={() => handleDeleteAlert(alert)}
                          className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-[#262626] hover:text-[#ff6b6b] disabled:opacity-50"
                        >
                          <span className="material-symbols-outlined text-[17px]">delete</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
              <button
                type="button"
                onClick={openCreateModal}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#171717] px-3.5 py-2.5 text-[14px] font-medium text-[#F0B90B] transition-colors hover:bg-[#262626] active:scale-[0.99]"
              >
                <span className="material-symbols-outlined text-[18px]">add_circle</span>
                <span>Create New Alert</span>
              </button>
            </div>
          </section>
        )}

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
            <h4 className="mb-1 text-[15px] font-semibold text-on-surface">No Notifications Found</h4>
            <p className="mx-auto max-w-xs text-[12px] leading-relaxed text-on-surface-variant">
              There are currently no alerts in this category. New events will appear here in real time.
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
                    const action = getActionMeta(n);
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
                        <div className="mt-2 flex items-center justify-between gap-2 pt-0.5">
                          <span className="flex min-w-0 items-center gap-1 truncate text-[11px] text-on-surface-variant">
                            <span className="material-symbols-outlined shrink-0 text-[14px]">schedule</span>
                            <span className="truncate">{getDayInfo(n.created_at).timeLabel}</span>
                          </span>
                          {action && (
                            <span
                              className={`inline-flex shrink-0 items-center gap-0.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold ${
                                action.danger
                                  ? 'bg-[#93000a]/40 text-[#ff6b6b]'
                                  : 'bg-[#ffd87f] text-[#3f2e00]'
                              }`}
                            >
                              {action.label}
                              <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Preferences */}
        <div
          ref={prefsRef}
          className="mt-6 rounded-xl border border-[#262626] bg-[#0d0d0d] p-4"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[20px] text-[#F0B90B]">tune</span>
              <h4 className="text-[15px] font-bold text-on-surface">Notification Preferences</h4>
            </div>
            <span className="text-[11px] text-on-surface-variant">Real-time sync</span>
          </div>
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[14px] font-medium text-on-surface">Push Notifications</div>
                <p className="mt-0.5 text-[12px] leading-relaxed text-on-surface-variant">
                  Browser alert for new notifications while Nepefy is open
                </p>
              </div>
              <Switch label="Push notifications" checked={pushEnabled} onChange={() => togglePush()} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[14px] font-medium text-on-surface">Sound &amp; Haptic Feedback</div>
                <p className="mt-0.5 text-[12px] leading-relaxed text-on-surface-variant">
                  Sound effects for filled orders and price triggers
                </p>
              </div>
              <Switch label="Notification sound" checked={soundEnabled} onChange={toggleSound} />
            </div>
          </div>
        </div>
      </div>

      {/* Create price alert modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-4 sm:items-center"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#262626] bg-[#0d0d0d] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-[16px] font-bold text-on-surface">Create Price Alert</h4>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setCreateOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-[#262626] hover:text-on-surface"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[#d3c5ac]">Trading Pair</label>
                <SelectDropdown
                  value={formSymbol}
                  onChange={(val) => setFormSymbol(String(val))}
                  options={symbols.map((s) => ({
                    value: s.symbol,
                    label: `${s.symbol} · $${formatUsd(s.current_price)}`,
                  }))}
                  buttonClassName="w-full h-11 px-3 text-[13px] font-medium bg-[#171717] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B] text-[#E2E2EA]"
                  menuClassName="w-full"
                />
                {selectedSymbolInfo && (
                  <p className="mt-1.5 font-mono-tabular text-[11px] text-on-surface-variant">
                    Current: ${formatUsd(selectedSymbolInfo.current_price)}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[#d3c5ac]">Condition</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormCondition('ABOVE')}
                    className={`flex items-center justify-center gap-1 rounded-lg px-3 py-2.5 text-[13px] font-semibold transition-colors ${
                      formCondition === 'ABOVE'
                        ? 'bg-[#ffd87f] text-[#3f2e00]'
                        : 'border border-[#262626] bg-[#171717] text-[#d3c5ac] hover:bg-[#262626]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">north_east</span>
                    Rise above
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormCondition('BELOW')}
                    className={`flex items-center justify-center gap-1 rounded-lg px-3 py-2.5 text-[13px] font-semibold transition-colors ${
                      formCondition === 'BELOW'
                        ? 'bg-[#ffd87f] text-[#3f2e00]'
                        : 'border border-[#262626] bg-[#171717] text-[#d3c5ac] hover:bg-[#262626]'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[16px]">south_east</span>
                    Drop below
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-[#d3c5ac]">Target Price (USDT)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={formTarget}
                  onChange={(e) => setFormTarget(e.target.value)}
                  placeholder="e.g. 65000"
                  className="h-11 w-full rounded-lg border border-[#262626] bg-[#171717] px-3 font-mono-tabular text-[14px] text-[#E2E2EA] placeholder-[#9B8F79] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
              {formError && <p className="text-[12px] font-medium text-[#ff6b6b]">{formError}</p>}
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-11 flex-1 rounded-lg border border-[#262626] bg-[#171717] text-[13px] font-semibold text-[#d3c5ac] transition-colors hover:bg-[#262626]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={creating || !formSymbol}
                  onClick={handleCreateAlert}
                  className="h-11 flex-1 rounded-lg bg-[#ffd87f] text-[13px] font-bold text-[#3f2e00] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create Alert'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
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
