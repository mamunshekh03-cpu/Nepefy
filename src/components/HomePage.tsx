import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Lock,
  Menu,
  Monitor,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { apiFetch, formatUsd, formatCompactUsd, getPriceDecimals } from '../lib/api';
import { resolveApkVersion, useApkRelease } from '../lib/apkRelease';
import { COUNTRIES } from '../lib/countries';
import { SUPPORTED_FIAT_CODES } from '../lib/currencies';
import type { MarketPair, PlatformSettings } from '../types';
import { CryptoIcon } from './CryptoIcon';
import { LegalDocsModal, type LegalDocTab } from './LegalDocsModal';
import { NepefyLogo, NepefyMark } from './NepefyLogo';
import heroWorkstationImg from '../assets/images/crypto_global_desk_hero_1795978558377.jpg';
import mobileAppShowcaseImg from '../assets/images/crypto_mobile_app_mockup_1795978557531.jpg';

interface HomePageProps {
  markets: MarketPair[];
  marketFeedLive: boolean;
  publicSettings: PlatformSettings | null;
  onOpenAuth: (mode: 'LOGIN' | 'SIGNUP') => void;
  onOpenDownloadPage?: () => void;
}

type MarketFilter = 'ALL' | 'GAINERS' | 'VOLUME';

const HERO_WORKSTATION_IMG = heroWorkstationImg;
const MOBILE_APP_SHOWCASE_IMG = mobileAppShowcaseImg;

const STAKING_PLANS = [
  { id: '6M', months: 6, apr: 18, label: '6 Months' },
  { id: '12M', months: 12, apr: 20, label: '12 Months' },
  { id: '24M', months: 24, apr: 22, label: '24 Months' },
  { id: '36M', months: 36, apr: 25, label: '36 Months' },
] as const;

const TICKER_STRIP_LIMIT = 7;
const TOP_MARKET_COUNT = 10;

interface MarketChartGeometry {
  linePath: string;
  areaPath: string;
  min: number;
  max: number;
  hasHistory: boolean;
}

