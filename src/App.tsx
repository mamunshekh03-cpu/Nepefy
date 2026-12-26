import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  ArrowLeftRight,
  ArrowDownLeft,
  ArrowUpRight,
  Users,
  TrendingUp,
  Layers,
  Sparkles,
  Trophy,
  Gift,
  LogOut,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  BellRing,
  User as UserIcon,
  CreditCard,
  Lock,
  ShieldCheck,
  Headphones,
  AlertTriangle,
  Send,
  Scale,
  FileText,
  Settings,
  Home,
  Wallet as WalletIcon,
  Compass,
  CandlestickChart,
  QrCode,
  Info,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  PiggyBank,
} from 'lucide-react';
import { apiFetch, formatUsd, getPriceDecimals, getStoredToken, setStoredToken, syncAndroidBackgroundAlerts } from './lib/api';
import { getInstalledAppVersion, isInstalledAndroidApp } from './lib/appVersion';
import { formatFiatAmount } from './lib/currencies';
import type { CoinHolding, LedgerEntry, MarketPair, P2POrder, PlatformSettings, SupportLiveSignal, UserNotification, UserProfile } from './types';
import type { P2PLiveSignal } from './components/P2POrderRoomModal';
import type { ProfileTab } from './components/ProfileView';
import type { QrPairParams } from './components/QrConnectModal';
import type { LegalDocTab } from './components/LegalDocsModal';
const QrConnectModal = lazy(() =>
  import('./components/QrConnectModal').then((m) => ({ default: m.QrConnectModal }))
);
const LegalDocsModal = lazy(() =>
  import('./components/LegalDocsModal').then((m) => ({ default: m.LegalDocsModal }))
);
import { NepefyLogo, NepefyMark } from './components/NepefyLogo';
import { LiveCoinTicker } from './components/LiveCoinTicker';
const HeroMarketBoard = lazy(() =>
  import('./components/HeroMarketBoard').then((m) => ({ default: m.HeroMarketBoard }))
);
import { NotificationBell } from './components/NotificationBell';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { initNotificationAudioUnlock, playNotificationSound, unlockNotificationAudio } from './lib/sound';
import { markP2pPopup, wasP2pPopupRecent, wasP2pCompletionHandled } from './lib/p2pAlertBus';
import {
  ensureWebPushSubscription,
  getBrowserNotificationPermission,
  notifyIncomingNotification,
  requestBrowserNotificationPermission,
} from './lib/browserNotifications';

import type { AdminNavBadgeMap, AdminTab } from './components/admin/adminTypes';

// The Android shell appends "NepefyAndroid/<version>" to the WebView user agent.
// Inside the installed app the marketing landing page must never render: the app
// opens straight on the login screen and back navigation stays inside the app.
const isAndroidAppShell =
  typeof navigator !== 'undefined' && /NepefyAndroid/i.test(navigator.userAgent);

import { GlobalErrorPopup } from './components/ErrorPopup';
const LoginPage = lazy(() => import('./components/LoginPage').then((m) => ({ default: m.LoginPage })));
// The marketing/landing page is large (hero art, ticker, install guide) and is
// never shown to signed-in users, so it is kept out of the entry bundle.
const HomePage = lazy(() => import('./components/HomePage').then((m) => ({ default: m.HomePage })));
const ApkLandingPage = lazy(() =>
  import('./components/ApkLandingPage').then((m) => ({ default: m.ApkLandingPage }))
);
const SignupPage = lazy(() => import('./components/SignupPage').then((m) => ({ default: m.SignupPage })));
const OverviewView = lazy(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView }))
);
const P2PSendView = lazy(() => import('./components/P2PSendView').then((m) => ({ default: m.P2PSendView })));
const P2PNewOrderModal = lazy(() =>
  import('./components/P2PNewOrderModal').then((m) => ({ default: m.P2PNewOrderModal }))
);
const P2POrderAcceptedModal = lazy(() =>
  import('./components/P2POrderAcceptedModal').then((m) => ({ default: m.P2POrderAcceptedModal }))
);
const SpotTradingView = lazy(() => import('./components/SpotTradingView').then((m) => ({ default: m.SpotTradingView })));
const FixedPlanView = lazy(() => import('./components/FixedPlanView').then((m) => ({ default: m.FixedPlanView })));
const PresaleView = lazy(() => import('./components/PresaleView').then((m) => ({ default: m.PresaleView })));
const JackpotView = lazy(() => import('./components/JackpotView').then((m) => ({ default: m.JackpotView })));
const ReferralRewardsView = lazy(() => import('./components/ReferralRewardsView').then((m) => ({ default: m.ReferralRewardsView })));
const ProfileView = lazy(() => import('./components/ProfileView').then((m) => ({ default: m.ProfileView })));
const AdminConsoleView = lazy(() => import('./components/AdminConsoleView').then((m) => ({ default: m.AdminConsoleView })));
const SupportChatCenter = lazy(() => import('./components/SupportChatCenter').then((m) => ({ default: m.SupportChatCenter })));
const TransactionHistoryView = lazy(() => import('./components/TransactionHistoryView').then((m) => ({ default: m.TransactionHistoryView })));
const WalletFundingView = lazy(() => import('./components/WalletFundingView').then((m) => ({ default: m.WalletFundingView })));

type NavKey = 'overview' | 'funding' | 'payout' | 'history' | 'p2p' | 'spot' | 'market' | 'staking' | 'presale' | 'rewards' | 'referrals' | 'support' | 'profile' | 'admin';

const NAV_ITEMS: { key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard },
  { key: 'funding', label: 'Wallet', icon: WalletIcon },
  { key: 'payout', label: 'Payout', icon: ArrowLeftRight },
  { key: 'p2p', label: 'P2P Trading', icon: Users },
  { key: 'spot', label: 'Spot Trading', icon: CandlestickChart },
  { key: 'staking', label: 'Fixed Plan', icon: Layers },
  { key: 'presale', label: 'Token Launch', icon: Sparkles },
  { key: 'rewards', label: 'Jackpot', icon: Trophy },
  { key: 'referrals', label: 'Referral Rewards', icon: Gift },
  { key: 'history', label: 'Transaction History', icon: History },
  { key: 'support', label: 'Support Chat', icon: Headphones },
];

