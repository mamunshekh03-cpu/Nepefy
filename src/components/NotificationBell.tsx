import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, Volume2, VolumeX } from 'lucide-react';
import { formatDateTime } from '../lib/api';
import { isNotificationSoundEnabled, playNotificationSound, setNotificationSoundEnabled } from '../lib/sound';
import type { UserNotification } from '../types';

interface NotificationBellProps {
  notifications: UserNotification[];
  unreadCount: number;
  onMarkRead: (id?: string) => Promise<void>;
  onNavigateTab: (tab: string) => void;
  onOpen?: () => void;
}

function getCategoryStyle(category: UserNotification['category']): { label: string; color: string } {
  switch (category) {
    case 'FUNDING':
      return { label: 'Funding', color: 'text-[#3FE397]' };
    case 'TRADING':
      return { label: 'Spot Trade', color: 'text-[#F0B90B]' };
    case 'STAKING':
      return { label: 'Staking', color: 'text-sky-400' };
    case 'KYC':
      return { label: 'Identity KYC', color: 'text-[#F0B90B]' };
    case 'REWARDS':
      return { label: 'Rewards', color: 'text-[#3FE397]' };
    case 'P2P':
      return { label: 'P2P Escrow', color: 'text-sky-400' };
    case 'SECURITY':
      return { label: 'Security', color: 'text-[#F6465D]' };
    default:
      return { label: 'System', color: 'text-[#9B8F79]' };
  }
}

export const NotificationBell: React.FC<NotificationBellProps> = ({
  notifications,
  unreadCount,
  onMarkRead,
  onNavigateTab,
  onOpen,
}) => {
  const [open, setOpen] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => isNotificationSoundEnabled());
  const containerRef = useRef<HTMLDivElement | null>(null);

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      playNotificationSound('success');
    }
  };

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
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
      await onMarkRead(item.id).catch(() => { });
    }
    if (item.link_tab) {
      onNavigateTab(item.link_tab);
    }
    setOpen(false);
  };

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() =>
          setOpen((v) => {
            const next = !v;
            if (next) onOpen?.();
            return next;
          })
        }
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
        className="relative inline-flex h-11 min-h-[44px] w-11 min-w-[44px] items-center justify-center rounded-none border-0 bg-transparent p-0 text-[#E2E2EA] transition-colors shrink-0 lg:h-9 lg:min-h-0 lg:w-auto lg:min-w-0 lg:rounded-lg lg:border lg:border-[#33353B] lg:bg-[#282A30] lg:px-2.5 lg:gap-1.5 lg:hover:bg-[#33353B]"
      >
        <Bell className="w-5 h-5 text-[#9B8F79]" />
        {unreadCount > 0 && (
          <span className="hidden lg:inline-flex font-mono-tabular text-xs font-bold text-[#111319] bg-[#F0B90B] rounded px-1.5 py-0.5 leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#191B21] border border-[#33353B] rounded-xl shadow-2xl overflow-hidden z-50">
          <div className="px-4 py-3 border-b border-[#33353B] flex items-center justify-between gap-3 bg-[#282A30]/70">
            <div>
              <h3 className="text-xs font-semibold text-[#E2E2EA]">Notifications</h3>
              <p className="text-xs text-[#9B8F79] font-mono-tabular">
                {unreadCount > 0 ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}` : 'All caught up'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={toggleSound}
                title={soundEnabled ? 'Mute notification sound' : 'Enable notification sound'}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium border transition-colors ${soundEnabled
                    ? 'border-[#F0B90B]/40 bg-[#F0B90B]/12 text-[#F0B90B] hover:bg-[#F0B90B]/20'
                    : 'border-[#33353B] bg-[#191B21] text-[#9B8F79] hover:bg-[#33353B]'
                  }`}
              >
                {soundEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
                <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={markingAll}
                  onClick={handleMarkAll}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#F0B90B] hover:text-[#FFD87F] disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{markingAll ? 'Marking...' : 'Mark all read'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-[#33353B]">
            {notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                No alerts yet. Deposits, staking yields, KYC reviews, and trade settlements appear here.
              </div>
            ) : (
              notifications.map((n) => {
                const cat = getCategoryStyle(n.category);
                const isUnread = n.is_read === 0;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => handleItemClick(n)}
                    className={`w-full text-left px-4 py-3 transition-colors block ${isUnread ? 'bg-[#282A30] hover:bg-[#33353B]' : 'bg-[#191B21] hover:bg-[#282A30]'
                      }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`font-semibold ${cat.color}`}>{cat.label}</span>
                      <span className="font-mono-tabular text-[#9B8F79]">{formatDateTime(n.created_at)}</span>
                    </div>
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <span className={`text-xs ${isUnread ? 'font-semibold text-[#E2E2EA]' : 'font-medium text-[#D1D5DB]'}`}>
                        {n.title}
                      </span>
                      {isUnread && (
                        <span className="text-xs font-semibold text-[#F0B90B] shrink-0">NEW</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#9B8F79] leading-relaxed">{n.message}</p>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
