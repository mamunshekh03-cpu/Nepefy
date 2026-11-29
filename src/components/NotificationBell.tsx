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
      return { label: 'Funding', color: 'text-[#0ECB81]' };
    case 'TRADING':
      return { label: 'Spot Trade', color: 'text-[#F7A600]' };
    case 'STAKING':
      return { label: 'Staking', color: 'text-sky-400' };
    case 'KYC':
      return { label: 'Identity KYC', color: 'text-[#F7A600]' };
    case 'REWARDS':
      return { label: 'Rewards', color: 'text-[#0ECB81]' };
    case 'P2P':
      return { label: 'P2P Escrow', color: 'text-sky-400' };
    case 'SECURITY':
      return { label: 'Security', color: 'text-[#F6465D]' };
    default:
      return { label: 'System', color: 'text-[#848E9C]' };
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
      await onMarkRead(item.id).catch(() => {});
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
        aria-label="Notifications"
        aria-expanded={open}
        className="relative h-9 px-2.5 border border-[#2B3139] bg-[#1E2329] hover:bg-[#252A32] text-[#EAECEF] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
      >
        <Bell className="w-4 h-4 text-[#848E9C]" />
        {unreadCount > 0 && (
          <span className="font-mono-tabular text-[11px] font-bold text-[#0B0E11] bg-[#F7A600] rounded px-1.5 py-0.5 leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-[#161A1E] border border-[#2B3139] rounded-xl shadow-2xl overflow-hidden z-50">
          <div className="px-4 py-3 border-b border-[#2B3139] flex items-center justify-between gap-3 bg-[#1E2329]/70">
            <div>
              <h3 className="text-xs font-semibold text-[#EAECEF]">Notifications</h3>
              <p className="text-[11px] text-[#848E9C] font-mono-tabular">
                {unreadCount > 0 ? `${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}` : 'All caught up'}
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={toggleSound}
                title={soundEnabled ? 'Mute notification sound' : 'Enable notification sound'}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                  soundEnabled
                    ? 'border-[#F7A600]/40 bg-[#F7A600]/12 text-[#F7A600] hover:bg-[#F7A600]/20'
                    : 'border-[#2B3139] bg-[#161A1E] text-[#848E9C] hover:bg-[#252A32]'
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
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#F7A600] hover:text-[#FFB82E] disabled:opacity-50 whitespace-nowrap"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{markingAll ? 'Marking...' : 'Mark all read'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-[#2B3139]">
            {notifications.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-[#848E9C]">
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
                    className={`w-full text-left px-4 py-3 transition-colors block ${
                      isUnread ? 'bg-[#F7A600]/8 hover:bg-[#F7A600]/14' : 'bg-[#161A1E] hover:bg-[#1E2329]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-semibold ${cat.color}`}>{cat.label}</span>
                      <span className="font-mono-tabular text-[#707A8A]">{formatDateTime(n.created_at)}</span>
                    </div>
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <span className={`text-xs ${isUnread ? 'font-semibold text-[#EAECEF]' : 'font-medium text-[#D1D5DB]'}`}>
                        {n.title}
                      </span>
                      {isUnread && (
                        <span className="text-[10px] font-semibold text-[#F7A600] shrink-0">NEW</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[#848E9C] leading-relaxed">{n.message}</p>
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