const ADMIN_NAV_GROUPS: {
  category: string;
  items: { id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {
    category: 'Overview',
    items: [{ id: 'DASHBOARD', label: 'Executive Dashboard', icon: LayoutDashboard }],
  },
  {
    category: 'Accounts & Treasury',
    items: [
      { id: 'USERS', label: 'Users & KYC', icon: Users },
      { id: 'DEPOSITS', label: 'Deposits', icon: ArrowDownLeft },
      { id: 'WITHDRAWALS', label: 'Withdrawals', icon: ArrowUpRight },
      { id: 'SEND', label: 'Send & Transfers', icon: Send },
    ],
  },
  {
    category: 'Markets & Products',
    items: [
      { id: 'P2P', label: 'P2P Escrow', icon: Scale },
      { id: 'SPOT', label: 'Spot Markets', icon: TrendingUp },
      { id: 'STAKING', label: 'Fixed Plan', icon: Layers },
      { id: 'PRESALE', label: 'Token Launch', icon: Sparkles },
    ],
  },
  {
    category: 'Growth & Audit',
    items: [
      { id: 'REWARDS', label: 'Jackpot & Referrals', icon: Trophy },
      { id: 'SUPPORT', label: 'Support Chat', icon: Headphones },
      { id: 'TRANSACTIONS', label: 'Financial Ledger', icon: FileText },
      { id: 'AUDIT_LOGS', label: 'Admin Audit Logs', icon: ShieldCheck },
      { id: 'SETTINGS', label: 'System Settings', icon: Settings },
    ],
  },
];

function VerifiedBadge({ size = 14 }: { size?: number }) {
  return (
    <span
      role="img"
      aria-label="Verified profile"
      title="Verified profile"
      className="material-symbols-outlined shrink-0 text-[#F0B90B]"
      style={{ fontVariationSettings: "'FILL' 1", fontSize: size, lineHeight: 1 }}
    >
      verified
    </span>
  );
}

/**
 * Chime tone for an incoming notification. Money-arrival events (funding,
 * staking, rewards, price alerts, and P2P escrow credits) use the distinct
 * success tone so a buyer notices a released P2P deposit right away.
 */
function notificationTone(category?: string, title?: string): 'info' | 'success' | 'alert' {
  if (category === 'SECURITY') return 'alert';
  if (['FUNDING', 'STAKING', 'REWARDS', 'PRICE_ALERT'].includes(category || '')) return 'success';
  if (category === 'P2P' && /escrow (released|refunded)/i.test(title || '')) return 'success';
  return 'info';
}

export default function App() {
  const initialPath = typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : '/';
  const hasReferralParam =
    typeof window !== 'undefined' && Boolean(new URLSearchParams(window.location.search).get('ref')?.trim());
  // Only the installed app shell is forced straight to sign-in. Regular mobile
  // browsers still see the public landing page so anyone can download the APK.
  const isInstalledAppShell =
    typeof window !== 'undefined' &&
    (isAndroidAppShell || window.matchMedia('(display-mode: standalone)').matches);
  const wantsDownload =
    initialPath === '/download' ||
    (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('download') === 'apk');
  const initialGuestView: 'HOME' | 'LOGIN' | 'SIGNUP' | 'DOWNLOAD' =
    wantsDownload
      ? 'DOWNLOAD'
      : hasReferralParam || initialPath === '/signup'
        ? 'SIGNUP'
        : initialPath === '/login' || isInstalledAppShell
          ? 'LOGIN'
          : 'HOME';
  const [guestView, setGuestView] = useState<'HOME' | 'LOGIN' | 'SIGNUP' | 'DOWNLOAD'>(initialGuestView);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [holdings, setHoldings] = useState<CoinHolding[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [markets, setMarkets] = useState<MarketPair[]>([]);
  const [marketFeedLive, setMarketFeedLive] = useState(false);
  const [booting, setBooting] = useState(true);
  const [qrConnectOpen, setQrConnectOpen] = useState(false);
  const [qrPairParams, setQrPairParams] = useState<QrPairParams | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const claimId = params.get('qr_claim')?.trim();
    const claimSec = params.get('s')?.trim();
    if (claimId && claimSec && !user) {
      params.delete('qr_claim');
      params.delete('s');
      const nextSearch = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
      apiFetch<{ token: string; user: UserProfile }>('/api/auth/qr/claim', {
        method: 'POST',
        body: JSON.stringify({ sessionId: claimId, secret: claimSec }),
      })
        .then((res) => {
          if (res?.token && res?.user) {
            setStoredToken(res.token);
            handleAuthenticated(res.user);
          }
        })
        .catch(() => {});
      return;
    }

    if (!user) return;
    const sid = params.get('qr_pair')?.trim();
    const sec = params.get('s')?.trim();
    if (sid && sec) {
      setQrPairParams({ sessionId: sid, secret: sec });
      setQrConnectOpen(true);
      params.delete('qr_pair');
      params.delete('s');
      const nextSearch = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
    }
  }, [user?.id]);
  const [activeTab, setActiveTab] = useState<NavKey>(() => {
    if (typeof window === 'undefined') return 'overview';
    const hashTab = window.location.hash.replace('#', '') as NavKey;
    const valid = new Set<NavKey>([
      'overview', 'funding', 'payout', 'history', 'p2p', 'spot', 'market',
      'staking', 'presale', 'rewards', 'referrals', 'support', 'profile', 'admin',
    ]);
    return valid.has(hashTab) && hashTab !== 'admin' ? hashTab : 'overview';
  });
  const activeTabHistoryRef = useRef<NavKey | null>(null);
  const isPoppingHistoryRef = useRef(false);
  const guestViewRef = useRef<'HOME' | 'LOGIN' | 'SIGNUP' | 'DOWNLOAD'>(guestView);
  guestViewRef.current = guestView;
  const [adminTab, setAdminTab] = useState<AdminTab>('DASHBOARD');
  const [adminBadges, setAdminBadges] = useState<AdminNavBadgeMap>({});
  const [openAdminGroups, setOpenAdminGroups] = useState<Record<string, boolean>>({
    Overview: true,
    'Accounts & Treasury': true,
    'Markets & Products': true,
    'Growth & Audit': true,
  });
  const [profileSubTab, setProfileSubTab] = useState<ProfileTab>('PERSONAL');
  const [fundingInitialMode, setFundingInitialMode] = useState<'DEPOSIT' | 'WITHDRAW' | 'SEND' | null>(null);
  const [fundingModeNonce, setFundingModeNonce] = useState(0);
  const [spotSelectedSymbol, setSpotSelectedSymbol] = useState<string>('BTC/USDT');
  const [marketSelectedSymbol, setMarketSelectedSymbol] = useState<string>('BTC/USDT');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [desktopSidebarHidden, setDesktopSidebarHidden] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem('nepefy_sidebar_hidden') === '1';
    } catch {
      return false;
    }
  });
  const toggleDesktopSidebar = useCallback(() => {
    setDesktopSidebarHidden((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nepefy_sidebar_hidden', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const [openPairSheetNonce, setOpenPairSheetNonce] = useState(0);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileProfileMenuOpen, setMobileProfileMenuOpen] = useState(false);
  const [p2pSignal, setP2pSignal] = useState<P2PLiveSignal | null>(null);
  const [supportSignal, setSupportSignal] = useState<SupportLiveSignal | null>(null);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [supportAlert, setSupportAlert] = useState<{
    title: string;
    detail: string;
  } | null>(null);
  const [notifAlert, setNotifAlert] = useState<{
    id: string;
    title: string;
    message: string;
    linkTab?: string | null;
  } | null>(null);

  useEffect(() => {
    if (!notifAlert) return;
    const timer = window.setTimeout(() => setNotifAlert(null), 9000);
    return () => window.clearTimeout(timer);
  }, [notifAlert]);
  const [focusP2pOrderId, setFocusP2pOrderId] = useState<string | null>(null);
  // Order object handed straight to the P2P page so the room opens instantly
  // (no blank/stale step) after actions like "View Order Details".
  const [focusP2pOrderSeed, setFocusP2pOrderSeed] = useState<P2POrder | null>(null);
  const [newOrderAlert, setNewOrderAlert] = useState<P2POrder | null>(null);
  const [acceptedOrderAlert, setAcceptedOrderAlert] = useState<P2POrder | null>(null);
  const [focusP2pChat, setFocusP2pChat] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [notifUnreadCount, setNotifUnreadCount] = useState(0);
  const [publicSettings, setPublicSettings] = useState<PlatformSettings | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab>('TERMS');
  const [p2pAlert, setP2pAlert] = useState<{
    orderId: string;
    title: string;
    detail: string;
    ctaLabel: string;
    urgent: boolean;
  } | null>(null);
  // One banner per event/order. Without this the same completion banner could
  // pop back up on every repeated P2P state frame (or after it was dismissed).
  const p2pAlertedKeysRef = useRef<Set<string>>(new Set());

  const wsRef = useRef<WebSocket | null>(null);
  const latestMarketTimestampRef = useRef(0);
  const lastDirectTickAtRef = useRef(0);
  const desktopUserMenuRef = useRef<HTMLDivElement | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const knownNotificationIdsRef = useRef<Set<string> | null>(null);
  const currentUserRoleRef = useRef<string | null>(null);
  const activeTabRef = useRef<NavKey>('overview');
  const adminTabRef = useRef<AdminTab>('DASHBOARD');
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);
  // Transient-failure retries while restoring a saved session at boot.
  const refreshRetryRef = useRef(0);
  const lastAuxFeedsLoadedUserRef = useRef<string | null>(null);

  useEffect(() => {
    currentUserIdRef.current = user?.id || null;
    currentUserRoleRef.current = user?.role || null;
  }, [user?.id, user?.role]);

  // Mobile browsers only allow notification sound + the permission prompt after
  // a user gesture. On the first tap/keypress after login, unlock the default
  // notification sound and enable system notifications everywhere.
  useEffect(() => {
    if (!user?.id) return;
    initNotificationAudioUnlock();
    // If permission was granted in a previous session, (re)register the Web Push
    // subscription right away so closed-app alerts keep working.
    if (getBrowserNotificationPermission() === 'granted') {
      void ensureWebPushSubscription();
    }
    const enableOnGesture = () => {
      unlockNotificationAudio();
      void requestBrowserNotificationPermission().then((permission) => {
        if (permission === 'granted') void ensureWebPushSubscription();
      });
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchend'];
    events.forEach((event) => window.addEventListener(event, enableOnGesture, { once: true, passive: true }));
    return () => {
      events.forEach((event) => window.removeEventListener(event, enableOnGesture));
    };
  }, [user?.id]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Market, Home, Stake and Wallet pages: remove the vertical scrollbar so its
  // track space is given back to the page (fits to the screen edges). Logged-in
  // users land on these tabs after the LOGIN guest view, so the guest-view check
  // must only apply while logged out (otherwise Home keeps its scrollbar).
  // The html-level class is kept off Stake/Wallet so desktop layout stays as-is.
  useEffect(() => {
    const hideRootScrollbar = user
      ? activeTab === 'market' ||
        activeTab === 'overview' ||
        activeTab === 'staking' ||
        activeTab === 'funding'
      : guestView === 'HOME';
    const hideDocumentScrollbar = user
      ? activeTab === 'market' || activeTab === 'overview'
      : guestView === 'HOME';
    const root = document.getElementById('root');
    root?.classList.toggle('root-no-scrollbar', hideRootScrollbar);
    if (root) root.style.scrollbarWidth = hideRootScrollbar ? 'none' : '';
    document.documentElement.classList.toggle('root-no-scrollbar', hideDocumentScrollbar);
  }, [activeTab, user, guestView]);

  // Mobile scrolls inside #root (html/body are locked there); whenever the
  // visible tab/view changes, bring that container (and the window on
  // desktop) back to the top so a new page never opens mid-scroll.
  const didMountScrollSyncRef = useRef(false);
  useEffect(() => {
    if (!didMountScrollSyncRef.current) {
      didMountScrollSyncRef.current = true;
      return;
    }
    document.getElementById('root')?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, [activeTab, guestView]);

  useEffect(() => {
    adminTabRef.current = adminTab;
    const group = ADMIN_NAV_GROUPS.find((g) => g.items.some((item) => item.id === adminTab));
    if (group) {
      setOpenAdminGroups((prev) => (prev[group.category] ? prev : { ...prev, [group.category]: true }));
    }
  }, [adminTab]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopUserMenuRef.current?.contains(target);
      if (!inDesktop) {
        setUserMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!getStoredToken()) {
      setUser(null);
      setBooting(false);
      lastAuxFeedsLoadedUserRef.current = null;
      return;
    }
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }
    const task = (async () => {
      try {
        do {
          refreshQueuedRef.current = false;
          const res = await apiFetch<{ user: UserProfile; holdings: CoinHolding[]; ledger: LedgerEntry[] }>('/api/auth/me');
          refreshRetryRef.current = 0;
          setUser(res.user);
          if (res.user.role === 'ADMIN') {
            setActiveTab((prev) => (prev === 'profile' ? 'profile' : 'admin'));
          } else {
             // Do not reset tab to 'overview' on refresh
          }
          setHoldings(res.holdings);
          setLedger(res.ledger);
          if (lastAuxFeedsLoadedUserRef.current !== res.user.id) {
            lastAuxFeedsLoadedUserRef.current = res.user.id;
            const supportEndpoint = res.user.role === 'ADMIN' ? '/api/admin/support/threads' : '/api/support/threads';
            apiFetch<{ unreadCount?: number }>(supportEndpoint)
              .then((sRes) => {
                setSupportUnreadCount(Number(sRes?.unreadCount || 0));
              })
              .catch(() => {});
            apiFetch<{ notifications?: UserNotification[]; unreadCount?: number }>('/api/notifications')
              .then((nRes) => {
                setNotifications(Array.isArray(nRes?.notifications) ? nRes.notifications : []);
                setNotifUnreadCount(Number(nRes?.unreadCount || 0));
              })
              .catch(() => {});
          }
        } while (refreshQueuedRef.current);
      } catch (err: any) {
        const status = Number(err?.status || 0);
        const sessionRejected = status === 401 || status === 403;
        if (sessionRejected || !getStoredToken()) {
          // Only a rejected/expired session (or an explicit logout) may clear
          // the token. A network blip, cold start or 5xx must never sign the
          // user out.
          setStoredToken(null);
          setUser(null);
          lastAuxFeedsLoadedUserRef.current = null;
          refreshRetryRef.current = 0;
        } else if (!currentUserIdRef.current && refreshRetryRef.current < 20) {
          // Boot with a saved session but the server is unreachable: keep the
          // splash and retry instead of showing the login screen.
          refreshRetryRef.current += 1;
          window.setTimeout(() => {
            refreshProfile().catch(() => {});
          }, 3000);
        }
      } finally {
        setBooting(false);
        refreshInFlightRef.current = null;
      }
    })();
    refreshInFlightRef.current = task;
    return task;
  }, []);

  const updateMainBalance = useCallback((mainBalance: number) => {
    if (!Number.isFinite(mainBalance)) return;
    setUser((current) => (current ? { ...current, main_balance: mainBalance } : current));
  }, []);

  const applyMarketSnapshot = useCallback((pairs: MarketPair[]) => {
    const latestTimestamp = pairs.reduce((latest, pair) => {
      const timestamp = Date.parse(pair.updated_at);
      return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest;
    }, 0);
    if (latestTimestamp > latestMarketTimestampRef.current) {
      latestMarketTimestampRef.current = latestTimestamp;
    }
    setMarkets((previous) => {
      if (previous.length === 0) return pairs;
      const previousBySymbol = new Map(previous.map((pair) => [pair.symbol, pair]));
      return pairs.map((pair) => {
        const old = previousBySymbol.get(pair.symbol);
        if (!old) return pair;
        const nextTs = Date.parse(pair.updated_at);
        const oldTs = Date.parse(old.updated_at);
        // Merge per pair so a cold Worker isolate returning older DB rows never
        // overwrites a newer real-time tick already delivered for that pair.
        if (Number.isFinite(oldTs) && (!Number.isFinite(nextTs) || nextTs < oldTs)) {
          return old;
        }
        // A snapshot without tick history must not wipe the chart data that an
        // earlier snapshot already delivered.
        if ((pair.history?.length || 0) === 0 && (old.history?.length || 0) > 0) {
          return { ...pair, history: old.history };
        }
        return pair;
      });
    });
  }, []);

  useEffect(() => {
    refreshProfile();
    apiFetch<{ pairs: MarketPair[] }>('/api/markets', { cache: 'no-store' })
      .then((res) => applyMarketSnapshot(res.pairs))
      .catch(() => {});
    apiFetch<{ settings: PlatformSettings }>('/api/public/settings')
      .then((res) => setPublicSettings(res.settings))
      .catch(() => {});

    // Prefetch default spot klines so Trade renders all 120 live candles
    // immediately on open. These are ~30 KB each and only matter once the user
    // opens the chart, so they wait for idle time instead of competing with the
    // first screen on mobile.
    let cancelled = false;
    const prefetchKlines = () => {
      if (cancelled) return;
      for (const sym of ['BTC/USDT', 'ETH/USDT', 'SOL/USDT']) {
        apiFetch<{ candles?: unknown[] }>(`/api/markets/klines?symbol=${encodeURIComponent(sym)}&interval=15m&limit=120`)
          .then((res) => {
            if (!Array.isArray(res?.candles) || res.candles.length === 0) return;
            try {
              sessionStorage.setItem(`nepefy_klines_${sym}_15m`, JSON.stringify(res.candles));
            } catch {
              // ignore quota errors
            }
          })
          .catch(() => {});
      }
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    const idleHandle = typeof idle === 'function' ? idle(prefetchKlines, { timeout: 4000 }) : window.setTimeout(prefetchKlines, 3000);
    return () => {
      cancelled = true;
      const cancelIdle = (window as Window & { cancelIdleCallback?: (handle: number) => void }).cancelIdleCallback;
      if (typeof cancelIdle === 'function') cancelIdle(idleHandle);
      else window.clearTimeout(idleHandle);
    };
  }, [applyMarketSnapshot, refreshProfile]);

  // Live WebSocket subscription for spot prices & real-time P2P Escrow/Chat events
  useEffect(() => {
    let closed = false;
    let activeSocket: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let lastMarketFrameAt = 0;
    let marketPollInFlight = false;
    let seq = 0;

    const pollMarkets = async () => {
      if (closed || marketPollInFlight) return;
      marketPollInFlight = true;
      try {
        const res = await apiFetch<{ pairs: MarketPair[] }>('/api/markets', { cache: 'no-store' });
        if (!closed) applyMarketSnapshot(res.pairs);
      } catch {
        // Keep the last good snapshot while the feed reconnects.
      } finally {
        marketPollInFlight = false;
      }
    };

    // Quotes should tick every second like a trading terminal. The Node server
    // pushes a snapshot on every price change (~1s), so while frames are fresh
    // the socket alone is enough. Worker deployments only push once a minute
    // from the cron, so fall back to REST polling every 2s to keep prices
    // moving (the /api/markets route overlays an in-isolate live quote cache).
    const feedWatchdog = setInterval(() => {
      const socketOpen = activeSocket?.readyState === WebSocket.OPEN;
      const frameAge = lastMarketFrameAt > 0 ? Date.now() - lastMarketFrameAt : Infinity;
      const directAge = lastDirectTickAtRef.current > 0 ? Date.now() - lastDirectTickAtRef.current : Infinity;
      const directLive = directAge < 10000;
      setMarketFeedLive(directLive || (socketOpen && frameAge < 70000));
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!directLive && (!socketOpen || frameAge > 2000)) void pollMarkets();
    }, 2000);

    const connect = () => {
      if (closed || activeSocket) return;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getStoredToken();
      const wsUrl = token
        ? `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`
        : `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      activeSocket = ws;
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'MARKET_SNAPSHOT' && Array.isArray(msg.pairs)) {
            lastMarketFrameAt = Date.now();
            setMarketFeedLive(true);
            applyMarketSnapshot(msg.pairs);
            return;
          }

          if (
            msg.type === 'P2P_ORDER_CREATED' ||
            msg.type === 'P2P_RELEASE_REQUEST' ||
            msg.type === 'P2P_ORDER_UPDATED' ||
            msg.type === 'P2P_CHAT_MESSAGE' ||
            msg.type === 'P2P_CHAT_SEEN'
          ) {
            seq += 1;
            setP2pSignal({
              seq,
              type: msg.type,
              orderId: msg.orderId || msg.order?.id,
              order: msg.order,
              message: msg.message,
              seenAt: msg.seenAt,
            });

            const uid = currentUserIdRef.current;
            const ord = msg.order as P2POrder | undefined;

            if (msg.type === 'P2P_RELEASE_REQUEST' && ord && uid && ord.seller_id === uid) {
              const cur = String(ord.fiat_currency || 'USD').toUpperCase();
              const releaseKey = `release:${ord.id}`;
              if (p2pAlertedKeysRef.current.has(releaseKey)) {
                // already announced to this session
              } else {
                p2pAlertedKeysRef.current.add(releaseKey);
                setP2pAlert({
                  orderId: ord.id,
                  title: `Release USDT Request — Order ${ord.id}`,
                  detail: `${ord.buyer_name} marked ${formatFiatAmount(ord.fiat_total, cur)} ${cur} (${ord.payment_method}) as PAID (Ref: ${ord.payment_reference || 'Paid'}). Verify receipt & release ${formatUsd(ord.amount_vusd)} USDT.`,
                  ctaLabel: 'Open Order & Release USDT',
                  urgent: true,
                });
              }
            } else if (msg.type === 'P2P_ORDER_CREATED' && ord && uid && ord.seller_id === uid) {
              const popupKey = `popup:${ord.id}`;
              if (!p2pAlertedKeysRef.current.has(popupKey)) {
                p2pAlertedKeysRef.current.add(popupKey);
                setNewOrderAlert((prev) => (prev?.id === ord.id ? prev : ord));
                // The ONLY P2P sound: it rings with this popup, never again for
                // this order (not on button clicks, accepts or later frames).
                playNotificationSound('info');
                markP2pPopup(ord.id);
              }
              refreshProfile().catch(() => {});
            } else if (msg.type === 'P2P_ORDER_UPDATED' && ord && uid) {
              refreshProfile().catch(() => {});
              if ((ord.status === 'COMPLETED' || ord.status === 'RESOLVED_BUYER') && ord.buyer_id === uid) {
                const completedKey = `completed:${ord.id}`;
                if (!p2pAlertedKeysRef.current.has(completedKey)) {
                  p2pAlertedKeysRef.current.add(completedKey);
                  // If the order room is open the buyer already watched the
                  // success screen — don't show the same message again after.
                  window.setTimeout(() => {
                    if (wasP2pCompletionHandled(ord.id)) return;
                    setP2pAlert({
                      orderId: ord.id,
                      title: `USDT Released — Order ${ord.id}`,
                      detail: `${ord.seller_name} released ${formatUsd(ord.amount_vusd)} USDT into your Main Balance.`,
                      ctaLabel: 'View Order',
                      urgent: false,
                    });
                    window.setTimeout(() => {
                      setP2pAlert((prev) => (prev?.orderId === ord.id ? null : prev));
                    }, 12_000);
                  }, 1_200);
                }
              } else if (ord.status === 'RESOLVED_SELLER' && ord.seller_id === uid) {
                const refundKey = `refunded:${ord.id}`;
                if (!p2pAlertedKeysRef.current.has(refundKey)) {
                  p2pAlertedKeysRef.current.add(refundKey);
                  window.setTimeout(() => {
                    if (wasP2pCompletionHandled(ord.id)) return;
                    setP2pAlert({
                      orderId: ord.id,
                      title: `Escrow Refunded — Order ${ord.id}`,
                      detail: `Admin refunded ${formatUsd(ord.amount_vusd)} USDT escrow to your Main Balance.`,
                      ctaLabel: 'View Order',
                      urgent: false,
                    });
                    window.setTimeout(() => {
                      setP2pAlert((prev) => (prev?.orderId === ord.id ? null : prev));
                    }, 12_000);
                  }, 1_200);
                }
              }
            } else if (
              msg.type === 'P2P_CHAT_MESSAGE' &&
              msg.message &&
              uid &&
              msg.message.sender_id &&
              msg.message.sender_id !== uid
            ) {
                const chatKey = `chat:${msg.message.id}`;
                if (!p2pAlertedKeysRef.current.has(chatKey)) {
                  p2pAlertedKeysRef.current.add(chatKey);
                  setP2pAlert({
                    orderId: msg.orderId,
                    title: `New P2P Message from ${msg.message.sender_name || 'Counterparty'}`,
                    detail: msg.message.body || 'Sent a payment receipt image.',
                    ctaLabel: 'Reply in Order Chat',
                    urgent: false,
                  });
                }
            }
          }

          if (
            msg.type === 'SUPPORT_THREAD_CREATED' ||
            msg.type === 'SUPPORT_THREAD_UPDATED' ||
            msg.type === 'SUPPORT_CHAT_MESSAGE'
          ) {
            seq += 1;
            setSupportSignal({
              seq,
              type: msg.type,
              threadId: msg.threadId || msg.thread?.id,
              thread: msg.thread,
              message: msg.message,
            });

            const role = currentUserRoleRef.current;
            const uid = currentUserIdRef.current;
            const endpoint = role === 'ADMIN' ? '/api/admin/support/threads' : '/api/support/threads';
            if (uid) {
              apiFetch<{ unreadCount?: number }>(endpoint)
                .then((sRes) => setSupportUnreadCount(Number(sRes?.unreadCount || 0)))
                .catch(() => {});
            }

            const isViewingSupport =
              activeTabRef.current === 'support' ||
              (role === 'ADMIN' && activeTabRef.current === 'admin' && adminTabRef.current === 'SUPPORT');

            if (
              msg.type === 'SUPPORT_CHAT_MESSAGE' &&
              msg.message &&
              uid &&
              msg.message.sender_id !== uid &&
              msg.message.sender_role !== 'SYSTEM' &&
              !isViewingSupport
            ) {
              const supportTitle =
                msg.message.sender_role === 'ADMIN'
                  ? 'New Reply from Nepefy Support Admin'
                  : `Support Message from ${msg.message.sender_name || msg.thread?.user_name || 'User'}`;
              const supportDetail = msg.message.body || 'Sent an attachment.';
              setSupportAlert({ title: supportTitle, detail: supportDetail });
              void notifyIncomingNotification({
                id: `support-${Date.now()}`,
                user_id: uid,
                category: 'SYSTEM',
                title: supportTitle,
                message: supportDetail,
                link_tab: 'support',
                is_read: 0,
                created_at: new Date().toISOString(),
              }).then((shown) => {
                if (!shown) playNotificationSound('info');
              });
            }
          }

          if (
            (msg.type === 'CONTACT_INQUIRY_NEW' || msg.type === 'CONTACT_INQUIRY_UPDATED') &&
            msg.inquiry
          ) {
            seq += 1;
            setSupportSignal({
              seq,
              type: msg.type,
              inquiry: msg.inquiry,
            });
            const role = currentUserRoleRef.current;
            const isViewingSupport =
              role === 'ADMIN' && activeTabRef.current === 'admin' && adminTabRef.current === 'SUPPORT';
            if (role === 'ADMIN' && msg.type === 'CONTACT_INQUIRY_NEW' && !isViewingSupport) {
              const inquiryTitle = `New Guest Inquiry · ${msg.inquiry.first_name} ${msg.inquiry.last_name}`;
              const inquiryDetail = msg.inquiry.message || msg.inquiry.email;
              setSupportAlert({ title: inquiryTitle, detail: inquiryDetail });
              void notifyIncomingNotification({
                id: `inquiry-${Date.now()}`,
                user_id: currentUserIdRef.current || '',
                category: 'SYSTEM',
                title: inquiryTitle,
                message: inquiryDetail,
                link_tab: 'support',
                is_read: 0,
                created_at: new Date().toISOString(),
              }).then((shown) => {
                if (!shown) playNotificationSound('info');
              });
            }
          }
          if (msg.type === 'NOTIFICATION_NEW' && msg.notification) {
            const incoming = msg.notification as UserNotification;
            setNotifications((prev) => {
              const exists = prev.some((n) => n.id === incoming.id);
              if (!exists && incoming.is_read === 0) {
                setNotifUnreadCount((c) => c + 1);
              }
              return [incoming, ...prev.filter((n) => n.id !== incoming.id)].slice(0, 40);
            });
            const incomingTone = notificationTone(incoming.category, incoming.title);
            // The matching P2P popup already played its sound in the same
            // instant - don't play a second tone right after it.
            const linkedOrderId =
              typeof incoming.link_tab === 'string' && incoming.link_tab.startsWith('p2p:')
                ? incoming.link_tab.slice(4)
                : null;
            const popupAlreadySounded = wasP2pPopupRecent(linkedOrderId);
            if (popupAlreadySounded) {
              // Avoid double-ringing when the real-time P2P popup already sounded
              // for this exact order event.
              knownNotificationIdsRef.current?.add(incoming.id);
              if (['FUNDING', 'STAKING', 'REWARDS', 'TRADING', 'KYC', 'P2P'].includes(incoming.category)) {
                refreshProfile().catch(() => {});
              }
              return;
            }
            // Prefer the device default notification sound (system notification);
            // fall back to the bundled tone only when system alerts are unavailable.
            void notifyIncomingNotification(incoming).then((shown) => {
              if (!shown) playNotificationSound(incomingTone);
            });
            knownNotificationIdsRef.current?.add(incoming.id);
            setNotifAlert({
              id: incoming.id,
              title: incoming.title,
              message: incoming.message,
              linkTab: incoming.link_tab || null,
            });
            if (['FUNDING', 'STAKING', 'REWARDS', 'TRADING', 'KYC', 'P2P'].includes(incoming.category)) {
              refreshProfile().catch(() => {});
            }
            return;
          }
        } catch {
          // ignore malformed frame
        }
      };

      ws.onerror = () => {
        const directLive = lastDirectTickAtRef.current > 0 && Date.now() - lastDirectTickAtRef.current < 10000;
        if (activeSocket === ws && !directLive) setMarketFeedLive(false);
        try {
          ws.close();
        } catch {
          // The close handler will schedule the reconnect.
        }
      };

      ws.onclose = () => {
        if (activeSocket !== ws) return;
        activeSocket = null;
        if (wsRef.current === ws) wsRef.current = null;
        lastMarketFrameAt = 0;
        const directLive = lastDirectTickAtRef.current > 0 && Date.now() - lastDirectTickAtRef.current < 10000;
        if (!directLive) setMarketFeedLive(false);
        if (!closed) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();

    // Mobile WebViews freeze timers/sockets in the background; when the app
    // comes back to the foreground reconnect immediately so presence is fresh.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (!activeSocket) connect();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      closed = true;
      clearInterval(feedWatchdog);
      document.removeEventListener('visibilitychange', onVisible);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      const ws = activeSocket;
      activeSocket = null;
      if (wsRef.current === ws) wsRef.current = null;
      ws?.close();
    };
  }, [applyMarketSnapshot, refreshProfile]);

  // Direct browser WebSocket to Binance public miniTicker stream for true
  // per-second live prices across Landing Page, Markets, Overview & Spot
  // without waiting on Cloudflare Worker egress or minute-based crons.
  // Automatically falls back to backend /ws + /api/markets polling if blocked.
  useEffect(() => {
    let closed = false;
    let binanceWs: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let failCount = 0;
    const pendingUpdates = new Map<
      string,
      { price: number; open: number; high: number; low: number; quoteVol: number; time: number }
    >();

    const flushMarketUpdates = () => {
      flushTimer = null;
      if (closed || pendingUpdates.size === 0) return;
      const updates = new Map(pendingUpdates);
      pendingUpdates.clear();
      const nowMs = Date.now();
      lastDirectTickAtRef.current = nowMs;
      if (nowMs > latestMarketTimestampRef.current) {
        latestMarketTimestampRef.current = nowMs;
      }
      setMarketFeedLive(true);

      setMarkets((previous) => {
        if (previous.length === 0) return previous;
        let changed = false;
        const next = previous.map((pair) => {
          // Respect active admin target_price overrides.
          if (pair.target_price !== null && pair.target_price > 0) return pair;
          const bSym = pair.symbol.replace('/', '').toUpperCase();
          const tick = updates.get(bSym);
          if (!tick) return pair;
          const decimals = getPriceDecimals(tick.price);
          const displayPrice = Number(tick.price.toFixed(decimals));
          const halfSpread = (Number(pair.spread_bps) || 15) / 20000;
          const bid = Number((displayPrice * (1 - halfSpread)).toFixed(decimals));
          const ask = Number((displayPrice * (1 + halfSpread)).toFixed(decimals));
          const changePct = tick.open > 0 ? Number((((tick.price - tick.open) / tick.open) * 100).toFixed(2)) : pair.change_24h_pct;
          const high24 = Number(tick.high.toFixed(decimals));
          const low24 = Number(tick.low.toFixed(decimals));
          const turnover24 = Number(tick.quoteVol.toFixed(2));
          const prevHistory = Array.isArray(pair.history) ? pair.history : [];
          const lastPt = prevHistory[prevHistory.length - 1];
          let nextHistory = prevHistory;
          if (!lastPt || nowMs - lastPt.time >= 1000) {
            nextHistory = [...prevHistory.slice(-29), { time: nowMs, price: displayPrice, bid, ask }];
          } else if (lastPt.price !== displayPrice) {
            nextHistory = [
              ...prevHistory.slice(0, -1),
              { time: lastPt.time, price: displayPrice, bid, ask },
            ];
          }
          changed = true;
          return {
            ...pair,
            current_price: displayPrice,
            bid,
            ask,
            change_24h_pct: changePct,
            high_24h: high24,
            low_24h: low24,
            turnover_24h: turnover24,
            updated_at: new Date(nowMs).toISOString(),
            history: nextHistory,
          };
        });
        return changed ? next : previous;
      });
    };

    const connectDirect = () => {
      if (closed || binanceWs) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket('wss://stream.binance.com:9443/ws/!miniTicker@arr');
      } catch {
        return;
      }
      binanceWs = ws;

      ws.onmessage = (event) => {
        if (closed) return;
        let payload: unknown;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!Array.isArray(payload) || payload.length === 0) return;

        for (const row of payload) {
          if (!row || typeof row !== 'object') continue;
          const r = row as Record<string, unknown>;
          const rawSym = String(r.s || '').toUpperCase();
          if (!rawSym.endsWith('USDT')) continue;
          const price = Number(r.c);
          if (!Number.isFinite(price) || price <= 0) continue;
          const open = Number(r.o);
          const high = Number(r.h);
          const low = Number(r.l);
          const quoteVol = Number(r.q);
          const eventTime = Number(r.E);
          pendingUpdates.set(rawSym, {
            price,
            open: Number.isFinite(open) && open > 0 ? open : price,
            high: Number.isFinite(high) && high > 0 ? high : price,
            low: Number.isFinite(low) && low > 0 ? low : price,
            quoteVol: Number.isFinite(quoteVol) && quoteVol >= 0 ? quoteVol : 0,
            time: Number.isFinite(eventTime) && eventTime > 0 ? eventTime : Date.now(),
          });
        }
        if (pendingUpdates.size === 0) return;

        failCount = 0;
        if (!flushTimer) {
          flushTimer = setTimeout(flushMarketUpdates, 500);
        }
      };

      ws.onerror = () => {
        try {
          ws.close();
        } catch {
          // handled in onclose
        }
      };

      ws.onclose = () => {
        if (binanceWs !== ws) return;
        binanceWs = null;
        if (closed) return;
        failCount += 1;
        const delay = Math.min(30000, 2000 * Math.pow(2, Math.min(failCount - 1, 4)));
        reconnectTimer = setTimeout(connectDirect, delay);
      };
    };

    connectDirect();

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !binanceWs) {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        connectDirect();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      closed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (flushTimer) clearTimeout(flushTimer);
      pendingUpdates.clear();
      const ws = binanceWs;
      binanceWs = null;
      ws?.close();
    };
  }, []);

  // Authenticate existing WebSocket immediately when user logs in
  useEffect(() => {
    const token = getStoredToken();
    const ws = wsRef.current;
    if (!user || !token || !ws) return;
    const sendAuth = () => {
      try {
        ws.send(JSON.stringify({ type: 'AUTH', token }));
      } catch {
        // The reconnect path will carry the token in the URL.
      }
    };
    if (ws.readyState === WebSocket.OPEN) {
      sendAuth();
    } else if (ws.readyState === WebSocket.CONNECTING) {
      // Login can finish while the first socket is still connecting.
      ws.addEventListener('open', sendAuth, { once: true });
    }
  }, [user?.id]);

  const navigateGuestView = useCallback((view: 'HOME' | 'LOGIN' | 'SIGNUP' | 'DOWNLOAD') => {
    // Inside the installed Android app the public landing page is never shown;
    // any attempt to go "home" while signed out lands on the login screen.
    const targetView = isAndroidAppShell && view === 'HOME' ? 'LOGIN' : view;
    setGuestView(targetView);
    if (typeof window !== 'undefined') {
      const targetPath =
        targetView === 'LOGIN'
          ? '/login'
          : targetView === 'SIGNUP'
            ? '/signup'
            : targetView === 'DOWNLOAD'
              ? '/download'
              : '/';
      const search = targetView === 'SIGNUP' ? window.location.search : '';
      const currentState =
        window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
      const nextState = { ...currentState, nepefyGuestView: targetView };
      if (currentState.nepefyGuestView === targetView) {
        window.history.replaceState(nextState, '', `${targetPath}${search}`);
      } else {
        window.history.pushState(nextState, '', `${targetPath}${search}`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      document.getElementById('root')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Seed the current history entry so the very first Android back press is
  // handled by the app instead of leaving the installed PWA/APK.
  useEffect(() => {
    if (typeof window === 'undefined' || user) return;
    const state = window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
    if (!state.nepefyGuestView) {
      window.history.replaceState({ ...state, nepefyGuestView: guestViewRef.current }, '');
    }
  }, [user]);

  // Guest screens (home / login / signup): hardware back returns to the
  // previously shown guest screen.
  useEffect(() => {
    if (typeof window === 'undefined' || user) return;
    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { nepefyGuestView?: 'HOME' | 'LOGIN' | 'SIGNUP' | 'DOWNLOAD' } | null;
      const nextView = state?.nepefyGuestView;
      if (nextView && nextView !== guestViewRef.current) {
        setGuestView(nextView);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user]);

  // Authenticated sessions stay rooted at "/" with hash-based tab history so
  // mobile hardware Back / Forward walks cleanly through visited pages.
  useEffect(() => {
    if (typeof window === 'undefined' || !user) return;
    if (window.location.pathname !== '/') {
      window.history.replaceState(window.history.state, '', `/#${activeTabRef.current}`);
    }
  }, [user?.id]);

  // Authenticated app: every tab change pushes a clean history entry (unless
  // triggered by browser Back/Forward popstate) so Back & Forward work in order.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!user) {
      activeTabHistoryRef.current = null;
      isPoppingHistoryRef.current = false;
      return;
    }
    const targetHash = `#${activeTab}`;
    if (isPoppingHistoryRef.current) {
      isPoppingHistoryRef.current = false;
      activeTabHistoryRef.current = activeTab;
      return;
    }
    if (activeTabHistoryRef.current === null) {
      activeTabHistoryRef.current = activeTab;
      window.history.replaceState({ nepefyTab: activeTab, nepefySession: true }, '', `/${targetHash}`);
      return;
    }
    if (activeTabHistoryRef.current !== activeTab) {
      activeTabHistoryRef.current = activeTab;
      window.history.pushState({ nepefyTab: activeTab, nepefySession: true }, '', `/${targetHash}`);
    }
  }, [activeTab, user?.id]);

  useEffect(() => {
    if (typeof window === 'undefined' || !user) return;
    const validTabs = new Set<NavKey>([
      'overview',
      'funding',
      'payout',
      'history',
      'p2p',
      'spot',
      'market',
      'staking',
      'presale',
      'rewards',
      'referrals',
      'support',
      'profile',
      'admin',
    ]);
    const homeTab: NavKey = user.role === 'ADMIN' ? 'admin' : 'overview';

    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { nepefyTab?: NavKey; nepefyOverlay?: string } | null;
      const hashTab = window.location.hash.replace('#', '') as NavKey;
      const candidate = state?.nepefyTab || (validTabs.has(hashTab) ? hashTab : undefined);
      const nextTab =
        candidate && validTabs.has(candidate) && (user.role === 'ADMIN' || candidate !== 'admin')
          ? candidate
          : undefined;

      if (nextTab) {
        if (nextTab !== activeTabRef.current) {
          isPoppingHistoryRef.current = true;
          activeTabHistoryRef.current = nextTab;
          setMobileNavOpen(false);
          setOpenPairSheetNonce(0);
          setUserMenuOpen(false);
          setActiveTab(nextTab);
          window.scrollTo({ top: 0 });
          document.getElementById('root')?.scrollTo({ top: 0 });
        }
        return;
      }

      // If user popped past the first authenticated entry into a stale guest/login
      // entry, re-anchor on homeTab so Back never jumps to the wrong place.
      isPoppingHistoryRef.current = true;
      activeTabHistoryRef.current = homeTab;
      setMobileNavOpen(false);
      setOpenPairSheetNonce(0);
      setUserMenuOpen(false);
      setActiveTab(homeTab);
      window.history.replaceState({ nepefyTab: homeTab, nepefySession: true }, '', `/#${homeTab}`);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [user?.id, user?.role]);

  const handleAuthenticated = async (loggedInUser: UserProfile) => {
    setUser(loggedInUser);
    
    // Preserve the current tab if it's valid, otherwise default to overview/admin
    const validTabs = new Set<NavKey>([
      'overview', 'funding', 'payout', 'history', 'p2p', 'spot', 'market',
      'staking', 'presale', 'rewards', 'referrals', 'support', 'profile', 'admin'
    ]);
    const hashTab = window.location.hash.replace('#', '') as NavKey;
    const currentTab = validTabs.has(hashTab) ? hashTab : (loggedInUser.role === 'ADMIN' ? 'admin' : 'overview');
    
    setActiveTab(currentTab);
    
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState(null, '', `/#${currentTab}`);
    }
    await refreshProfile();
  };

  const handleLogout = () => {
    const token = getStoredToken();
    if (token) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        keepalive: true,
      }).catch(() => {});
    }
    setUserMenuOpen(false);
    setMobileProfileMenuOpen(false);
    setStoredToken(null);
    setUser(null);
    lastAuxFeedsLoadedUserRef.current = null;
    setNotifications([]);
    setNotifUnreadCount(0);
    setActiveTab('overview');
    setAdminTab('DASHBOARD');
    setAdminBadges({});
    navigateGuestView('HOME');
  };

  const refreshNotifications = useCallback(async () => {
    if (!getStoredToken()) return;
    try {
      const nRes = await apiFetch<{ notifications?: UserNotification[]; unreadCount?: number }>('/api/notifications');
      const list = Array.isArray(nRes?.notifications) ? nRes.notifications : [];
      const known = knownNotificationIdsRef.current;
      if (known !== null) {
        // Notifications missed while the mobile app was backgrounded (WebSocket
        // frozen/dropped) surface here: play the default sound and show the
        // alert banner for the newest one right away.
        const fresh = list.filter((n) => !known.has(n.id) && n.is_read === 0);
        const newest = fresh[0];
        if (newest) {
          const newestTone = notificationTone(newest.category, newest.title);
          void notifyIncomingNotification(newest).then((shown) => {
            if (!shown) playNotificationSound(newestTone);
          });
          setNotifAlert({
            id: newest.id,
            title: newest.title,
            message: newest.message,
            linkTab: newest.link_tab || null,
          });
          // Balance-affecting notifications missed while backgrounded (e.g. a
          // P2P release credit) must also refresh the wallet profile, exactly
          // like the live WebSocket path does.
          if (
            fresh.some((n) =>
              ['FUNDING', 'STAKING', 'REWARDS', 'TRADING', 'KYC', 'P2P'].includes(n.category),
            )
          ) {
            refreshProfile().catch(() => {});
          }
        }
      }
      knownNotificationIdsRef.current = new Set(list.map((n) => n.id));
      setNotifications(list);
      setNotifUnreadCount(Number(nRes?.unreadCount || 0));
    } catch {
      // ignore transient poll error
    }
  }, []);

  // Keep notifications live even when the socket is unavailable: refresh on
  // visibility return and poll periodically while logged in.
  useEffect(() => {
    if (!user?.id) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        refreshNotifications().catch(() => {});
        refreshProfile().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    const interval = window.setInterval(() => {
      refreshNotifications().catch(() => {});
    }, 30000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(interval);
    };
  }, [user?.id, refreshNotifications]);

  const handleMarkNotificationsRead = async (id?: string) => {
    const res = await apiFetch<{ unreadCount: number }>('/api/notifications/read', {
      method: 'POST',
      body: JSON.stringify(id ? { id } : {}),
    });
    setNotifications((prev) =>
      prev.map((n) => (id ? (n.id === id ? { ...n, is_read: 1 } : n) : { ...n, is_read: 1 }))
    );
    setNotifUnreadCount(Number(res.unreadCount || 0));
  };

  // Navigate from a notification link_tab. P2P links may carry a deep-linked
  // order id ("p2p:<orderId>") — open that exact order room (which shows the
  // Completed/Cancelled screen for settled orders).
  const navigateFromLinkTab = useCallback(
    (raw: string) => {
      const sepIdx = raw.indexOf(':');
      const tab = sepIdx >= 0 ? raw.slice(0, sepIdx) : raw;
      const orderId = sepIdx >= 0 ? raw.slice(sepIdx + 1) : null;
      if (user?.role === 'ADMIN') {
        const adminRouteMap: Record<string, AdminTab> = {
          support: 'SUPPORT',
          funding: 'DEPOSITS',
          p2p: 'P2P',
          staking: 'STAKING',
          spot: 'SPOT',
          rewards: 'REWARDS',
          presale: 'PRESALE',
        };
        if (tab === 'profile') {
          setActiveTab('profile');
        } else {
          setAdminTab(adminRouteMap[tab] || 'DASHBOARD');
          setActiveTab('admin');
        }
      } else {
        if (tab === 'p2p' && orderId) setFocusP2pOrderId(orderId);
        setActiveTab(tab as NavKey);
      }
    },
    [user?.role],
  );

  // A tapped OS-level (Web Push) notification asks the service worker to focus
  // this window and post the link — route the user to the linked tab/order.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; linkTab?: string } | null;
      if (data && data.type === 'NEPEFY_PUSH_CLICK' && typeof data.linkTab === 'string' && data.linkTab) {
        navigateFromLinkTab(data.linkTab);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigateFromLinkTab]);

  // Keep the Android shell's native background alert poller running while the
  // user is signed in (and stop it after logout).
  useEffect(() => {
    syncAndroidBackgroundAlerts(getStoredToken());
  }, [user?.id]);

  // Presence heartbeat: keeps users.last_seen_at fresh so other users see an
  // accurate online/offline badge (P2P market, order chat) across devices and
  // server instances.
  useEffect(() => {
    if (!user) return;
    const ping = () => {
      if (document.visibilityState !== 'visible') return;
      apiFetch('/api/presence/ping', { method: 'POST' }).catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, 20000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') ping();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [user?.id]);

  // Android shell: consume the link from a tapped native notification once the
  // signed-in shell is ready, and route to that tab / P2P order room.
  useEffect(() => {
    if (!user) return;
    const flush = () => {
      try {
        const bridge = (window as unknown as { NepefyAndroid?: any }).NepefyAndroid;
        const link = bridge?.consumePendingLinkTab?.();
        if (typeof link === 'string' && link) navigateFromLinkTab(link);
      } catch {
        /* ignore */
      }
    };
    (window as unknown as { __nepefyFlushPendingLink?: () => void }).__nepefyFlushPendingLink = flush;
    flush();
    return () => {
      const w = window as unknown as { __nepefyFlushPendingLink?: () => void };
      if (w.__nepefyFlushPendingLink === flush) delete w.__nepefyFlushPendingLink;
    };
  }, [navigateFromLinkTab, user?.id]);

  if (booting) {
    return (
      <div className="min-h-dvh bg-[#000000] flex flex-col items-center justify-center gap-4 px-6">
        <NepefyLogo size="lg" loading />
      </div>
    );
  }

  const effectiveGuestView: 'HOME' | 'LOGIN' | 'SIGNUP' | 'DOWNLOAD' =
    isAndroidAppShell && guestView === 'HOME' ? 'LOGIN' : guestView;

  if (!user) {
    if (effectiveGuestView === 'DOWNLOAD') {
      return (
        <Suspense
          fallback={
            <div className="min-h-dvh bg-[#000000] flex flex-col items-center justify-center gap-4 px-6">
              <NepefyLogo size="lg" loading />
            </div>
          }
        >
          <ApkLandingPage
            publicSettings={publicSettings}
            onBackHome={() => navigateGuestView('HOME')}
            onGoLogin={() => navigateGuestView('LOGIN')}
            onGoSignup={() => navigateGuestView('SIGNUP')}
          />
        </Suspense>
      );
    }
    if (effectiveGuestView === 'HOME') {
      return (
        <Suspense
          fallback={
            <div className="min-h-dvh bg-[#000000] flex flex-col items-center justify-center gap-4 px-6">
              <NepefyLogo size="lg" loading />
            </div>
          }
        >
          <HomePage
            markets={markets}
            marketFeedLive={marketFeedLive}
            publicSettings={publicSettings}
            onOpenAuth={(mode) => navigateGuestView(mode)}
            onOpenDownloadPage={() => navigateGuestView('DOWNLOAD')}
          />
        </Suspense>
      );
    }
    return (
      <Suspense
        fallback={
          <div className="min-h-dvh bg-[#000000] flex flex-col items-center justify-center gap-3.5 px-6">
            <NepefyMark size={44} loading />
            <span className="text-xs font-medium text-[#9B8F79]">
              {effectiveGuestView === 'SIGNUP' ? 'Loading sign up...' : 'Loading sign in...'}
            </span>
          </div>
        }
      >
        {effectiveGuestView === 'SIGNUP' ? (
          <SignupPage
            onBackHome={() => navigateGuestView('HOME')}
            onGoLogin={() => navigateGuestView('LOGIN')}
            onAuthenticated={handleAuthenticated}
          />
        ) : (
          <LoginPage
            onBackHome={() => navigateGuestView('HOME')}
            onGoSignup={() => navigateGuestView('SIGNUP')}
            onAuthenticated={handleAuthenticated}
            hideBackHome={isAndroidAppShell}
            latestAppVersion={publicSettings?.androidApkVersion}
            apkDownloadUrl={publicSettings?.androidApkUrl}
          />
        )}
      </Suspense>
    );
  }

  const isAdmin = user.role === 'ADMIN';
  const isMobileHomeTab = !isAdmin && activeTab === 'overview';

  const userInitials =
    user.full_name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0]?.toUpperCase())
      .join('') || 'U';

  const renderSidebarNavigation = (closeDrawerOnSelect: boolean, collapsed = false) => {
    if (isAdmin) {
      if (collapsed) {
        return (
          <nav className="py-2 px-2 space-y-1 flex-1 overflow-y-auto overflow-x-hidden">
            {ADMIN_NAV_GROUPS.flatMap((group) => group.items).map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === 'admin' && adminTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  onClick={() => {
                    setAdminTab(item.id);
                    setActiveTab('admin');
                    if (closeDrawerOnSelect) setMobileNavOpen(false);
                  }}
                  className={`relative w-11 h-11 mx-auto flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                      : 'text-[#9B8F79] hover:bg-[#171717] hover:text-[#E2E2EA]'
                  }`}
                >
                  <Icon className="w-[19px] h-[19px] shrink-0" />
                </button>
              );
            })}
          </nav>
        );
      }
      return (
        <nav className="p-3 space-y-2 flex-1 overflow-y-auto">
          {ADMIN_NAV_GROUPS.map((group) => {
            const isOpen = openAdminGroups[group.category] ?? true;
            const hasActiveChild = group.items.some((item) => activeTab === 'admin' && adminTab === item.id);
            const groupBadgeTotal = group.items.reduce((sum, item) => {
              const rawBadge = adminBadges[item.id];
              const count =
                item.id === 'SUPPORT'
                  ? rawBadge?.count ?? (supportUnreadCount > 0 ? supportUnreadCount : 0)
                  : rawBadge?.count ?? 0;
              return sum + (count > 0 ? count : 0);
            }, 0);

            return (
              <div key={group.category} className="rounded-xl border border-[#262626]/70 bg-[#0a0a0a]/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() =>
                    setOpenAdminGroups((prev) => ({
                      ...prev,
                      [group.category]: !(prev[group.category] ?? true),
                    }))
                  }
                  aria-expanded={isOpen}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
                    hasActiveChild ? 'text-[#E2E2EA] bg-[#171717]/80' : 'text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717]/50'
                  }`}
                >
                  <span className="truncate">{group.category}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {!isOpen && groupBadgeTotal > 0 && (
                      <span className="px-1.5 py-0.5 text-xs font-bold font-mono-tabular bg-[#F0B90B] text-[#000000] rounded leading-none">
                        {groupBadgeTotal}
                      </span>
                    )}
                    {isOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 text-[#9B8F79]" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-[#9B8F79]" />
                    )}
                  </span>
                </button>

                {isOpen && (
                  <div className="p-1.5 space-y-0.5 border-t border-[#262626]/60 bg-[#0d0d0d]/60">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeTab === 'admin' && adminTab === item.id;
                      const rawBadge = adminBadges[item.id];
                      const badgeCount =
                        item.id === 'SUPPORT'
                          ? rawBadge?.count ?? (supportUnreadCount > 0 ? supportUnreadCount : undefined)
                          : rawBadge?.count;
                      const isUrgent =
                        item.id === 'SUPPORT'
                          ? Boolean(badgeCount && badgeCount > 0)
                          : Boolean(rawBadge?.urgent);

                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setAdminTab(item.id);
                            setActiveTab('admin');
                            if (closeDrawerOnSelect) setMobileNavOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                            isActive
                              ? 'bg-[#171717] text-[#F0B90B] font-semibold border border-[#262626]'
                              : 'text-[#9B8F79] hover:bg-[#171717]/70 hover:text-[#E2E2EA] font-medium border border-transparent'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F0B90B]' : 'text-[#9B8F79]'}`} />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {badgeCount !== undefined && badgeCount > 0 && (
                            <span
                              className={
                                isUrgent
                                  ? 'px-1.5 py-0.5 text-xs font-bold font-mono-tabular bg-[#F0B90B] text-[#000000] rounded-md shrink-0'
                                  : 'px-1.5 py-0.5 text-xs font-semibold font-mono-tabular bg-[#171717] text-[#D3C5AC] rounded-md shrink-0'
                              }
                            >
                              {badgeCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          {closeDrawerOnSelect && (
            <button
              type="button"
              onClick={() => {
                setMobileNavOpen(false);
                handleLogout();
              }}
              className="mt-1 w-full flex items-center gap-2.5 px-2.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap text-[#ff3b3b] bg-[#ff3b3b]/10 hover:bg-[#ff3b3b]/20 border border-[#ff3b3b]/35 cursor-pointer"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="truncate">Logout</span>
              </span>
            </button>
          )}
          <div className="pt-2 text-center text-[10px] font-medium text-[#9B8F79] font-mono-tabular">
            Nepefy {isInstalledAndroidApp() ? `App v${getInstalledAppVersion() || ''}`.trim() : 'Web'}
          </div>
        </nav>
      );
    }

    return (
      <nav className={`${collapsed ? 'py-2 px-2' : 'p-4 pt-2'} space-y-1 flex-1 overflow-y-auto overflow-x-hidden`}>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.key;
          if (collapsed) {
            return (
              <button
                key={item.key}
                type="button"
                title={item.label}
                aria-label={item.label}
                onClick={() => {
                  setActiveTab(item.key);
                  if (closeDrawerOnSelect) setMobileNavOpen(false);
                }}
                className={`relative w-11 h-11 mx-auto flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#F0B90B]/15 text-[#F0B90B]'
                    : 'text-[#9B8F79] hover:bg-[#171717] hover:text-[#E2E2EA]'
                }`}
              >
                <Icon className={`w-[19px] h-[19px] shrink-0 ${isActive ? 'text-[#F0B90B]' : 'text-[#9B8F79]'}`} />
                {item.key === 'support' && supportUnreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#F0B90B]" />
                )}
              </button>
            );
          }
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setActiveTab(item.key);
                if (closeDrawerOnSelect) setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm rounded-lg transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#171717] text-[#F0B90B] font-semibold'
                  : 'text-[#9B8F79] hover:bg-[#171717]/70 hover:text-[#E2E2EA] font-medium'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F0B90B]' : 'text-[#9B8F79]'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.key === 'support' && supportUnreadCount > 0 && (
                <span className="px-1.5 py-0.5 text-xs font-bold font-mono-tabular bg-[#F0B90B] text-[#000000] rounded-md shrink-0">
                  {supportUnreadCount}
                </span>
              )}
            </button>
          );
        })}
        {closeDrawerOnSelect && (
          <button
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              handleLogout();
            }}
            className="mt-2 w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold rounded-lg border border-[#ff3b3b]/35 bg-[#ff3b3b]/10 transition-colors whitespace-nowrap text-[#ff3b3b] hover:bg-[#ff3b3b]/20 cursor-pointer"
          >
            <span className="flex items-center gap-3 min-w-0">
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="truncate">Logout</span>
            </span>
          </button>
        )}
        <div className="pt-3 text-center text-[10px] font-medium text-[#9B8F79] font-mono-tabular">
          Nepefy {isInstalledAndroidApp() ? `App v${getInstalledAppVersion() || ''}`.trim() : 'Web'}
        </div>
      </nav>
    );
  };

  return (
    <div
      className={`min-h-dvh bg-[#000000] text-[#E2E2EA] flex flex-col ${
        isMobileHomeTab ? 'mobile-home-shell' : ''
      }`}
    >
      {/* Mobile Sidebar Drawer (< 1024px) */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative w-64 max-w-full bg-[#0d0d0d] border-r border-[#262626] flex flex-col justify-between z-10 h-full">
            <div className="flex-1 flex flex-col min-h-0">
              <div className="min-h-16 px-5 border-b border-[#262626] flex items-center justify-between shrink-0 pt-[env(safe-area-inset-top)]">
                <div className="flex items-center gap-2">
                  <NepefyLogo size="sm" />
                  {isAdmin && (
                    <span className="text-xs font-bold uppercase tracking-wider text-[#F0B90B]">
                      Admin
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileNavOpen(false)}
                  className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {renderSidebarNavigation(true)}
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Top Primary Command Bar (>= 1024px) */}
      <header className="hidden lg:block sticky top-0 z-40 bg-obsidian-card border-b border-cyan-border/40">
        <div className="max-w-[1560px] mx-auto h-14 px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (isAdmin) {
                  setAdminTab('DASHBOARD');
                  setActiveTab('admin');
                } else {
                  setActiveTab('overview');
                }
              }}
              className="flex items-center gap-2.5 shrink-0 cursor-pointer"
            >
              <NepefyLogo size="sm" />
              {isAdmin && (
                <span className="px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider bg-[#F0B90B]/15 text-[#F0B90B] border border-[#F0B90B]/30 rounded">
                  Admin Console
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => {
                setQrPairParams(null);
                setQrConnectOpen(true);
              }}
              title="Scan QR to connect Mobile or Desktop"
              aria-label="QR Device Connect"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] transition-colors shrink-0 cursor-pointer"
            >
              <QrCode className="w-4 h-4 text-[#F0B90B]" />
            </button>

            <NotificationBell
              notifications={notifications}
              unreadCount={notifUnreadCount}
              onMarkRead={handleMarkNotificationsRead}
              onOpen={() => {
                refreshNotifications().catch(() => {});
              }}
              onNavigateTab={(t) => navigateFromLinkTab(t)}
            />

            <button
              type="button"
              onClick={() => setActiveTab('support')}
              aria-label="Support"
              title="Support"
              className={`relative h-10 w-10 rounded-full transition-colors flex items-center justify-center cursor-pointer ${
                activeTab === 'support'
                  ? 'text-[#F0B90B] bg-[#171717]'
                  : 'text-[#9B8F79] hover:text-[#F0B90B] hover:bg-[#171717]'
              }`}
            >
              <Headphones className="w-5 h-5" />
              {supportUnreadCount > 0 && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full border border-[#0d0d0d] bg-[#F0B90B]" />
              )}
            </button>

            {/* Top-Right Account Menu Dropdown */}
            <div className="relative" ref={desktopUserMenuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                aria-label="Open account menu"
                title="Account menu"
                className="h-10 w-10 rounded-full hover:bg-[#171717] transition-colors flex items-center justify-center gap-1 cursor-pointer"
              >
                <span className="relative shrink-0">
                  <span className="w-8 h-8 rounded-full bg-[#171717] overflow-hidden flex items-center justify-center">
                    {user.avatar_url ? (
                      <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-bold text-[#E2E2EA]">{userInitials}</span>
                    )}
                  </span>
                  {user.kyc_status === 'VERIFIED' && (
                    <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#0d0d0d]">
                      <VerifiedBadge size={13} />
                    </span>
                  )}
                </span>
              </button>

              {userMenuOpen && (
                <>
                  <button
                    type="button"
                    aria-label="Close profile menu"
                    onClick={() => setUserMenuOpen(false)}
                    className="fixed inset-0 z-40 cursor-default"
                  />
                  <div
                    role="menu"
                    className="absolute top-full right-0 mt-2 w-64 bg-[#0a0a0a] border border-[#262626] rounded-xl shadow-2xl overflow-hidden z-50"
                  >
                  <div className="p-3.5 border-b border-[#262626] bg-[#0d0d0d]">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-lg border border-[#262626] bg-[#171717] overflow-hidden shrink-0 flex items-center justify-center">
                        {user.avatar_url ? (
                          <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-xs font-bold text-[#E2E2EA]">{userInitials}</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1 text-xs font-semibold text-[#E2E2EA]">
                          <span className="truncate">{user.full_name}</span>
                          {user.kyc_status === 'VERIFIED' && <VerifiedBadge size={14} />}
                        </div>
                        <div className="text-xs font-mono-tabular text-[#9B8F79] truncate">
                          UID: {user.uid || user.id}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="p-1.5 space-y-0.5">
                    <div className="px-2.5 pt-1 pb-1 text-xs font-semibold uppercase tracking-wider text-[#9B8F79]">
                      Profile &amp; Security
                    </div>
                    {(
                      [
                        { key: 'PERSONAL', label: 'Personal Info', icon: UserIcon },
                        { key: 'PAYMENT', label: 'Payment Methods', icon: CreditCard },
                        { key: 'SECURITY', label: 'Password', icon: Lock },
                        { key: '2FA', label: '2FA Authenticator', icon: ShieldCheck },
                        { key: 'ABOUT', label: 'About', icon: Info },
                      ] as const
                    ).map((item) => {
                      const ItemIcon = item.icon;
                      const isActive = activeTab === 'profile' && profileSubTab === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setProfileSubTab(item.key);
                            setActiveTab('profile');
                            setUserMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#171717] text-[#F0B90B] font-semibold'
                              : 'text-[#E2E2EA] hover:bg-[#171717] hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <ItemIcon
                              className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#F0B90B]' : 'text-[#9B8F79]'}`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.key === '2FA' && (
                            <span
                              className={`text-xs font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                                user.two_fa_enabled
                                  ? 'bg-[#3FE397]/15 text-[#3FE397]'
                                  : 'bg-[#171717] text-[#9B8F79]'
                              }`}
                            >
                              {user.two_fa_enabled ? 'ON' : 'OFF'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="p-1.5 border-t border-[#262626]">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-[#ff3b3b] hover:bg-[#ff3b3b]/10 rounded-lg transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>Logout</span>
                    </button>
                    <div className="pt-1 text-center text-[10px] font-medium text-[#9B8F79] font-mono-tabular">
                      Nepefy {isInstalledAndroidApp() ? `App v${getInstalledAppVersion() || ''}`.trim() : 'Web'}
                    </div>
                  </div>
                </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Secondary Live Market Ticker Tape (Desktop) */}
        <div className="border-t border-cyan-border/25 bg-obsidian">
          <div className="max-w-[1560px] mx-auto px-6 py-0.5 flex items-center">
            <LiveCoinTicker
              markets={markets}
              onSelectCoin={(symbol) => {
                if (symbol) setSpotSelectedSymbol(symbol);
                if (isAdmin) {
                  setAdminTab('SPOT');
                  setActiveTab('admin');
                } else {
                  setActiveTab('spot');
                }
              }}
            />
          </div>
        </div>
      </header>

      <GlobalErrorPopup />

      {/* Mobile Compact Header (< 1024px) */}
      <header
        className={
          isMobileHomeTab
            ? 'mobile-home-header lg:hidden sticky top-0 z-30 flex h-[calc(2.75rem+env(safe-area-inset-top))] items-center justify-between gap-2 bg-[#181920]/90 px-[1mm] pt-[env(safe-area-inset-top)] backdrop-blur-xl shadow-[0_1px_6px_rgba(0,0,0,0.18)]'
            : 'lg:hidden sticky top-0 z-30 h-[calc(4rem+env(safe-area-inset-top))] border-b border-cyan-border/30 bg-obsidian-card/95 backdrop-blur-sm px-3.5 sm:px-4 flex items-center justify-between gap-3 pt-[env(safe-area-inset-top)]'
        }
      >
        {isMobileHomeTab ? (
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="flex min-h-[40px] shrink-0 items-center"
            aria-label="Nepefy Home"
          >
            <NepefyLogo size="sm" />
          </button>
        ) : (
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="min-w-[44px] min-h-[44px] -ml-3 flex items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA] rounded-lg shrink-0"
              aria-label="Open navigation"
            >
              <span className="flex flex-col items-center gap-[2px]" aria-hidden="true">
                <span className="h-[4px] w-[4px] rounded-full bg-current" />
                <span className="h-[4px] w-[4px] rounded-full bg-current" />
                <span className="h-[4px] w-[4px] rounded-full bg-current" />
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab(isAdmin ? 'admin' : 'overview')}
              className="flex items-center gap-2 shrink-0 min-h-[44px]"
            >
              <NepefyLogo size="sm" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {!isMobileHomeTab && <PWAInstallButton />}
          {!isMobileHomeTab && !isAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              aria-label="Transaction History"
              title="Transaction History"
              className={`min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full transition-colors shrink-0 ${
                activeTab === 'history'
                  ? 'text-[#F0B90B] bg-[#171717]'
                  : 'text-[#9B8F79] hover:text-[#F0B90B] hover:bg-[#171717]'
              }`}
            >
              <History className="w-5 h-5" />
            </button>
          )}
          {!isMobileHomeTab && (
            <button
              type="button"
              onClick={() => {
                setQrPairParams(null);
                setQrConnectOpen(true);
              }}
              aria-label="QR Device Connect"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#F0B90B] hover:bg-[#171717] transition-colors shrink-0"
            >
              <QrCode className="w-5 h-5" />
            </button>
          )}

          <NotificationBell
            notifications={notifications}
            unreadCount={notifUnreadCount}
            onMarkRead={handleMarkNotificationsRead}
            onOpen={() => {
              refreshNotifications().catch(() => {});
            }}
            onNavigateTab={(t) => navigateFromLinkTab(t)}
          />

          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMobileProfileMenuOpen((v) => !v)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full"
              aria-label="Open profile menu"
              aria-haspopup="menu"
              aria-expanded={mobileProfileMenuOpen}
            >
              <span className="relative shrink-0">
                {isMobileHomeTab ? (
                  <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[#ffb732] text-[#181920]">
                    {user.avatar_url ? (
                      <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="material-symbols-outlined text-[18px] leading-none">person</span>
                    )}
                  </span>
                ) : (
                  <span className="w-8 h-8 rounded-full border border-[#262626] bg-[#171717] overflow-hidden flex items-center justify-center">
                    {user.avatar_url ? (
                      <img src={user.avatar_url} alt={user.full_name} className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-xs font-bold text-[#E2E2EA]">{userInitials}</span>
                    )}
                  </span>
                )}
                {!isMobileHomeTab && user.kyc_status === 'VERIFIED' && (
                  <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#0d0d0d]">
                    <VerifiedBadge size={13} />
                  </span>
                )}
              </span>
            </button>

            {mobileProfileMenuOpen && (
              <>
                <button
                  type="button"
                  aria-label="Close profile menu"
                  onClick={() => setMobileProfileMenuOpen(false)}
                  className="fixed inset-0 z-40 cursor-default"
                />
                <div
                  role="menu"
                  className="mobile-profile-menu absolute right-0 top-full z-50 mt-2 w-56 rounded-xl border border-white/10 bg-[#1e2029] p-1.5 shadow-2xl"
                >
                  <div className="mb-1 border-b border-white/10 px-2.5 py-2">
                    <div className="truncate text-xs font-semibold text-[#f4f5f7]">{user.full_name}</div>
                    <div className="truncate text-[10px] text-[#a1a5b4]">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileSubTab('PERSONAL');
                      setActiveTab('profile');
                      setMobileProfileMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium text-[#f4f5f7] hover:bg-[#2d303d] rounded-lg transition-colors"
                  >
                    <UserIcon className="w-4 h-4 shrink-0" />
                    <span>My Profile</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setQrPairParams(null);
                      setQrConnectOpen(true);
                      setMobileProfileMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium text-[#f4f5f7] hover:bg-[#2d303d] rounded-lg transition-colors"
                  >
                    <QrCode className="w-4 h-4 shrink-0" />
                    <span>QR Device Connect</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileProfileMenuOpen(false);
                      setMobileNavOpen(true);
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-medium text-[#f4f5f7] hover:bg-[#2d303d] rounded-lg transition-colors"
                  >
                    <Menu className="w-4 h-4 shrink-0" />
                    <span>All Services</span>
                  </button>
                  <div className="my-1 h-px bg-white/10" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMobileProfileMenuOpen(false);
                      handleLogout();
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 text-[13px] font-semibold text-[#ff6b6b] hover:bg-[#ff6b6b]/10 rounded-lg transition-colors"
                  >
                    <LogOut className="w-4 h-4 shrink-0" />
                    <span>Logout</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {publicSettings?.maintenanceMode && user.role !== 'ADMIN' && (
          <div className="border-b border-[#F0B90B]/30 bg-[#F0B90B]/10 px-6 lg:px-8 py-2.5 flex items-center gap-2.5 text-xs text-[#F0B90B]">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#F0B90B]" />
            <div>
              <span className="font-semibold">Scheduled Maintenance Mode: </span>
              <span className="text-[#E2E2EA]">{publicSettings.maintenanceMessage}</span>
            </div>
          </div>
        )}

        {newOrderAlert && (
          <Suspense fallback={null}>
            <P2PNewOrderModal
            order={newOrderAlert}
            onAccept={() => {
              const ord = newOrderAlert;
              setNewOrderAlert(null);
              setAcceptedOrderAlert(ord);
              // No extra tone here: the seller already heard the alert when the
              // new-order popup appeared, and this is their own tap.
              // Accepting starts the payment countdown server-side; refresh the
              // order so the confirmation sheet shows the real timer.
              apiFetch<{ order?: P2POrder }>(`/api/p2p/orders/${ord.id}/accept`, { method: 'POST' })
                .then((res) => {
                  if (res.order) {
                    setAcceptedOrderAlert((prev) => (prev && prev.id === ord.id ? res.order! : prev));
                  }
                })
                .catch(() => {});
            }}
            onChat={() => {
              const id = newOrderAlert.id;
              setNewOrderAlert(null);
              setFocusP2pChat(true);
              setFocusP2pOrderId(id);
              setActiveTab('p2p');
            }}
            onDismiss={() => setNewOrderAlert(null)}
            onDecline={() => {
              const id = newOrderAlert.id;
              setNewOrderAlert(null);
              apiFetch(`/api/p2p/orders/${id}/decline`, { method: 'POST' })
                .then(() => {
                  refreshProfile().catch(() => {});
                })
                .catch((err: any) => {
                  setP2pAlert({
                    orderId: id,
                    title: 'Could not decline order',
                    detail: err?.message || 'Please try again from the order room.',
                    ctaLabel: 'View Order',
                    urgent: false,
                  });
                });
            }}
            />
          </Suspense>
        )}

        {acceptedOrderAlert && (
          <Suspense fallback={null}>
            <P2POrderAcceptedModal
            order={acceptedOrderAlert}
            onViewDetails={() => {
              const id = acceptedOrderAlert.id;
              setAcceptedOrderAlert(null);
              setFocusP2pChat(false);
              setFocusP2pOrderSeed(acceptedOrderAlert);
              setFocusP2pOrderId(id);
              setActiveTab('p2p');
            }}
            onChat={() => {
              const id = acceptedOrderAlert.id;
              setAcceptedOrderAlert(null);
              setFocusP2pChat(true);
              setFocusP2pOrderSeed(acceptedOrderAlert);
              setFocusP2pOrderId(id);
              setActiveTab('p2p');
            }}
            onBackToOrders={() => {
              setAcceptedOrderAlert(null);
              setActiveTab('p2p');
            }}
            onDismiss={() => setAcceptedOrderAlert(null)}
            />
          </Suspense>
        )}

        {p2pAlert && (
          <div
            className={`border-b px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
              p2pAlert.urgent
                ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#E2E2EA]'
                : 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#E2E2EA]'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <BellRing
                className={`w-4 h-4 shrink-0 mt-0.5 ${p2pAlert.urgent ? 'text-[#3FE397]' : 'text-[#F0B90B]'}`}
              />
              <div className="min-w-0">
                <span className="font-semibold">{p2pAlert.title}: </span>
                <span className="text-[#D3C5AC]">{p2pAlert.detail}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isAdmin) {
                    setAdminTab('P2P');
                    setActiveTab('admin');
                  } else {
                    setFocusP2pOrderId(p2pAlert.orderId);
                    setActiveTab('p2p');
                  }
                  setP2pAlert(null);
                }}
                className={`px-3 py-1.5 font-semibold rounded-lg whitespace-nowrap ${
                  p2pAlert.urgent
                    ? 'bg-[#00C77E] hover:bg-[#00A96B] text-white'
                    : 'bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000]'
                }`}
              >
                {p2pAlert.ctaLabel}
              </button>
              <button
                type="button"
                onClick={() => setP2pAlert(null)}
                className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 inline-flex items-center justify-center p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {supportAlert && (
          <div className="border-b px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3 text-xs bg-[#0a0a0a] border-[#F0B90B]/30 text-[#E2E2EA]">
            <div className="flex items-start gap-2.5 min-w-0">
              <Headphones className="w-4 h-4 shrink-0 mt-0.5 text-[#F0B90B]" />
              <div className="min-w-0">
                <span className="font-semibold">{supportAlert.title}: </span>
                <span className="text-[#D3C5AC]">{supportAlert.detail}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isAdmin) {
                    setAdminTab('SUPPORT');
                    setActiveTab('admin');
                  } else {
                    setActiveTab('support');
                  }
                  setSupportAlert(null);
                }}
                className="px-3 py-1.5 font-semibold rounded-lg text-[#000000] bg-[#F0B90B] hover:bg-[#FFD87F] whitespace-nowrap"
              >
                Open Support Chat
              </button>
              <button
                type="button"
                onClick={() => setSupportAlert(null)}
                className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 inline-flex items-center justify-center p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded"
                aria-label="Dismiss support notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {notifAlert && (
          <div className="border-b px-4 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3 text-xs bg-[#0a0a0a] border-[#F0B90B]/30 text-[#E2E2EA]">
            <div className="flex items-start gap-2.5 min-w-0">
              <img src="/icon.svg" alt="" aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 rounded-[4px]" />
              <div className="min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#F0B90B]">
                  Nepefy Exchange
                </div>
                <div className="mt-0.5">
                  <span className="font-semibold">{notifAlert.title}: </span>
                  <span className="text-[#D3C5AC]">{notifAlert.message}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {notifAlert.linkTab && (
                <button
                  type="button"
                  onClick={() => {
                    handleMarkNotificationsRead(notifAlert.id).catch(() => {});
                    navigateFromLinkTab(notifAlert.linkTab as string);
                    setNotifAlert(null);
                  }}
                  className="px-3 py-1.5 font-semibold rounded-lg text-[#000000] bg-[#F0B90B] hover:bg-[#FFD87F] whitespace-nowrap"
                >
                  View
                </button>
              )}
              <button
                type="button"
                onClick={() => setNotifAlert(null)}
                className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 inline-flex items-center justify-center p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded"
                aria-label="Dismiss notification"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="flex-1 flex min-w-0">
          <aside
            className={`hidden lg:flex lg:flex-col shrink-0 border-r border-[#262626] bg-[#0d0d0d] transition-[width] duration-200 ${
              desktopSidebarHidden ? 'w-16' : 'w-60'
            }`}
          >
            <div className="sticky top-[89px] max-h-[calc(100vh-89px)] flex flex-col flex-1 overflow-hidden">
              <div className={`${desktopSidebarHidden ? 'px-2 pt-3 pb-2' : 'px-4 pt-3 pb-2'} border-b border-[#262626] shrink-0`}>
                <button
                  type="button"
                  onClick={toggleDesktopSidebar}
                  title={desktopSidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
                  aria-label={desktopSidebarHidden ? 'Show sidebar' : 'Hide sidebar'}
                  className={
                    desktopSidebarHidden
                      ? 'w-11 h-9 mx-auto flex items-center justify-center rounded-lg text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] transition-colors cursor-pointer'
                      : 'w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-[#171717] transition-colors cursor-pointer whitespace-nowrap'
                  }
                >
                  {desktopSidebarHidden ? (
                    <PanelLeftOpen className="w-4 h-4 shrink-0" />
                  ) : (
                    <>
                      <PanelLeftClose className="w-4 h-4 shrink-0" />
                      <span>Hide Sidebar</span>
                    </>
                  )}
                </button>
              </div>
              {renderSidebarNavigation(false, desktopSidebarHidden)}
            </div>
          </aside>
          <div className="flex-1 flex flex-col min-w-0">
            <main
              className={`flex-1 w-full mx-auto ${
                !isAdmin && activeTab === 'p2p' ? 'pb-0 lg:pb-8' : 'pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-8'
              } ${
                !isAdmin && activeTab === 'spot'
                  ? 'px-0 lg:px-6 pt-1 lg:py-4 max-w-[1560px]'
                  : isAdmin || activeTab === 'admin'
                  ? 'px-4 sm:px-6 lg:px-8 pt-4 lg:py-6 max-w-[1560px]'
                  : 'px-3.5 sm:px-6 lg:px-8 pt-3.5 lg:py-6 max-w-[1520px]'
              }`}
            >
          <Suspense
            fallback={
              <div className="py-20 flex flex-col items-center justify-center gap-3 text-xs font-medium text-[#9B8F79]">
                <NepefyMark size={40} loading />
                <span>Loading module...</span>
              </div>
            }
          >
            {!isAdmin && activeTab === 'overview' && (
              <OverviewView
                user={user}
                holdings={holdings}
                ledger={ledger}
                markets={markets}
                onRefresh={refreshProfile}
                onNavigate={(t, symbol) => {
                  if (t === 'profile') setProfileSubTab('PERSONAL');
                  if (t === 'payout') {
                    if (symbol === 'DEPOSIT' || symbol === 'WITHDRAW' || symbol === 'SEND') {
                      setFundingInitialMode(symbol);
                      setFundingModeNonce((n) => n + 1);
                    }
                  } else if (t === 'funding') {
                    if (symbol === 'DEPOSIT' || symbol === 'WITHDRAW' || symbol === 'SEND') {
                      setFundingInitialMode(symbol);
                      setFundingModeNonce((n) => n + 1);
                      setActiveTab('payout');
                      return;
                    }
                  } else if (symbol) {
                    setSpotSelectedSymbol(symbol);
                  }
                  setActiveTab(t as NavKey);
                }}
              />
            )}
            {!isAdmin && activeTab === 'funding' && (
              <WalletFundingView
                user={user}
                holdings={holdings}
                ledger={ledger}
                markets={markets}
                onRefresh={refreshProfile}
                view="WALLET"
                onNavigateTab={(t) => setActiveTab(t as NavKey)}
                onOpenPayout={(mode) => {
                  setFundingInitialMode(mode);
                  setFundingModeNonce((n) => n + 1);
                  setActiveTab('payout');
                }}
              />
            )}
            {!isAdmin && activeTab === 'payout' && (
              <WalletFundingView
                user={user}
                holdings={holdings}
                ledger={ledger}
                markets={markets}
                onRefresh={refreshProfile}
                view="PAYOUT"
                initialMode={fundingInitialMode || 'DEPOSIT'}
                initialModeNonce={fundingModeNonce}
                onNavigateTab={(t) => setActiveTab(t as NavKey)}
              />
            )}
            {!isAdmin && activeTab === 'history' && (
              <TransactionHistoryView
                ledger={ledger}
                onBack={() => setActiveTab('overview')}
              />
            )}
            {!isAdmin && activeTab === 'p2p' && (
              <P2PSendView
                user={user}
                onRefresh={refreshProfile}
                onBackToApp={() => setActiveTab('overview')}
                onOpenWallet={() => {
                  // "View Wallet" from a P2P order screen: land directly on the
                  // Wallet page for both buyer and seller, with no P2P focus left.
                  setFocusP2pOrderId(null);
                  setFocusP2pOrderSeed(null);
                  setFocusP2pChat(false);
                  setActiveTab('funding');
                }}
                liveSignal={p2pSignal}
                focusOrderId={focusP2pOrderId}
                focusOrderSeed={focusP2pOrderSeed}
                onClearFocusOrder={() => {
                  setFocusP2pOrderId(null);
                  setFocusP2pOrderSeed(null);
                }}
                focusChat={focusP2pChat}
                onClearFocusChat={() => setFocusP2pChat(false)}
                onOpenSupportChat={() => setActiveTab('support')}
              />
            )}
            {!isAdmin && activeTab === 'spot' && (
              <SpotTradingView
                user={user}
                markets={markets}
                initialSymbol={spotSelectedSymbol}
                openPairSheetNonce={openPairSheetNonce}
                onRefresh={refreshProfile}
                onMainBalanceChange={updateMainBalance}
                spotMakerFeePct={publicSettings?.spotMakerFeePct}
                spotTakerFeePct={publicSettings?.spotTakerFeePct}
              />
            )}
            {!isAdmin && activeTab === 'market' && (
              <HeroMarketBoard
                markets={markets}
                marketFeedLive={marketFeedLive}
                selectedSymbol={marketSelectedSymbol}
                onSelectSymbol={setMarketSelectedSymbol}
                onTradeClick={() => {
                  setSpotSelectedSymbol(marketSelectedSymbol);
                  setActiveTab('spot');
                }}
                showAllCoins
              />
            )}
            {!isAdmin && activeTab === 'staking' && (
              <FixedPlanView
                user={user}
                onRefresh={refreshProfile}
                onBack={() => setActiveTab('overview')}
                onNavigateFunding={(mode) => {
                  setFundingInitialMode(mode ?? null);
                  setFundingModeNonce((n) => n + 1);
                  setActiveTab('funding');
                }}
              />
            )}
            {!isAdmin && activeTab === 'presale' && (
              <PresaleView
                user={user}
                markets={markets}
                onRefresh={refreshProfile}
                onNavigate={(tab) => setActiveTab(tab as NavKey)}
              />
            )}
            {!isAdmin && activeTab === 'rewards' && <JackpotView user={user} onRefreshUser={refreshProfile} />}
            {!isAdmin && activeTab === 'referrals' && <ReferralRewardsView user={user} onRefreshUser={refreshProfile} />}
            {!isAdmin && activeTab === 'support' && (
              <SupportChatCenter
                mode="USER"
                currentUser={user}
                liveSignal={supportSignal}
                onUnreadChange={setSupportUnreadCount}
              />
            )}
            {activeTab === 'profile' && (
              <ProfileView
                user={user}
                onRefreshUser={refreshProfile}
                activeSubTab={profileSubTab}
                onSubTabChange={setProfileSubTab}
                onBack={() => setActiveTab('overview')}
                onOpenSupport={() => setActiveTab('support')}
                latestAppVersion={publicSettings?.androidApkVersion}
                apkDownloadUrl={publicSettings?.androidApkUrl}
              />
            )}
            {isAdmin && activeTab !== 'profile' && (
              <AdminConsoleView
                user={user}
                liveMarkets={markets}
                onRefreshUser={refreshProfile}
                supportSignal={supportSignal}
                onSupportUnreadChange={setSupportUnreadCount}
                activeTab={adminTab}
                onTabChange={setAdminTab}
                onBadgesChange={setAdminBadges}
              />
            )}
          </Suspense>
        </main>

        <footer className="hidden lg:flex border-t border-[#262626] px-6 lg:px-10 py-4 bg-[#0d0d0d] flex-wrap items-center justify-between gap-3 text-xs text-[#9B8F79]">
          <div className="inline-flex items-center gap-2.5">
            <NepefyMark size={24} />
            <span>Nepefy Exchange</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setLegalTab('TERMS');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('PRIVACY');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('RISK');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline"
            >
              Risk Disclosure
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('AML');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline"
            >
              AML &amp; KYC Policy
            </button>
          </div>
        </footer>
          </div>
        </div>
      </div>

      {!isAdmin && (
        <nav
          aria-label="Mobile bottom navigation"
          className={`mobile-home-bottom-nav ${
            activeTab === 'p2p'
              ? 'hidden'
              : 'lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(4rem+env(safe-area-inset-bottom))] bg-[#1e2029]/95 backdrop-blur-xl shadow-[0_-1px_8px_rgba(0,0,0,0.04)] grid grid-cols-4 items-center px-2 pb-[env(safe-area-inset-bottom)]'
          }`}
        >
          {(
            [
              { key: 'overview', label: 'Home', icon: Home },
              { key: 'spot', label: 'Trade', icon: CandlestickChart },
              { key: 'staking', label: 'Earn', icon: PiggyBank },
              { key: 'funding', label: 'Wallet', icon: WalletIcon },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (item.key === 'spot') setOpenPairSheetNonce(0);
                  setActiveTab(item.key);
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors relative ${
                  isActive
                    ? 'text-[#ffb732] font-semibold'
                    : 'text-[#a1a5b4] hover:text-[#f4f5f7]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] whitespace-nowrap tracking-tight leading-none">{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {isAdmin && (
        <nav
          aria-label="Admin mobile bottom navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-[calc(4rem+env(safe-area-inset-bottom))] bg-obsidian-card/95 backdrop-blur-sm border-t border-[#262626] grid grid-cols-5 items-center px-1 pb-[env(safe-area-inset-bottom)]"
        >
          {(
            [
              { id: 'DASHBOARD', label: 'Home', icon: LayoutDashboard },
              { id: 'USERS', label: 'Users', icon: Users },
              { id: 'DEPOSITS', label: 'Deposits', icon: ArrowDownLeft },
              { id: 'WITHDRAWALS', label: 'Withdraw', icon: ArrowUpRight },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === 'admin' && adminTab === item.id;
            const badgeCount = adminBadges[item.id]?.count;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setAdminTab(item.id);
                  setActiveTab('admin');
                }}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors relative ${
                  isActive ? 'text-[#06b6d4] font-semibold' : 'text-[#94a3b8] hover:text-[#f8fafc]'
                }`}
              >
                {isActive && (
                  <span className="absolute top-0 w-7 h-0.5 rounded-full bg-[#06b6d4]" aria-hidden="true" />
                )}
                <div className="relative">
                  <Icon className={`w-5 h-5 ${isActive ? 'text-[#06b6d4]' : 'text-[#94a3b8]'}`} />
                  {badgeCount !== undefined && badgeCount > 0 && (
                    <span className="absolute -top-1 -right-2 px-1 min-w-[14px] h-3.5 rounded-full bg-[#F0B90B] text-[#000000] text-[10px] font-bold font-mono-tabular flex items-center justify-center leading-none">
                      {badgeCount}
                    </span>
                  )}
                </div>
                <span className="text-xs tracking-tight leading-none">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors relative ${
              mobileNavOpen || !['DASHBOARD', 'USERS', 'DEPOSITS', 'WITHDRAWALS'].includes(adminTab)
                ? 'text-[#F0B90B] font-semibold'
                : 'text-[#848E9C] hover:text-[#EAECEF]'
            }`}
          >
            {!['DASHBOARD', 'USERS', 'DEPOSITS', 'WITHDRAWALS'].includes(adminTab) && (
              <span className="absolute top-0 w-7 h-0.5 rounded-full bg-[#06b6d4]" aria-hidden="true" />
            )}
            <Menu className="w-5 h-5" />
            <span className="text-xs whitespace-nowrap tracking-tight leading-none">Menu</span>
          </button>
        </nav>
      )}

      

      {qrConnectOpen && (
        <Suspense fallback={null}>
          <QrConnectModal
            open={qrConnectOpen}
            onClose={() => {
              setQrConnectOpen(false);
              setQrPairParams(null);
            }}
            initialPair={qrPairParams}
            userEmail={user.email}
          />
        </Suspense>
      )}
      {legalOpen && (
        <Suspense fallback={null}>
          <LegalDocsModal open={legalOpen} initialTab={legalTab} onClose={() => setLegalOpen(false)} />
        </Suspense>
      )}
      <OfflineIndicator />
    </div>
  );
}