/** Builds the hero market-board sparkline from the pair's real tick history. */
function buildMarketChart(market: MarketPair | null): MarketChartGeometry {
  const prices = (market?.history || [])
    .map((point) => Number(point.price))
    .filter((price) => Number.isFinite(price) && price > 0);
  const current = Number(market?.current_price || 0);
  if (prices.length < 2) {
    prices.length = 0;
    if (current > 0) prices.push(current * 0.998, current);
  }
  if (prices.length < 2) {
    return { linePath: '', areaPath: '', min: current, max: current, hasHistory: false };
  }

  const series = prices.slice(-48);
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || Math.max(1e-6, max * 0.002);
  const width = 420;
  const height = 140;
  const padTop = 12;
  const padBottom = 22;
  const coords = series.map((value, index) => ({
    x: (index / (series.length - 1)) * width,
    y:
      padTop +
      (1 - (value - min + span * 0.08) / (max - min + span * 0.16)) *
        (height - padTop - padBottom),
  }));
  const linePath = coords
    .map((c, index) => `${index === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  return {
    linePath,
    areaPath: `${linePath} L ${width} ${height} L 0 ${height} Z`,
    min,
    max,
    hasHistory: true,
  };
}

export const HomePage: React.FC<HomePageProps> = ({
  markets,
  marketFeedLive,
  publicSettings,
  onOpenAuth,
  onOpenDownloadPage,
}) => {
  const [boardSymbol, setBoardSymbol] = useState<string>('BTC/USDT');
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllPairs, setShowAllPairs] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [scrolled, setScrolled] = useState(false);

  const [convertUsdt, setConvertUsdt] = useState<string>('1000');
  const [convertSymbol, setConvertSymbol] = useState<string>('BTC/USDT');
  const [stakeAmount, setStakeAmount] = useState<string>('5000');
  const [stakePlanId, setStakePlanId] = useState<(typeof STAKING_PLANS)[number]['id']>('36M');

  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab>('TERMS');

  const [deskImgFailed, setDeskImgFailed] = useState(false);
  const [mobileImgFailed, setMobileImgFailed] = useState(false);

  const [contactForm, setContactForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    message: '',
  });
  const [contactSent, setContactSent] = useState(false);
  const [contactRefId, setContactRefId] = useState<string | null>(null);
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactSubmitting) return;
    setContactError(null);

    const payload = {
      firstName: contactForm.firstName.trim(),
      lastName: contactForm.lastName.trim(),
      email: contactForm.email.trim(),
      message: contactForm.message.trim(),
    };

    if (!payload.firstName || !payload.lastName || !payload.email || payload.message.length < 5) {
      setContactError('Please complete all fields with a message of at least 5 characters.');
      return;
    }

    setContactSubmitting(true);
    try {
      const res = await apiFetch<{ inquiry?: { id: string } }>('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setContactRefId(res?.inquiry?.id || null);
      setContactSent(true);
      setContactForm({ firstName: '', lastName: '', email: '', message: '' });
    } catch (err: any) {
      setContactError(err?.message || 'Unable to submit inquiry right now. Please try again.');
    } finally {
      setContactSubmitting(false);
    }
  };

  const { isInstallable, isIOS, install } = usePWAInstall();
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  const apkRelease = useApkRelease();
  const apkAvailable = Boolean(publicSettings?.androidApkAvailable);
  const apkVersion = resolveApkVersion(publicSettings?.androidApkVersion, apkRelease);
  const apkVersionLabel = apkVersion ? ` v${apkVersion}` : '';
  const apkUrl = (publicSettings?.androidApkUrl || '').trim();
  const apkDownloadHref = apkUrl || '/downloads/nepefy.apk';

  useEffect(() => {
    const rootEl = document.getElementById('root');
    const onScroll = () => {
      // On mobile the page scrolls inside #root (html/body are locked), on
      // desktop the window scrolls — track whichever actually moved.
      const rootTop = rootEl?.scrollTop ?? 0;
      setScrolled(Math.max(rootTop, window.scrollY) > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    rootEl?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      rootEl?.removeEventListener('scroll', onScroll);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('download') === 'apk') {
      setDownloadModalOpen(true);
    }
  }, []);

  // Generate the download QR only while the modal is on screen, and load the
  // (fairly heavy) `qrcode` library on demand so it never ships in the main
  // bundle or runs during the initial landing-page paint.
  useEffect(() => {
    if (!downloadModalOpen || qrDataUrl || typeof window === 'undefined') return;
    const targetUrl = apkUrl
      ? apkUrl
      : apkAvailable
        ? `${window.location.origin}/downloads/nepefy.apk`
        : `${window.location.origin}/?download=apk`;
    let cancelled = false;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(targetUrl, {
          width: 220,
          margin: 1,
          color: { dark: '#000000', light: '#ffffff' },
        })
      )
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [downloadModalOpen, qrDataUrl, apkAvailable, apkUrl]);

  const tickerPairs = useMemo(() => markets.slice(0, TICKER_STRIP_LIMIT), [markets]);

  // Hero market board, fed by the same live pairs as the rest of the page.
  const boardMarket = markets.find((m) => m.symbol === boardSymbol) || markets[0] || null;
  const boardChart = buildMarketChart(boardMarket);
  const boardTabs = useMemo(() => {
    const preferred = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT'];
    const picked: MarketPair[] = [];
    for (const symbol of preferred) {
      const found = markets.find((m) => m.symbol === symbol);
      if (found) picked.push(found);
    }
    for (const m of markets) {
      if (picked.length >= 4) break;
      if (!picked.some((p) => p.symbol === m.symbol)) picked.push(m);
    }
    return picked.slice(0, 4);
  }, [markets]);
  const boardOthers = markets.filter((m) => m.symbol !== boardMarket?.symbol).slice(0, 3);
  const boardUp = Number(boardMarket?.change_24h_pct || 0) >= 0;
  const boardTrend = boardUp ? '#10B981' : '#EF4444';
  const totalMarketTurnover = useMemo(
    () => markets.reduce((sum, m) => sum + Number(m.turnover_24h || 0), 0),
    [markets]
  );

  const activeConvertPair = useMemo(() => {
    return markets.find((m) => m.symbol === convertSymbol) || markets[0];
  }, [markets, convertSymbol]);

  const estimatedBaseOutput = useMemo(() => {
    const usdt = Number(convertUsdt);
    const price = Number(activeConvertPair?.current_price || 0);
    if (!Number.isFinite(usdt) || usdt <= 0 || price <= 0) return 0;
    return usdt / price;
  }, [convertUsdt, activeConvertPair?.current_price]);

  const selectedPlan = useMemo(
    () => STAKING_PLANS.find((p) => p.id === stakePlanId) || STAKING_PLANS[3],
    [stakePlanId]
  );

  const stakingPreview = useMemo(() => {
    const principal = Math.max(0, Number(stakeAmount) || 0);
    const monthlyPayout = (principal * (selectedPlan.apr / 100)) / 12;
    const totalYield = monthlyPayout * selectedPlan.months;
    return {
      monthlyPayout,
      totalYield,
      totalReturn: principal + totalYield,
    };
  }, [stakeAmount, selectedPlan]);

  const filteredMarkets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = markets.filter((pair) => {
      if (!q) return true;
      return (
        pair.symbol.toLowerCase().includes(q) ||
        pair.base_asset.toLowerCase().includes(q) ||
        pair.name.toLowerCase().includes(q)
      );
    });

    if (marketFilter === 'GAINERS') {
      list = [...list].sort((a, b) => Number(b.change_24h_pct || 0) - Number(a.change_24h_pct || 0));
    } else if (marketFilter === 'VOLUME') {
      list = [...list].sort((a, b) => Number(b.turnover_24h || 0) - Number(a.turnover_24h || 0));
    }

    return list;
  }, [markets, marketFilter, searchQuery]);

  const visibleMarkets = useMemo(() => {
    if (searchQuery.trim() || showAllPairs) return filteredMarkets;
    return filteredMarkets.slice(0, TOP_MARKET_COUNT);
  }, [filteredMarkets, searchQuery, showAllPairs]);

  const openLegal = (tab: LegalDocTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const handleInstantAppInstall = async () => {
    setInstallFeedback(null);
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        setInstallFeedback('Nepefy mobile app installed onto your device.');
        return;
      }
    }
    setDownloadModalOpen(true);
  };

  const navItems = [
    { href: '#markets', label: 'Markets' },
    { href: '#products', label: 'Products' },
    { href: '#earn', label: 'Fixed Plan' },
    { href: '#security', label: 'Security' },
    { href: '#mobile', label: 'Mobile' },
    { href: '#faq', label: 'FAQ' },
  ];

  const faqItems = [
    {
      q: '1. How does Nepefy dual-wallet custody separate trading capital and yield?',
      a: 'Your Main Balance stores active liquid USDT for Spot orders, 5x positions, P2P trades, and withdrawals. Automated Fixed Plan profits, Token Launch refunds, Quarterly Jackpot prizes, and referral commissions settle separately into your Claimable Wallet for one-click sweep to Main.',
    },
    {
      q: '2. Which local fiat currencies are supported in P2P Escrow?',
      a: `Nepefy P2P Market supports ${SUPPORTED_FIAT_CODES.length} fiat currencies across ${COUNTRIES.length} countries with locked USDT escrow, 15-minute payment countdowns, proof uploads, and administrator dispute resolution.`,
    },
    {
      q: '3. How are Fixed-APR Fixed Plan Vault rewards calculated and paid?',
      a: 'Select 6M (18% APR), 12M (20% APR), 24M (22% APR), or 36M (25% APR) Fixed Plan vaults. Rewards settle automatically every 30 days into your Claimable Wallet while principal returns cleanly upon vault completion.',
    },
    {
      q: '4. What makes Token Launch lots principal-safe?',
      a: 'During monthly Token Launch lot offerings, non-winning lots receive a full principal return automatically so participants never lose base USDT allocation on unallocated draws.',
    },
    {
      q: '5. What security controls protect withdrawals and account access?',
      a: 'Accounts are safeguarded by email OTP verification, strong password requirements, RFC 6238 TOTP 6-digit Authenticator 2FA on payouts and payment method edits, device session management, and 4-step document KYC.',
    },
  ];

  return (
    <div id="top" className="min-h-screen bg-[#000000] text-[#E2E2EA] flex flex-col relative overflow-x-hidden">
      {/* Live Market Ticker Strip */}
      <div className="w-full border-b border-white/[0.07] bg-[#090D14]/95 backdrop-blur-md">
        <div className="mx-auto flex h-10 max-w-[1380px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#F5C242]/30 bg-[#F5C242]/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#F5C242]">
            <span className={`h-1.5 w-1.5 rounded-full bg-[#F5C242] ${marketFeedLive ? '' : 'animate-pulse'}`} />
            {marketFeedLive ? 'Global Live Feed' : 'Syncing Feed'}
          </div>

          <div className="ticker-scroll flex items-center gap-6 overflow-x-auto whitespace-nowrap text-xs lg:gap-9">
            {tickerPairs.map((pair) => {
              const up = Number(pair.change_24h_pct || 0) >= 0;
              return (
                <button
                  key={`ticker-${pair.symbol}`}
                  type="button"
                  onClick={() => setBoardSymbol(pair.symbol)}
                  className="inline-flex items-center gap-1.5 transition hover:opacity-80"
                >
                  <CryptoIcon symbol={pair.base_asset} size="xs" />
                  <span className="font-bold text-white">{pair.base_asset}</span>
                  <span className="tabular-nums text-slate-300">
                    ${formatUsd(pair.current_price, getPriceDecimals(pair.current_price))}
                  </span>
                  <span className={`font-semibold ${up ? 'text-[#10B981]' : 'text-[#EF4444]'}`}>
                    {up ? '+' : ''}
                    {Number(pair.change_24h_pct || 0).toFixed(2)}%
                  </span>
                </button>
              );
            })}
            {tickerPairs.length === 0 && (
              <span className="text-slate-500">Connecting live market feed…</span>
            )}
          </div>
        </div>
      </div>

      {/* Main Sticky Navigation Header */}
      <header
        className={`sticky top-0 z-40 border-b transition-colors duration-200 ${
          scrolled
            ? 'border-white/[0.07] bg-[#06090E]/90 backdrop-blur-xl'
            : 'border-white/[0.04] bg-[#06090E]/75 backdrop-blur-lg'
        }`}
      >
        <nav className="mx-auto flex h-20 max-w-[1380px] items-center justify-between gap-6 px-4 sm:px-6 lg:px-8">
          <a href="#top" className="flex shrink-0 items-center gap-3" aria-label="Nepefy Home">
            <NepefyLogo size="sm" darkMode />
          </a>

          <div className="hidden items-center gap-7 text-sm font-medium text-slate-300 xl:flex">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="whitespace-nowrap transition-colors hover:text-white"
              >
                {item.label}
              </a>
            ))}
            <a href="#markets" className="inline-flex items-center gap-1.5 transition-colors hover:text-[#F5C242]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#14B8A6]" />
              Global Network
            </a>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => onOpenAuth('LOGIN')}
              className="hidden items-center justify-center rounded-full border border-white/15 bg-white/[0.04] px-5 py-2.5 text-sm font-semibold text-white transition hover:border-white/25 hover:bg-white/[0.09] sm:inline-flex"
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('SIGNUP')}
              className="inline-flex items-center justify-center rounded-full bg-[#F5C242] px-5 py-2.5 text-sm font-bold text-[#06090E] shadow-[0_0_24px_rgba(245,194,66,0.3)] transition hover:bg-[#FFD15C] hover:shadow-[0_0_32px_rgba(245,194,66,0.45)] active:scale-95 sm:px-6"
            >
              Create Account
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-full bg-white/[0.05] text-[#E2E2EA] hover:bg-white/[0.09] xl:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </nav>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-white/[0.07] bg-[#06090E] px-4 py-4 xl:hidden">
            <div className="space-y-1">
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block rounded-lg px-3 py-2.5 text-sm font-medium text-[#E2E2EA] hover:bg-white/[0.05]"
                >
                  {item.label}
                </a>
              ))}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-white/[0.07] pt-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('LOGIN');
                }}
                className="min-h-[44px] rounded-full bg-white/[0.06] px-4 py-2 text-center text-xs font-semibold text-[#E2E2EA]"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('SIGNUP');
                }}
                className="min-h-[44px] rounded-full bg-[#F5C242] px-4 py-2 text-center text-xs font-semibold text-[#06090E]"
              >
                Create account
              </button>
            </div>
          </div>
        )}
      </header>

      {publicSettings?.maintenanceMode && (
        <div className="border-b border-[#F5C242]/30 bg-[#F5C242]/10 px-4 sm:px-6 py-2.5">
          <div className="max-w-[1360px] mx-auto flex items-center gap-2.5 text-xs text-[#FFD15C]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong className="font-semibold">Maintenance Notice:</strong>{' '}
              <span className="text-[#E2E2EA]">{publicSettings.maintenanceMessage}</span>
            </span>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* SECTION 1: Hero Split */}
        <section className="relative overflow-hidden border-b border-white/[0.06] bg-[#06090E]">
          <div className="world-dots pointer-events-none absolute right-0 top-0 h-[620px] w-full opacity-55 lg:w-3/5" />
          <div className="relative mx-auto max-w-[1380px] px-4 pb-16 pt-10 sm:px-6 sm:pt-14 lg:px-8 lg:pt-16">
            <div className="relative z-10 grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-10">
              {/* Left: brand value & CTAs */}
              <div className="flex flex-col items-start lg:col-span-7">
                <div className="mb-7 inline-flex items-center gap-2.5 rounded-full border border-[#14B8A6]/30 bg-[#14B8A6]/10 px-4 py-1.5 text-[11px] font-semibold tracking-wide text-[#5EEAD4] shadow-[0_0_20px_rgba(20,184,166,0.12)] sm:text-xs">
                  <span className="material-symbols-outlined text-[16px] leading-none text-[#14B8A6]">public</span>
                  <span className="uppercase">
                    Global Crypto Trading Platform — {SUPPORTED_FIAT_CODES.length}+ Fiat Currencies
                  </span>
                </div>

                <h1 className="mb-4 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl xl:text-[62px]">
                  <span className="block text-white">Trade Crypto Globally.</span>
                  <span className="mt-1 block text-[#F5C242]">Grow Your Wealth on Nepefy.</span>
                </h1>

                <p className="mb-4 text-lg font-semibold tracking-tight text-slate-200 sm:text-xl">
                  The Trusted Global Crypto Trading Hub
                </p>

                <p className="mb-8 max-w-2xl text-base leading-relaxed text-slate-400 sm:text-[17px]">
                  Access deep spot order books, escrow-protected P2P trading in {SUPPORTED_FIAT_CODES.length}+ fiat
                  currencies, and fixed-term vaults up to {STAKING_PLANS[STAKING_PLANS.length - 1].apr}% APR. Trade
                  securely from anywhere on a unified, auditable ledger with 24/7 liquidity.
                </p>

                <div className="mb-8 flex w-full flex-wrap items-center gap-4 sm:w-auto">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('SIGNUP')}
                    className="inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-[#F5C242] px-7 py-3.5 text-sm font-bold text-[#06090E] shadow-[0_10px_30px_rgba(245,194,66,0.28)] transition hover:bg-[#FFD15C] hover:shadow-[0_14px_38px_rgba(245,194,66,0.4)] active:scale-[0.98] sm:w-auto sm:text-base"
                  >
                    Create Free Account
                    <ArrowRight className="h-4 w-4" />
                  </button>

                  <a
                    href="#markets"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-7 py-3.5 text-sm font-semibold text-white backdrop-blur-sm transition hover:border-[#14B8A6]/50 hover:bg-white/[0.08] sm:w-auto sm:text-base"
                  >
                    Explore Global Markets
                  </a>
                </div>

                <div className="mb-10 flex flex-wrap items-center gap-x-6 gap-y-2.5 text-xs text-slate-300 sm:text-sm">
                  {[
                    'No deposit fees',
                    'Email OTP + TOTP 2FA',
                    '24/7 Global Withdrawals',
                    'Escrow Protected',
                  ].map((item) => (
                    <div key={item} className="inline-flex items-center gap-1.5">
                      <span className="font-bold text-[#10B981]">✓</span>
                      {item}
                    </div>
                  ))}
                </div>

                <div className="grid w-full grid-cols-2 gap-6 border-t border-white/[0.09] pt-7 sm:grid-cols-3 md:grid-cols-5">
                  <div>
                    <div className="text-2xl font-extrabold tracking-tight text-white sm:text-[26px]">
                      {SUPPORTED_FIAT_CODES.length}+
                    </div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                      Fiat Currencies
                    </div>
                  </div>
                  <div>
                    <div className="text-2xl font-extrabold tracking-tight text-white sm:text-[26px]">
                      {markets.length > 0 ? formatCompactUsd(totalMarketTurnover) : '—'}
                    </div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                      24h Market Vol
                    </div>
                  </div>
                  <div>
                    <div className="text-2xl font-extrabold tracking-tight text-[#F5C242] sm:text-[26px]">
                      {STAKING_PLANS[STAKING_PLANS.length - 1].apr}%
                    </div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                      Max APR
                    </div>
                  </div>
                  <div>
                    <div className="text-2xl font-extrabold tracking-tight text-white sm:text-[26px]">24/7</div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                      Global Support
                    </div>
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <div className="text-2xl font-extrabold tracking-tight text-white sm:text-[26px]">
                      {COUNTRIES.length}
                    </div>
                    <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                      Countries
                    </div>
                  </div>
                </div>
              </div>

              {/* Right: interactive market board */}
              <div className="relative lg:col-span-5">
                <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-gradient-to-tr from-[#14B8A6]/15 via-transparent to-[#F5C242]/10 blur-2xl" />

                <div className="glass-card relative overflow-hidden rounded-3xl p-5 sm:p-6">
                  <svg
                    className="pointer-events-none absolute -bottom-14 -right-14 h-56 w-56 opacity-[0.06]"
                    viewBox="0 0 200 200"
                    fill="none"
                  >
                    <circle cx="100" cy="100" r="88" stroke="#14B8A6" strokeWidth="2" />
                    <ellipse cx="100" cy="100" rx="45" ry="88" stroke="#14B8A6" strokeWidth="1.5" />
                    <ellipse cx="100" cy="100" rx="88" ry="38" stroke="#F5C242" strokeWidth="1.5" />
                    <line x1="12" y1="100" x2="188" y2="100" stroke="#14B8A6" strokeWidth="1.2" />
                    <line x1="100" y1="12" x2="100" y2="188" stroke="#14B8A6" strokeWidth="1.2" />
                  </svg>

                  <div className="mb-5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold sm:text-sm">
                      <span className="pulse-gold h-2 w-2 rounded-full bg-[#F5C242]" />
                      <span className="text-white">Market board</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#F5C242]">
                        {marketFeedLive ? 'Live Global Feed' : 'Connecting'}
                      </span>
                    </div>
                    <a href="#markets" className="text-xs font-medium text-slate-400 transition hover:text-white">
                      All markets
                    </a>
                  </div>

                  <div className="mb-6 flex items-center gap-2 overflow-x-auto pb-1">
                    {boardTabs.map((pair) => {
                      const active = pair.symbol === boardMarket?.symbol;
                      return (
                        <button
                          key={`board-tab-${pair.symbol}`}
                          type="button"
                          onClick={() => setBoardSymbol(pair.symbol)}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs transition ${
                            active
                              ? 'border-[#F5C242]/45 bg-[#F5C242]/15 font-bold text-[#F5C242]'
                              : 'border-white/10 bg-white/[0.03] font-semibold text-slate-300 hover:bg-white/[0.07]'
                          }`}
                        >
                          <CryptoIcon symbol={pair.base_asset} size="xs" />
                          {pair.base_asset}
                        </button>
                      );
                    })}
                  </div>

                  {boardMarket ? (
                    <>
                      <div className="mb-4 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <CryptoIcon
                            symbol={boardMarket.base_asset}
                            className="h-11 w-11 rounded-full shadow-[0_0_20px_rgba(20,184,166,0.25)]"
                          />
                          <div>
                            <div className="flex items-baseline gap-1">
                              <span className="text-lg font-bold text-white">{boardMarket.base_asset}</span>
                              <span className="text-sm font-medium text-slate-400">/USDT</span>
                            </div>
                            <div className="text-xs text-slate-400">{boardMarket.name}</div>
                          </div>
                        </div>

                        <div className="text-right">
                          <div className="text-2xl font-extrabold tracking-tight text-white tabular-nums sm:text-[26px]">
                            ${formatUsd(boardMarket.current_price, getPriceDecimals(boardMarket.current_price))}
                          </div>
                          <div
                            className={`inline-flex items-center gap-1 text-xs font-bold ${
                              boardUp ? 'text-[#10B981]' : 'text-[#EF4444]'
                            }`}
                          >
                            <span>{boardUp ? '↗' : '↘'}</span>
                            {boardUp ? '+' : ''}
                            {Number(boardMarket.change_24h_pct || 0).toFixed(2)}% 24h
                          </div>
                        </div>
                      </div>

                      <div className="relative mb-5 h-36 w-full overflow-hidden rounded-xl border border-white/[0.06] bg-[#070B12]/80 sm:h-40">
                        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between px-3 py-4">
                          {[0, 1, 2, 3].map((i) => (
                            <div key={i} className="w-full border-b border-white/[0.04]" />
                          ))}
                        </div>

                        <svg viewBox="0 0 420 140" preserveAspectRatio="none" className="h-full w-full">
                          <defs>
                            <linearGradient id="landing-chart-grad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor={boardTrend} stopOpacity="0.32" />
                              <stop offset="100%" stopColor={boardTrend} stopOpacity="0" />
                            </linearGradient>
                          </defs>
                          {boardChart.areaPath && <path d={boardChart.areaPath} fill="url(#landing-chart-grad)" />}
                          {boardChart.linePath && (
                            <path
                              d={boardChart.linePath}
                              fill="none"
                              stroke={boardTrend}
                              strokeWidth="2.4"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                        </svg>

                        <div className="pointer-events-none absolute bottom-2 right-2 top-2 flex flex-col items-end justify-between text-[10px] font-medium tabular-nums">
                          <span className="text-slate-500">
                            ${formatUsd(boardChart.max, getPriceDecimals(boardChart.max))}
                          </span>
                          <span
                            className="rounded px-2 py-0.5 font-bold text-[#06090E]"
                            style={{ backgroundColor: boardTrend }}
                          >
                            ${formatUsd(boardMarket.current_price, getPriceDecimals(boardMarket.current_price))}
                          </span>
                          <span className="text-slate-500">
                            ${formatUsd(boardChart.min, getPriceDecimals(boardChart.min))}
                          </span>
                        </div>
                      </div>

                      <div className="mb-5 grid grid-cols-3 gap-2.5 sm:gap-3">
                        <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            24h High
                          </div>
                          <div className="text-xs font-bold text-white tabular-nums sm:text-sm">
                            ${formatUsd(Number(boardMarket.high_24h ?? boardChart.max), getPriceDecimals(Number(boardMarket.high_24h ?? boardChart.max)))}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            24h Low
                          </div>
                          <div className="text-xs font-bold text-white tabular-nums sm:text-sm">
                            ${formatUsd(Number(boardMarket.low_24h ?? boardChart.min), getPriceDecimals(Number(boardMarket.low_24h ?? boardChart.min)))}
                          </div>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-3">
                          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Turnover
                          </div>
                          <div className="text-xs font-bold text-white tabular-nums sm:text-sm">
                            {formatCompactUsd(boardMarket.turnover_24h)}
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5 border-t border-white/[0.08] pt-4">
                        {boardOthers.map((pair) => {
                          const up = Number(pair.change_24h_pct || 0) >= 0;
                          return (
                            <button
                              key={`board-other-${pair.symbol}`}
                              type="button"
                              onClick={() => setBoardSymbol(pair.symbol)}
                              className="flex w-full items-center justify-between rounded-xl px-3 py-2.5 transition hover:bg-white/[0.05]"
                            >
                              <div className="flex items-center gap-2.5">
                                <CryptoIcon symbol={pair.base_asset} size="sm" />
                                <span className="text-sm font-bold text-white">
                                  {pair.base_asset}
                                  <span className="font-medium text-slate-400">/USDT</span>
                                </span>
                              </div>
                              <div className="flex items-center gap-5 text-sm tabular-nums">
                                <span className="font-semibold text-white">
                                  ${formatUsd(pair.current_price, getPriceDecimals(pair.current_price))}
                                </span>
                                <span
                                  className={`w-14 text-right font-semibold ${
                                    up ? 'text-[#10B981]' : 'text-[#EF4444]'
                                  }`}
                                >
                                  {up ? '+' : ''}
                                  {Number(pair.change_24h_pct || 0).toFixed(2)}%
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </>
                  ) : (
                    <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 text-center">
                      <span className="material-symbols-outlined text-[32px] leading-none text-[#F5C242]">
                        candlestick_chart
                      </span>
                      <p className="text-sm font-semibold text-white">Connecting live market feed…</p>
                      <p className="max-w-[240px] text-xs text-slate-400">
                        Prices appear the moment the global market stream is ready.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Live Markets + Instant Spot Estimator */}
        <section id="markets" className="scroll-mt-20 py-16 lg:py-24 bg-[#000000]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="max-w-xl">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#14B8A6]">
                  Live markets
                </div>
                <h2 className="mt-2 text-3xl sm:text-4xl font-bold tracking-tight text-white leading-[1.1]">
                  Top {TOP_MARKET_COUNT} digital assets, streaming live
                </h2>
                <p className="mt-2 text-sm text-[#9B8F79]">
                  WebSocket price feeds, 24-hour range telemetry, and instant execution access.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1 rounded-full bg-white/[0.04] p-1">
                  {(
                    [
                      { key: 'ALL', label: 'All assets' },
                      { key: 'GAINERS', label: 'Gainers' },
                      { key: 'VOLUME', label: 'Volume' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setMarketFilter(tab.key)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                        marketFilter === tab.key
                          ? 'bg-[#F5C242] text-[#000000]'
                          : 'text-[#9B8F79] hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-4 h-4 text-[#9B8F79] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search coin..."
                    aria-label="Filter cryptocurrency markets"
                    className="h-9 w-full sm:w-48 pl-9 pr-3 text-xs bg-white/[0.04] text-white placeholder-[#9B8F79] border-0 rounded-full focus:outline-none focus:ring-1 focus:ring-[#F5C242]/60"
                  />
                </div>
              </div>
            </div>

            {/* Spot Conversion Estimator — flat strip */}
            <div className="mt-10 flex flex-col gap-4 border-y border-white/[0.07] py-5 lg:flex-row lg:items-center">
              <div className="flex items-center gap-3 lg:w-52 shrink-0">
                <div className="w-9 h-9 rounded-full bg-[#F5C242]/10 flex items-center justify-center shrink-0">
                  <ArrowLeftRight className="w-4 h-4 text-[#F5C242]" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">Spot estimator</div>
                  <div className="text-xs text-[#9B8F79]">Live USDT quote</div>
                </div>
              </div>

              <div className="grid flex-1 grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-4 py-2.5 focus-within:ring-1 focus-within:ring-[#F5C242]/50">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={convertUsdt}
                    onChange={(e) => setConvertUsdt(e.target.value)}
                    aria-label="USDT amount to estimate"
                    className="w-full bg-transparent text-sm font-bold font-mono-tabular text-white focus:outline-none"
                  />
                  <span className="text-xs font-semibold text-[#9B8F79] shrink-0">USDT</span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] px-4 py-2.5">
                  <span className="text-sm font-bold font-mono-tabular text-[#3FE397] truncate">
                    {estimatedBaseOutput > 0
                      ? estimatedBaseOutput.toFixed(estimatedBaseOutput >= 1 ? 4 : 6)
                      : '0.0000'}
                  </span>
                  <select
                    value={activeConvertPair?.symbol || ''}
                    onChange={(e) => setConvertSymbol(e.target.value)}
                    aria-label="Select cryptocurrency for quote"
                    disabled={markets.length === 0}
                    className="bg-[#0d0d0d] border-0 rounded-md px-2 py-1 text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-[#F5C242]/60 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {markets.length === 0 && <option value="">No live pairs</option>}
                    {markets.map((m) => (
                      <option key={m.symbol} value={m.symbol}>
                        {m.base_asset}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onOpenAuth('SIGNUP')}
                className="min-h-[40px] px-6 py-2.5 text-xs font-semibold text-[#000000] bg-[#F5C242] hover:bg-[#FFD15C] rounded-full transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer shrink-0"
              >
                <span>Buy {activeConvertPair?.base_asset || 'Crypto'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="mt-2">
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#9B8F79] border-b border-white/[0.08]">
                      <th className="py-3.5 px-4">Asset</th>
                      <th className="py-3.5 px-4 text-right">Last Price</th>
                      <th className="py-3.5 px-4 text-right">24h Change</th>
                      <th className="py-3.5 px-4 text-right">24h High / Low</th>
                      <th className="py-3.5 px-4 text-right">24h Turnover</th>
                      <th className="py-3.5 px-4 text-right">Execution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-sm">
                    {visibleMarkets.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-16 text-center text-sm text-[#9B8F79]">
                          {markets.length === 0
                            ? 'Connecting to live market stream...'
                            : `No markets match "${searchQuery}".`}
                        </td>
                      </tr>
                    ) : (
                      visibleMarkets.map((pair) => {
                        const dec = getPriceDecimals(pair.current_price);
                        const chg = Number(pair.change_24h_pct || 0);
                        const isUp = chg >= 0;
                        return (
                          <tr key={pair.symbol} className="hover:bg-white/[0.02] transition-colors">
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-3">
                                <CryptoIcon symbol={pair.symbol} size="md" />
                                <div>
                                  <div className="font-semibold text-white whitespace-nowrap">
                                    {pair.name}{' '}
                                    <span className="text-xs font-normal text-[#9B8F79]">
                                      {pair.base_asset}
                                    </span>
                                  </div>
                                  <div className="text-xs text-[#9B8F79]">{pair.symbol}</div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-white whitespace-nowrap">
                              ${formatUsd(pair.current_price, dec)}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <span
                                className={`inline-flex items-center justify-end gap-1 font-mono-tabular text-xs font-semibold ${
                                  isUp ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                                }`}
                              >
                                {isUp ? (
                                  <TrendingUp className="w-3.5 h-3.5" />
                                ) : (
                                  <TrendingDown className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isUp ? '+' : ''}
                                  {chg.toFixed(2)}%
                                </span>
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tabular text-xs text-[#9B8F79] whitespace-nowrap">
                              ${formatUsd(pair.high_24h || pair.current_price, dec)} / $
                              {formatUsd(pair.low_24h || pair.current_price, dec)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tabular text-xs text-[#9B8F79] whitespace-nowrap">
                              {formatCompactUsd(pair.turnover_24h)}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onOpenAuth('LOGIN')}
                                className="px-3.5 py-1.5 text-xs font-semibold text-[#E2E2EA] hover:text-[#000000] bg-white/[0.05] hover:bg-[#F5C242] rounded-full transition-colors cursor-pointer"
                              >
                                Spot Trading
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Market List (<md) */}
              <div className="md:hidden divide-y divide-white/[0.06]">
                {visibleMarkets.length === 0 ? (
                  <div className="py-14 text-center text-sm text-[#9B8F79]">
                    {markets.length === 0
                      ? 'Connecting to live market stream...'
                      : `No markets match "${searchQuery}".`}
                  </div>
                ) : (
                  visibleMarkets.map((pair) => {
                    const dec = getPriceDecimals(pair.current_price);
                    const chg = Number(pair.change_24h_pct || 0);
                    const isUp = chg >= 0;
                    return (
                      <div key={pair.symbol} className="py-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <CryptoIcon symbol={pair.symbol} size="md" />
                          <div className="min-w-0">
                            <div className="font-semibold text-white text-sm truncate">
                              {pair.symbol}
                            </div>
                            <div className="text-xs text-[#9B8F79] truncate">
                              {pair.name} · {formatCompactUsd(pair.turnover_24h)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="font-mono-tabular text-sm font-semibold text-white">
                              ${formatUsd(pair.current_price, dec)}
                            </div>
                            <div
                              className={`font-mono-tabular text-xs font-semibold ${
                                isUp ? 'text-[#3FE397]' : 'text-[#ff3b3b]'
                              }`}
                            >
                              {isUp ? '+' : ''}
                              {chg.toFixed(2)}%
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenAuth('LOGIN')}
                            className="px-3.5 py-1.5 text-xs font-semibold text-[#000000] bg-[#F5C242] rounded-full cursor-pointer"
                          >
                            Spot Trading
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {!searchQuery.trim() && filteredMarkets.length > TOP_MARKET_COUNT && (
                <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-white/[0.06] mt-2">
                  <span className="text-xs text-[#9B8F79] font-mono-tabular">
                    Showing {visibleMarkets.length} of {filteredMarkets.length} live pairs
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllPairs((v) => !v)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <span>{showAllPairs ? `Show top ${TOP_MARKET_COUNT}` : `View all ${filteredMarkets.length} coins`}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        showAllPairs ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECTION 3: Architectural Product Ecosystem */}
        <section id="products" className="scroll-mt-20 py-16 lg:py-24 bg-[#000000]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="max-w-2xl">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#14B8A6]">
                  Ecosystem
                </div>
                <h2 className="mt-2 text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.08] text-balance">
                  One financial architecture for trading, P2P &amp; passive yield
                </h2>
                <p className="mt-3 text-sm lg:text-base text-[#9B8F79] leading-relaxed">
                  Every module shares an auditable dual-wallet ledger separating active spot capital from Fixed Plan rewards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenAuth('SIGNUP')}
                className="min-h-[44px] px-6 py-2.5 text-sm font-semibold text-[#000000] bg-[#F5C242] hover:bg-[#FFD15C] rounded-full transition-colors inline-flex items-center gap-2 whitespace-nowrap self-start md:self-auto cursor-pointer"
              >
                <span>Open account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Tier 1: Editorial showcase + dual-wallet explanation */}
            <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-7">
                <div className="relative h-64 sm:h-80 lg:h-[420px] rounded-3xl bg-obsidian-card overflow-hidden">
                  {!deskImgFailed ? (
                    <img
                      src={HERO_WORKSTATION_IMG}
                      alt="Nepefy institutional spot and market depth workstation"
                      referrerPolicy="no-referrer"
                      onError={() => setDeskImgFailed(true)}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover block"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#111111] to-[#000000] p-6 text-center">
                      <Monitor className="w-12 h-12 text-[#F5C242] mb-3" />
                      <div className="text-sm font-semibold text-white">Spot &amp; Margin Execution Workstation</div>
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#000000]/80 via-transparent to-transparent"
                  />
                </div>
                <div className="mt-5 space-y-2">
                  <div className="text-xs font-medium tracking-wide text-[#F5C242]">
                    Spot markets · Orderbook depth · 5x isolated positions
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-white">
                    Institutional spot &amp; P2P execution desk
                  </h3>
                  <p className="text-sm text-[#9B8F79] leading-relaxed max-w-xl">
                    Multi-interval candlestick charts, real-time orderbook liquidity, TP/SL risk controls,
                    and integrated fiat escrow across {COUNTRIES.length} countries.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-5 lg:pl-12 lg:border-l border-white/[0.08]">
                <div className="space-y-4">
                  <div className="text-xs font-medium tracking-wide text-[#F5C242]">Dual-wallet custody</div>
                  <h3 className="text-2xl sm:text-3xl font-bold text-white leading-snug">
                    A clean line between capital and yield
                  </h3>
                  <p className="text-sm text-[#9B8F79] leading-relaxed">
                    Main Balance holds active USDT for spot execution, P2P offers, and withdrawals.
                    Fixed Plan payouts never commingle—every payout lands in your Claimable Wallet first.
                  </p>
                </div>

                <div className="mt-8 divide-y divide-white/[0.07]">
                  <div className="py-4 flex items-center justify-between gap-4">
                    <span className="text-sm text-[#E2E2EA] font-medium">01 · Main USDT balance</span>
                    <span className="text-xs text-[#9B8F79]">Spot, P2P &amp; payouts</span>
                  </div>
                  <div className="py-4 flex items-center justify-between gap-4">
                    <span className="text-sm text-[#E2E2EA] font-medium">02 · Claimable wallet</span>
                    <span className="text-xs text-[#3FE397]">Instant sweep</span>
                  </div>
                  <div className="py-4 flex items-center justify-between gap-4">
                    <span className="text-sm text-[#E2E2EA] font-medium">03 · Escrow &amp; withdrawal hold</span>
                    <span className="text-xs text-[#F5C242]">Isolated protection</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tier 2: Flat three-column product pillars */}
            <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-8 md:gap-10">
              <div className="border-t border-white/[0.09] pt-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-[#F5C242]">01 · Spot &amp; 5x margin</div>
                <h3 className="text-lg font-bold text-white">Sub-second execution desk</h3>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Place limit or market orders across {markets.length > 0 ? `${markets.length}+` : 'all'} live pairs
                  with isolated 5x position sizing and automatic TP/SL protection.
                </p>
              </div>
              <div className="border-t border-white/[0.09] pt-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-[#F5C242]">02 · Token Launch &amp; jackpot</div>
                <h3 className="text-lg font-bold text-white">Principal-safe lot offerings</h3>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Join monthly token lots with full principal protection on unallocated draws,
                  plus transparent quarterly jackpots.
                </p>
              </div>
              <div className="border-t border-white/[0.09] pt-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-[#F5C242]">03 · P2P &amp; rewards</div>
                <h3 className="text-lg font-bold text-white">Global escrow &amp; 15 USDT bonus</h3>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Buy or sell USDT in {SUPPORTED_FIAT_CODES.length} fiat currencies with 15-minute dispute-backed
                  escrow and instant referral rewards.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: Stake & Fixed-APR Vaults */}
        <section id="earn" className="scroll-mt-20 py-16 lg:py-24 bg-[#000000]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
              <div className="lg:col-span-6 space-y-5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#14B8A6]">
                  Fixed-APR Fixed Plan
                </div>
                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white leading-[1.08]">
                  Predictable 18% – 25% APR, paid every 30 days
                </h2>
                <p className="text-sm lg:text-base text-[#9B8F79] leading-relaxed">
                  Lock idle USDT in fixed-term vaults backed by automated 30-day cycles. Fixed Plan credits
                  directly to your Claimable Wallet while full principal unlocks at term completion.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2">
                  {STAKING_PLANS.map((plan) => {
                    const active = plan.id === stakePlanId;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setStakePlanId(plan.id)}
                        className={`p-3.5 rounded-2xl text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F5C242]/10 text-[#F5C242] ring-1 ring-[#F5C242]/60'
                            : 'bg-white/[0.03] text-[#D3C5AC] hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className={`text-xs ${active ? 'text-[#F5C242]/80' : 'text-[#9B8F79]'}`}>
                          {plan.label}
                        </div>
                        <div className="text-lg font-bold font-mono-tabular text-[#3FE397] mt-0.5">
                          {plan.apr}%
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-6 lg:pl-14 lg:border-l border-white/[0.08] space-y-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Fixed Plan calculator</span>
                  <span className="text-xs font-mono-tabular text-[#3FE397]">
                    {selectedPlan.label} · {selectedPlan.apr}% APR
                  </span>
                </div>

                <div>
                  <label htmlFor="stake-amount-input" className="block text-xs text-[#9B8F79] mb-1.5">
                    Allocation amount (USDT)
                  </label>
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-4 py-3 focus-within:ring-1 focus-within:ring-[#F5C242]/50">
                    <input
                      id="stake-amount-input"
                      type="number"
                      min="10"
                      step="any"
                      value={stakeAmount}
                      onChange={(e) => setStakeAmount(e.target.value)}
                      className="w-full bg-transparent text-2xl font-bold font-mono-tabular text-white focus:outline-none"
                    />
                    <span className="text-xs font-semibold text-[#9B8F79] shrink-0">USDT</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 rounded-xl bg-white/[0.03] p-4">
                  <div>
                    <div className="text-xs text-[#9B8F79]">30-day payout</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-[#3FE397] mt-0.5">
                      +${formatUsd(stakingPreview.monthlyPayout)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#9B8F79]">Total yield</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-white mt-0.5">
                      +${formatUsd(stakingPreview.totalYield)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#9B8F79]">Maturity total</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-[#F5C242] mt-0.5">
                      ${formatUsd(stakingPreview.totalReturn)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenAuth('SIGNUP')}
                  className="w-full min-h-[46px] py-2.5 text-sm font-semibold text-[#000000] bg-[#F5C242] hover:bg-[#FFD15C] rounded-full transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Fixed Plan at {selectedPlan.apr}% APR</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: Security Architecture & Mobile Application Showcase */}
        <section id="security" className="scroll-mt-20 py-16 lg:py-24 bg-[#000000]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            {/* Security Matrix */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-start">
              <div className="lg:col-span-5 space-y-4">
                <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#14B8A6]">
                  Custody &amp; protection
                </div>
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-[1.1]">
                  Multi-layer verification around every transfer
                </h2>
                <p className="text-sm lg:text-base text-[#9B8F79] leading-relaxed">
                  Every withdrawal, payout channel modification, and session action is guarded by cryptographic
                  authentication and clear audit logs.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('SIGNUP')}
                    className="min-h-[44px] px-6 py-2.5 text-xs sm:text-sm font-semibold text-[#000000] bg-[#F5C242] hover:bg-[#FFD15C] rounded-full transition-colors inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Protect your account</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-0">
                {[
                  {
                    step: '01',
                    title: 'RFC 6238 TOTP 2FA',
                    desc: 'Required 6-digit Authenticator verification for logins, withdrawals, and saved payout methods.',
                  },
                  {
                    step: '02',
                    title: '4-Step identity KYC',
                    desc: 'Structured government ID document submission and verification progress tracking.',
                  },
                  {
                    step: '03',
                    title: 'Device session revocation',
                    desc: 'Inspect active browser and mobile sessions with IP records and terminate unknown devices instantly.',
                  },
                  {
                    step: '04',
                    title: 'Escrow arbitration ledger',
                    desc: 'Locked P2P funds cannot release without buyer payment confirmation or admin review.',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="py-5 border-t border-white/[0.08] space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono-tabular font-semibold text-[#F5C242]">{item.step}</span>
                      <Lock className="w-4 h-4 text-[#9B8F79]" />
                    </div>
                    <h3 className="text-sm font-bold text-white">{item.title}</h3>
                    <p className="text-xs text-[#9B8F79] leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Mobile App & Android APK Showcase */}
            <div
              id="mobile"
              className="scroll-mt-24 grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-14"
            >
              <div className="lg:col-span-5 relative min-h-[260px] lg:min-h-[340px] rounded-3xl overflow-hidden bg-obsidian-card">
                {!mobileImgFailed ? (
                  <img
                    src={MOBILE_APP_SHOWCASE_IMG}
                    alt="Nepefy mobile cryptocurrency portfolio and candlestick interface"
                    referrerPolicy="no-referrer"
                    onError={() => setMobileImgFailed(true)}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover block"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-obsidian-card">
                    <Smartphone className="w-12 h-12 text-[#F5C242] mb-3" />
                    <div className="text-sm font-semibold text-white">Nepefy Mobile Exchange</div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9B8F79]">
                    Android APK{apkVersionLabel} <span aria-hidden="true">·</span> Installable web app
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-bold text-white leading-[1.1]">
                    Trade across desktop &amp; mobile without friction
                  </h2>
                  <p className="text-sm lg:text-base text-[#9B8F79] leading-relaxed max-w-xl">
                    Manage spot orders, live P2P trade chats, Fixed Plan vaults, and support tickets from anywhere
                    with synced 2FA protection.
                  </p>
                </div>

                {installFeedback && (
                  <div className="bg-[#3FE397]/10 text-[#3FE397] text-xs px-3.5 py-2.5 rounded-xl inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{installFeedback}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-white/[0.08]">
                  {apkAvailable && (
                    <a
                      href={apkDownloadHref}
                      download="Nepefy-Exchange.apk"
                      className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#000000] bg-[#F5C242] hover:bg-[#FFD15C] rounded-full transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download Android APK{apkVersionLabel}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleInstantAppInstall}
                    className="min-h-[44px] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#E2E2EA] bg-white/[0.05] hover:bg-white/[0.09] rounded-full transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    <Smartphone className="w-4 h-4 text-[#F5C242]" />
                    <span>Mobile install guide</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 6: FAQ & Direct Support Desk */}
        <section id="faq" className="scroll-mt-20 py-16 lg:py-24 bg-[#000000]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
              {/* Left 7 Cols: FAQ Accordion */}
              <div className="lg:col-span-7 space-y-6">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#14B8A6]">
                    FAQ
                  </div>
                  <h2 className="mt-2 text-3xl sm:text-4xl font-bold text-white leading-[1.1]">
                    Frequently asked questions
                  </h2>
                  <p className="mt-2 text-sm text-[#9B8F79]">
                    Key operational details across custody, P2P escrow, fixed-APR vaults, and security.
                  </p>
                </div>

                <div className="divide-y divide-white/[0.07] border-t border-white/[0.07]">
                  {faqItems.map((item, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          aria-expanded={isOpen}
                          className="w-full py-5 flex items-center justify-between gap-4 text-left hover:opacity-90 transition-opacity cursor-pointer"
                        >
                          <span className="text-sm font-semibold text-white">{item.q}</span>
                          <ChevronDown
                            className={`w-4 h-4 text-[#9B8F79] shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-[#F5C242]' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="pb-5 text-xs sm:text-sm text-[#9B8F79] leading-relaxed">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right 5 Cols: Inquiry Desk */}
              <div className="lg:col-span-5 lg:pl-14 lg:border-l border-white/[0.08]">
                <div className="mb-5">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9B8F79]">
                    Support desk
                  </div>
                  <h2 className="mt-2 text-2xl font-bold text-white">Talk to the exchange desk</h2>
                  <p className="mt-1.5 text-xs text-[#9B8F79] leading-relaxed">
                    Have questions before creating an account? Send an inquiry or sign in for live 24/7
                    ticket chat.
                  </p>
                </div>

                {contactSent ? (
                  <div className="rounded-2xl bg-[#3FE397]/[0.08] p-6 text-center space-y-3">
                    <CheckCircle2 className="w-7 h-7 text-[#3FE397] mx-auto" />
                    <div className="text-sm font-semibold text-white">Inquiry received</div>
                    {contactRefId && (
                      <div className="inline-block px-2.5 py-1 rounded-md bg-white/[0.05] text-xs font-mono-tabular text-[#E2E2EA]">
                        Ref: {contactRefId}
                      </div>
                    )}
                    <p className="text-xs text-[#9B8F79]">
                      Our exchange administrators have received your message. For live ticket chat, sign in anytime.
                    </p>
                    <div className="flex items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setContactSent(false);
                          setContactRefId(null);
                          setContactError(null);
                        }}
                        className="px-4 py-2 text-xs font-semibold text-[#D3C5AC] hover:text-white bg-white/[0.05] rounded-full cursor-pointer"
                      >
                        Send another
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('LOGIN')}
                        className="px-4 py-2 text-xs font-semibold text-[#000000] bg-[#F5C242] hover:bg-[#FFD15C] rounded-full cursor-pointer"
                      >
                        Sign in to support
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleContactSubmit} className="space-y-3.5">
                    {contactError && (
                      <div className="rounded-lg bg-[#ff3b3b]/10 px-3 py-2 text-xs text-[#ff3b3b]">
                        {contactError}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={contactForm.firstName}
                        onChange={(e) => setContactForm((p) => ({ ...p, firstName: e.target.value }))}
                        placeholder="First Name"
                        required
                        className="w-full h-10 px-3.5 text-xs bg-white/[0.04] text-white placeholder-[#9B8F79] border-0 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#F5C242]/60"
                      />
                      <input
                        type="text"
                        value={contactForm.lastName}
                        onChange={(e) => setContactForm((p) => ({ ...p, lastName: e.target.value }))}
                        placeholder="Last Name"
                        required
                        className="w-full h-10 px-3.5 text-xs bg-white/[0.04] text-white placeholder-[#9B8F79] border-0 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#F5C242]/60"
                      />
                    </div>
                    <input
                      type="email"
                      value={contactForm.email}
                      onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="Email Address"
                      required
                      className="w-full h-10 px-3.5 text-xs bg-white/[0.04] text-white placeholder-[#9B8F79] border-0 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#F5C242]/60"
                    />
                    <textarea
                      rows={4}
                      value={contactForm.message}
                      onChange={(e) => setContactForm((p) => ({ ...p, message: e.target.value }))}
                      placeholder="How can our exchange desk help?"
                      required
                      minLength={5}
                      className="w-full p-3.5 text-xs bg-white/[0.04] text-white placeholder-[#9B8F79] border-0 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#F5C242]/60 resize-none"
                    />
                    <button
                      type="submit"
                      disabled={contactSubmitting}
                      className="w-full min-h-[44px] h-11 text-xs font-semibold text-[#000000] bg-[#F5C242] hover:bg-[#FFD15C] disabled:opacity-60 rounded-full inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{contactSubmitting ? 'Submitting...' : 'Submit inquiry'}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Global Exchange Footer */}
      <footer className="border-t border-white/[0.06] bg-[#000000]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <NepefyLogo size="sm" darkMode />
            <p className="text-xs sm:text-sm text-[#9B8F79] leading-relaxed max-w-sm">
              Global digital asset exchange supporting live USDT spot markets, {SUPPORTED_FIAT_CODES.length}-currency
              P2P escrow, fixed-APR Fixed Plan vaults, and principal-safe Token Launches.
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="text-sm font-semibold text-white">Exchange</h3>
            <ul className="space-y-2 text-xs sm:text-sm text-[#9B8F79]">
              <li>
                <a href="#markets" className="hover:text-[#F5C242] transition-colors">
                  Live Markets
                </a>
              </li>
              <li>
                <a href="#products" className="hover:text-[#F5C242] transition-colors">
                  Spot, P2P &amp; Fixed Plan
                </a>
              </li>
              <li>
                <a href="#earn" className="hover:text-[#F5C242] transition-colors">
                  Fixed-APR Fixed Plan
                </a>
              </li>
              <li>
                <a href="#security" className="hover:text-[#F5C242] transition-colors">
                  Custody Security
                </a>
              </li>
              <li>
                <a href="#mobile" className="hover:text-[#F5C242] transition-colors">
                  Mobile &amp; APK
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-[#F5C242] transition-colors">
                  FAQ &amp; Support
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Legal &amp; Compliance</h3>
            <div className="flex flex-col items-start gap-2 text-xs sm:text-sm text-[#9B8F79]">
              <button
                type="button"
                onClick={() => openLegal('TERMS')}
                className="hover:text-[#F5C242] cursor-pointer"
              >
                Terms of Service
              </button>
              <button
                type="button"
                onClick={() => openLegal('PRIVACY')}
                className="hover:text-[#F5C242] cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => openLegal('RISK')}
                className="hover:text-[#F5C242] cursor-pointer"
              >
                Risk Disclosure
              </button>
              <button
                type="button"
                onClick={() => openLegal('AML')}
                className="hover:text-[#F5C242] cursor-pointer"
              >
                AML &amp; KYC Policy
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-white/[0.06]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9B8F79]">
            <span>© {new Date().getFullYear()} Nepefy Exchange · All Rights Reserved</span>
            {apkVersion ? (
              <span className="text-[11px] font-mono-tabular text-[#9B8F79]">
                Android App v{apkVersion}
              </span>
            ) : null}
            <a
              href="#top"
              className="inline-flex items-center gap-1.5 text-[#9B8F79] hover:text-[#F5C242] transition-colors"
            >
              <span>Back to Top</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile App & Android APK Download Modal */}
      {downloadModalOpen && (
        <div
          onClick={() => setDownloadModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-obsidian-card text-[#E2E2EA] rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl ring-1 ring-white/[0.06]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] pb-3.5">
              <div className="flex items-center gap-2.5">
                <NepefyMark size={28} darkMode />
                <div>
                  <h3 className="text-base font-bold text-white">Nepefy Mobile App</h3>
                  <p className="text-xs text-[#9B8F79]">
                    Android APK{apkVersionLabel} &amp; Mobile Install
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDownloadModalOpen(false)}
                aria-label="Close download modal"
                className="p-1 text-[#9B8F79] hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {apkAvailable ? (
              <div className="bg-[#000000] rounded-2xl p-4 space-y-3">
                <div className="text-xs font-semibold text-white">
                  Direct Android Package Ready{apkVersionLabel}
                </div>
                <p className="text-xs text-[#9B8F79] leading-relaxed">
                  Download the signed Android APK installer directly to your phone and open it to
                  install Nepefy Exchange.
                </p>
                <a
                  href={apkDownloadHref}
                  download="Nepefy-Exchange.apk"
                  className="w-full h-10 bg-[#F5C242] hover:bg-[#FFD15C] text-[#000000] text-xs font-semibold rounded-full inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Nepefy-Exchange.apk</span>
                </a>
              </div>
            ) : (
              <div className="bg-[#000000] rounded-2xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-white">
                  Instant Mobile App Install (Recommended)
                </div>
                <p className="text-xs text-[#9B8F79] leading-relaxed">
                  {isIOS
                    ? 'On iPhone / iPad Safari: tap Share → "Add to Home Screen" to install Nepefy in full-screen app mode.'
                    : 'On Android Chrome: tap the browser menu (⋮) → "Install app" (or "Add to Home screen") to run Nepefy as a native full-screen mobile app with zero APK sideload warnings.'}
                </p>
                {isInstallable && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await install();
                      if (ok) {
                        setInstallFeedback('Nepefy mobile app installed onto your device.');
                        setDownloadModalOpen(false);
                      }
                    }}
                    className="w-full h-10 bg-[#F5C242] hover:bg-[#FFD15C] text-[#000000] text-xs font-semibold rounded-full inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Install Nepefy App on This Device</span>
                  </button>
                )}
              </div>
            )}

            {qrDataUrl && (
              <div className="flex items-center gap-4 bg-[#000000] rounded-2xl p-3.5">
                <img
                  src={qrDataUrl}
                  alt="Mobile download QR code"
                  className="w-20 h-20 rounded-lg bg-white p-1 shrink-0"
                />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-white">Scan from Android Phone</div>
                  <p className="text-[#9B8F79] leading-relaxed">
                    Scan this QR code with your phone camera to open the Nepefy mobile download page directly.
                  </p>
                  {onOpenDownloadPage && (
                    <button
                      type="button"
                      onClick={() => {
                        setDownloadModalOpen(false);
                        onOpenDownloadPage();
                      }}
                      className="text-[#F5C242] font-semibold hover:underline cursor-pointer"
                    >
                      Open full download page →
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <LegalDocsModal open={legalOpen} initialTab={legalTab} onClose={() => setLegalOpen(false)} />
    </div>
  );
};
