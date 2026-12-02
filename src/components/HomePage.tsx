import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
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
  QrCode,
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
import { apiFetch, formatUsd, getPriceDecimals } from '../lib/api';
import { COUNTRIES } from '../lib/countries';
import { SUPPORTED_FIAT_CODES } from '../lib/currencies';
import type { MarketPair, PlatformSettings } from '../types';
import { CryptoIcon } from './CryptoIcon';
import { HeroMarketBoard } from './HeroMarketBoard';
import { LiveCoinTicker } from './LiveCoinTicker';
import { LegalDocsModal, type LegalDocTab } from './LegalDocsModal';
import { NepefyLogo, NepefyMark } from './NepefyLogo';
import heroWorkstationImg from '../assets/images/crypto_global_desk_hero_1795978558377.jpg';
import mobileAppShowcaseImg from '../assets/images/crypto_mobile_app_mockup_1795978557531.jpg';

interface HomePageProps {
  markets: MarketPair[];
  marketFeedLive: boolean;
  publicSettings: PlatformSettings | null;
  onOpenAuth: (mode: 'LOGIN' | 'SIGNUP') => void;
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

const formatCompactTurnover = (value: number | undefined): string => {
  const num = Number(value || 0);
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  return `$${formatUsd(num)}`;
};

export const HomePage: React.FC<HomePageProps> = ({
  markets,
  marketFeedLive,
  publicSettings,
  onOpenAuth,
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

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  const apkAvailable = Boolean(publicSettings?.androidApkAvailable);
  const apkVersion = publicSettings?.androidApkVersion || '';
  const apkVersionLabel = apkVersion ? ` v${apkVersion}` : '';

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('download') === 'apk') {
      setDownloadModalOpen(true);
    }
    const targetUrl = apkAvailable
      ? `${window.location.origin}/downloads/nepefy.apk`
      : `${window.location.origin}/?download=apk`;
    QRCode.toDataURL(targetUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#111319', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [apkAvailable]);

  const tickerPairs = useMemo(() => markets.slice(0, TICKER_STRIP_LIMIT), [markets]);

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

    return showAllPairs ? list : list.slice(0, 8);
  }, [markets, marketFilter, searchQuery, showAllPairs]);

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
    { href: '#earn', label: 'Earn' },
    { href: '#security', label: 'Security' },
    { href: '#mobile', label: 'Mobile' },
    { href: '#faq', label: 'FAQ' },
  ];

  const faqItems = [
    {
      q: '1. How does Nepefy dual-wallet custody separate trading capital and yield?',
      a: 'Your Main Balance stores active liquid USDT for Spot orders, 5x positions, P2P trades, and withdrawals. Automated Staking profits, Coin Presale refunds, Quarterly Jackpot prizes, and referral commissions settle separately into your Claimable Wallet for one-click sweep to Main.',
    },
    {
      q: '2. Which local fiat currencies are supported in P2P Escrow?',
      a: `Nepefy P2P Market supports ${SUPPORTED_FIAT_CODES.length} fiat currencies across ${COUNTRIES.length} countries with locked USDT escrow, 15-minute payment countdowns, proof uploads, and administrator dispute resolution.`,
    },
    {
      q: '3. How are Fixed-APR Staking Vault rewards calculated and paid?',
      a: 'Select 6M (18% APR), 12M (20% APR), 24M (22% APR), or 36M (25% APR) staking vaults. Rewards settle automatically every 30 days into your Claimable Wallet while principal returns cleanly upon vault completion.',
    },
    {
      q: '4. What makes Coin Presale lots principal-safe?',
      a: 'During monthly Coin Presale lot offerings, non-winning lots receive a full principal return automatically so participants never lose base USDT allocation on unallocated draws.',
    },
    {
      q: '5. What security controls protect withdrawals and account access?',
      a: 'Accounts are safeguarded by email OTP verification, strong password requirements, RFC 6238 TOTP 6-digit Authenticator 2FA on payouts and payment method edits, device session management, and 4-step document KYC.',
    },
  ];

  return (
    <div id="top" className="min-h-screen bg-[#111319] text-[#E2E2EA] flex flex-col relative overflow-x-hidden">
      {/* Live Market Ticker Strip */}
      <div className="bg-[#111319] border-b border-[#33353B]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-9 flex items-center justify-between gap-4 text-xs sm:text-xs">
          <div className="flex items-center gap-3 overflow-x-auto no-scrollbar min-w-0">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#282A30] border text-xs font-semibold tracking-wider shrink-0 ${
                marketFeedLive
                  ? 'border-[#3FE397]/30 text-[#3FE397]'
                  : 'border-[#F0B90B]/30 text-[#F0B90B]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  marketFeedLive ? 'bg-[#3FE397]' : 'bg-[#F0B90B] animate-pulse'
                }`}
                aria-hidden="true"
              />
              <span>{marketFeedLive ? 'LIVE' : 'SYNCING'}</span>
            </span>

            <LiveCoinTicker markets={tickerPairs} onSelectCoin={setBoardSymbol} />
          </div>

          <div className="hidden xl:flex items-center gap-5 shrink-0 text-xs text-[#9B8F79]">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#3FE397]" />
              <span>Escrow protected</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#F0B90B]" />
              <span>24/7 settlement</span>
            </span>
          </div>
        </div>
      </div>

      {/* Main Sticky Navigation Header */}
      <header
        className={`sticky top-0 z-40 transition-colors duration-200 border-b ${
          scrolled
            ? 'bg-[#111319]/95 backdrop-blur-md border-[#33353B]'
            : 'bg-[#111319]/90 backdrop-blur-sm border-[#33353B]'
        }`}
      >
        <div className="max-w-[1360px] mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="inline-flex items-center whitespace-nowrap shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F0B90B]"
            aria-label="Nepefy Home"
          >
            <NepefyLogo size="sm" darkMode />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-7 text-sm font-medium text-[#D3C5AC]"
          >
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('LOGIN')}
              className="hidden sm:inline-flex px-4 py-2 text-xs sm:text-sm font-medium text-[#E2E2EA] hover:text-white bg-[#191B21] hover:bg-[#282A30] border border-[#33353B] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('SIGNUP')}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-[0_4px_18px_rgba(247,166,0,0.25)]"
            >
              Create account
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl border border-[#33353B] bg-[#191B21] text-[#E2E2EA] hover:border-[#F0B90B]/60 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-[#33353B] bg-[#1D1F26] px-4 py-4 space-y-2">
            <div className="space-y-1">
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block px-3 py-2.5 text-sm font-medium text-[#E2E2EA] hover:bg-white/[0.05] rounded-lg"
                >
                  {item.label}
                </a>
              ))}
            </div>
            <div className="pt-3 border-t border-[#33353B] grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('LOGIN');
                }}
                className="min-h-[44px] px-4 py-2 text-xs font-semibold text-[#E2E2EA] bg-[#282A30] border border-[#33353B] rounded-xl text-center cursor-pointer"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('SIGNUP');
                }}
                className="min-h-[44px] px-4 py-2 text-xs font-semibold text-[#111319] bg-[#F0B90B] rounded-xl text-center cursor-pointer"
              >
                Create account
              </button>
            </div>
          </div>
        )}
      </header>

      {publicSettings?.maintenanceMode && (
        <div className="border-b border-[#F0B90B]/30 bg-[#F0B90B]/10 px-4 sm:px-6 py-2.5">
          <div className="max-w-[1360px] mx-auto flex items-center gap-2.5 text-xs text-[#FFD87F]">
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
        <section
          className="relative border-b border-[#33353B]"
          style={{
            background:
              'radial-gradient(ellipse 68% 60% at 14% 28%, rgba(247, 166, 0, 0.12), transparent 72%), radial-gradient(ellipse 50% 45% at 85% 22%, rgba(247, 166, 0, 0.05), transparent 70%), #111319',
          }}
        >
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left 6 Cols */}
              <div className="lg:col-span-6 space-y-6">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#191B21] border border-[#33353B] text-xs font-medium text-[#D3C5AC]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#F0B90B]" aria-hidden="true" />
                  <span>Spot · P2P · Earn — one account, one ledger</span>
                </div>

                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.06] text-balance max-w-xl">
                  <span className="block text-white">Trade the market.</span>
                  <span className="block text-[#F0B90B] sm:bg-gradient-to-r sm:from-[#F0B90B] sm:to-[#FFD87F] sm:bg-clip-text sm:text-transparent">
                    Earn while it moves.
                  </span>
                </h1>

                <p className="text-sm sm:text-base lg:text-lg text-[#9B8F79] leading-relaxed max-w-xl">
                  Deep spot order books, escrow-protected P2P in {SUPPORTED_FIAT_CODES.length} fiat currencies
                  and fixed-term staking vaults up to 25% APR. Engineered on a single auditable ledger, live 24/7.
                </p>

                <div className="flex flex-wrap items-center gap-3.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('SIGNUP')}
                    className="min-h-[46px] px-6 py-3 text-sm font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-[0_8px_24px_rgba(247,166,0,0.25)]"
                  >
                    <span>Create free account</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <a
                    href="#markets"
                    className="min-h-[46px] px-5 py-3 text-sm font-semibold text-[#E2E2EA] bg-[#191B21] hover:bg-[#282A30] border border-[#33353B] rounded-xl inline-flex items-center gap-2 whitespace-nowrap transition-colors"
                  >
                    <span>Explore markets</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[#9B8F79] pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                    <span>No deposit fees</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                    <span>Email OTP + TOTP 2FA</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                    <span>Withdrawals 24/7</span>
                  </span>
                </div>

                {/* 4-Column Hairline KPI Card */}
                <div className="pt-2 max-w-xl">
                  <div className="rounded-xl border border-[#33353B] bg-[#1D1F26]/90 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#33353B]">
                    <div className="px-4 py-3.5">
                      <div className="text-xs font-semibold tracking-wider text-[#9B8F79] uppercase">PAIRS</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">
                        {markets.length > 0 ? `${markets.length}+` : '—'}
                      </div>
                    </div>
                    <div className="px-4 py-3.5">
                      <div className="text-xs font-semibold tracking-wider text-[#9B8F79] uppercase">FIAT P2P</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">
                        {SUPPORTED_FIAT_CODES.length}
                      </div>
                    </div>
                    <div className="px-4 py-3.5">
                      <div className="text-xs font-semibold tracking-wider text-[#9B8F79] uppercase">MAX APR</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">
                        {STAKING_PLANS[STAKING_PLANS.length - 1].apr}%
                      </div>
                    </div>
                    <div className="px-4 py-3.5">
                      <div className="text-xs font-semibold tracking-wider text-[#9B8F79] uppercase">SUPPORT</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">24/7</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right 6 Cols: Live Market Board */}
              <div className="lg:col-span-6">
                <HeroMarketBoard
                  markets={markets}
                  marketFeedLive={marketFeedLive}
                  selectedSymbol={boardSymbol}
                  onSelectSymbol={setBoardSymbol}
                  onTradeClick={() => onOpenAuth('LOGIN')}
                />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Live Markets Orderboard + Instant Spot Estimator */}
        <section id="markets" className="scroll-mt-20 py-14 lg:py-20 bg-[#111319] border-b border-[#33353B]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Live Digital Asset Markets
                </h2>
                <p className="mt-1.5 text-sm text-[#9B8F79]">
                  Streaming WebSocket price feeds, 24-hour range telemetry, and instant execution access.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#191B21] border border-[#33353B] rounded-xl">
                  {(
                    [
                      { key: 'ALL', label: 'All Assets' },
                      { key: 'GAINERS', label: 'Top Gainers' },
                      { key: 'VOLUME', label: 'Highest Volume' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setMarketFilter(tab.key)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        marketFilter === tab.key
                          ? 'bg-[#F0B90B] text-[#111319]'
                          : 'text-[#9B8F79] hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter symbol..."
                    aria-label="Filter cryptocurrency markets"
                    className="h-9 w-full sm:w-48 pl-9 pr-3 text-xs bg-[#191B21] text-white placeholder-[#9B8F79] border border-[#33353B] rounded-xl focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
              </div>
            </div>

            {/* Spot Conversion Estimator Strip */}
            <div className="rounded-2xl border border-[#33353B] bg-[#191B21] p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-3 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#F0B90B]/10 border border-[#F0B90B]/20 flex items-center justify-center shrink-0">
                  <ArrowLeftRight className="w-4 h-4 text-[#F0B90B]" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">Instant Spot Estimator</div>
                  <div className="text-xs text-[#9B8F79]">Live USDT quote preview</div>
                </div>
              </div>

              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#111319] border border-[#33353B]">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={convertUsdt}
                    onChange={(e) => setConvertUsdt(e.target.value)}
                    aria-label="USDT amount to estimate"
                    className="w-full bg-transparent text-sm font-bold font-mono-tabular text-white focus:outline-none"
                  />
                  <span className="text-xs font-semibold text-[#D3C5AC] shrink-0">USDT</span>
                </div>

                <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#111319] border border-[#33353B]">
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
                    className="bg-[#282A30] border border-[#33353B] rounded-lg px-2.5 py-1 text-xs font-semibold text-white focus:outline-none focus:border-[#F0B90B] cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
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

              <div className="lg:col-span-3 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => onOpenAuth('SIGNUP')}
                  className="w-full lg:w-auto min-h-[40px] px-5 py-2 text-xs font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span>Buy {activeConvertPair?.base_asset || 'Crypto'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-[#33353B] bg-[#191B21] overflow-hidden">
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#33353B] bg-[#1D1F26] text-xs font-semibold text-[#9B8F79]">
                      <th className="py-3.5 px-5">Asset</th>
                      <th className="py-3.5 px-4 text-right">Last Price</th>
                      <th className="py-3.5 px-4 text-right">24h Change</th>
                      <th className="py-3.5 px-4 text-right">24h High / Low</th>
                      <th className="py-3.5 px-4 text-right">24h Turnover</th>
                      <th className="py-3.5 px-5 text-right">Execution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#33353B] text-sm">
                    {filteredMarkets.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-sm text-[#9B8F79]">
                          {markets.length === 0
                            ? 'Connecting to live market stream...'
                            : `No markets match "${searchQuery}".`}
                        </td>
                      </tr>
                    ) : (
                      filteredMarkets.map((pair) => {
                        const dec = getPriceDecimals(pair.current_price);
                        const chg = Number(pair.change_24h_pct || 0);
                        const isUp = chg >= 0;
                        return (
                          <tr key={pair.symbol} className="hover:bg-white/[0.025] transition-colors">
                            <td className="py-3.5 px-5">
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
                                  isUp ? 'text-[#3FE397]' : 'text-[#F6465D]'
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
                            <td className="py-3.5 px-4 text-right font-mono-tabular text-xs text-[#D3C5AC] whitespace-nowrap">
                              ${formatUsd(pair.high_24h || pair.current_price, dec)} / $
                              {formatUsd(pair.low_24h || pair.current_price, dec)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tabular text-xs text-[#9B8F79] whitespace-nowrap">
                              {formatCompactTurnover(pair.turnover_24h)}
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onOpenAuth('LOGIN')}
                                className="px-3.5 py-1.5 text-xs font-semibold text-[#E2E2EA] hover:text-[#111319] bg-[#282A30] hover:bg-[#F0B90B] border border-[#33353B] hover:border-[#F0B90B] rounded-lg transition-colors cursor-pointer"
                              >
                                Trade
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
              <div className="md:hidden divide-y divide-[#33353B]">
                {filteredMarkets.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[#9B8F79]">
                    {markets.length === 0
                      ? 'Connecting to live market stream...'
                      : `No markets match "${searchQuery}".`}
                  </div>
                ) : (
                  filteredMarkets.map((pair) => {
                    const dec = getPriceDecimals(pair.current_price);
                    const chg = Number(pair.change_24h_pct || 0);
                    const isUp = chg >= 0;
                    return (
                      <div key={pair.symbol} className="p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <CryptoIcon symbol={pair.symbol} size="md" />
                          <div className="min-w-0">
                            <div className="font-semibold text-white text-sm truncate">
                              {pair.symbol}
                            </div>
                            <div className="text-xs text-[#9B8F79] truncate">
                              {pair.name} · {formatCompactTurnover(pair.turnover_24h)}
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
                                isUp ? 'text-[#3FE397]' : 'text-[#F6465D]'
                              }`}
                            >
                              {isUp ? '+' : ''}
                              {chg.toFixed(2)}%
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenAuth('LOGIN')}
                            className="px-3 py-1.5 text-xs font-semibold text-[#111319] bg-[#F0B90B] rounded-lg cursor-pointer"
                          >
                            Trade
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {markets.length > 8 && !searchQuery.trim() && (
                <div className="px-5 py-3.5 border-t border-[#33353B] bg-[#1D1F26] flex items-center justify-between text-xs text-[#9B8F79]">
                  <span className="font-mono-tabular">
                    Showing {filteredMarkets.length} of {markets.length} active pairs
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllPairs((v) => !v)}
                    className="font-semibold text-[#F0B90B] hover:text-[#FFD87F] transition-colors cursor-pointer"
                  >
                    {showAllPairs ? 'Show Top 8 Pairs' : `View All ${markets.length} Pairs`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECTION 3: Architectural Product Ecosystem */}
        <section id="products" className="scroll-mt-20 py-14 lg:py-20 border-b border-[#33353B] bg-[#1D1F26]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight text-balance">
                  One Financial Architecture for Trading, P2P &amp; Passive Yield
                </h2>
                <p className="mt-2.5 text-sm text-[#9B8F79] leading-relaxed">
                  Every module shares an auditable dual-wallet ledger separating active spot margin from earned rewards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenAuth('SIGNUP')}
                className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap self-start md:self-auto cursor-pointer"
              >
                <span>Open Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Tier 1: Asymmetric 7 / 5 Visual Showcase + Dual-Wallet Explanation */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 rounded-2xl border border-[#33353B] bg-[#191B21] overflow-hidden flex flex-col">
                <div className="relative h-64 sm:h-80 lg:flex-1 bg-[#111319] overflow-hidden">
                  {!deskImgFailed ? (
                    <img
                      src={HERO_WORKSTATION_IMG}
                      alt="Nepefy institutional spot and market depth workstation"
                      referrerPolicy="no-referrer"
                      onError={() => setDeskImgFailed(true)}
                      className="w-full h-full object-cover block"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#191B21] to-[#111319] p-6 text-center">
                      <Monitor className="w-12 h-12 text-[#F0B90B] mb-3" />
                      <div className="text-sm font-semibold text-white">Spot &amp; Margin Execution Workstation</div>
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#191B21] via-[#191B21]/35 to-transparent"
                  />
                </div>
                <div className="p-6 space-y-2">
                  <div className="text-xs font-medium text-[#F0B90B]">
                    Spot Markets · Orderbook Depth · 5x Isolated Positions
                  </div>
                  <h3 className="text-xl font-bold text-white">
                    Institutional Spot &amp; P2P Execution Desk
                  </h3>
                  <p className="text-sm text-[#9B8F79] leading-relaxed">
                    Multi-interval candlestick charts, real-time orderbook liquidity, Take-Profit / Stop-Loss
                    risk controls, and integrated P2P fiat escrow across {COUNTRIES.length} countries.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-2xl border border-[#33353B] bg-[#191B21] p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="text-xs font-medium text-[#F0B90B]">Dual-Wallet Custody</div>
                  <h3 className="text-2xl font-bold text-white leading-snug">
                    Clean Separation Between Capital &amp; Yield
                  </h3>
                  <p className="text-sm text-[#9B8F79] leading-relaxed">
                    Main Balance holds active USDT for spot execution, P2P offers, and withdrawals.
                    Earned yields never commingle blindly—every staking payout, presale refund, and
                    jackpot prize lands in your Claimable Wallet first.
                  </p>
                </div>

                <div className="divide-y divide-[#33353B] border-t border-[#33353B] text-sm">
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-[#E2E2EA] font-medium">01. Main USDT Balance</span>
                    <span className="text-xs text-[#9B8F79]">Spot, P2P &amp; Payouts</span>
                  </div>
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-[#E2E2EA] font-medium">02. Claimable Wallet</span>
                    <span className="text-xs text-[#3FE397]">Instant Sweep to Main</span>
                  </div>
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-[#E2E2EA] font-medium">03. Escrow &amp; Withdrawal Hold</span>
                    <span className="text-xs text-[#F0B90B]">Isolated Protection</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tier 2: Hairline Divided 3-Column Product Pillars */}
            <div className="rounded-2xl border border-[#33353B] bg-[#191B21] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#33353B]">
              <div className="p-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-[#F0B90B]">01. Spot &amp; 5x Margin</div>
                <h3 className="text-base font-bold text-white">Sub-Second Execution Desk</h3>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Place limit or market orders across {markets.length > 0 ? `${markets.length}+` : 'all'} live pairs with isolated 5x
                  position sizing and automatic TP/SL protection.
                </p>
              </div>
              <div className="p-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-[#F0B90B]">02. Coin Presale &amp; Jackpot</div>
                <h3 className="text-base font-bold text-white">Principal-Safe Lot Offerings</h3>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Join monthly Coin Presale token lots with full principal protection on unallocated draws,
                  plus transparent Quarterly Jackpots.
                </p>
              </div>
              <div className="p-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-[#F0B90B]">03. P2P &amp; Partner Rewards</div>
                <h3 className="text-base font-bold text-white">Global Escrow &amp; 15 USDT Bonus</h3>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Buy or sell USDT in {SUPPORTED_FIAT_CODES.length} fiat currencies with 15-minute dispute-backed
                  escrow and instant referral rewards.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: Earn & Fixed-APR Staking Vaults */}
        <section id="earn" className="scroll-mt-20 py-14 lg:py-20 border-b border-[#33353B] bg-[#111319]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-[#33353B] bg-[#191B21] p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-5">
                <div className="text-xs font-medium text-[#F0B90B]">Fixed-APR Staking Vaults</div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                  Predictable 18% – 25% APR Paid Every 30 Days
                </h2>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Lock idle USDT in fixed-term vaults backed by automated 30-day cycles. Earned yield credits
                  directly to your Claimable Wallet while full principal unlocks at term completion.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                  {STAKING_PLANS.map((plan) => {
                    const active = plan.id === stakePlanId;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setStakePlanId(plan.id)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#F0B90B]/10 border-[#F0B90B] text-[#F0B90B]'
                            : 'bg-[#111319] border-[#33353B] text-[#D3C5AC] hover:border-[#4A4D55]'
                        }`}
                      >
                        <div className="text-xs text-[#9B8F79]">{plan.label}</div>
                        <div className="text-lg font-bold font-mono-tabular text-[#3FE397] mt-0.5">
                          {plan.apr}%
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl border border-[#33353B] bg-[#111319] p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Staking Yield Calculator</span>
                  <span className="text-xs font-mono-tabular text-[#3FE397]">
                    {selectedPlan.label} · {selectedPlan.apr}% APR
                  </span>
                </div>

                <div>
                  <label htmlFor="stake-amount-input" className="block text-xs text-[#9B8F79] mb-1.5">
                    Allocation Amount (USDT)
                  </label>
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#191B21] border border-[#33353B]">
                    <input
                      id="stake-amount-input"
                      type="number"
                      min="10"
                      step="any"
                      value={stakeAmount}
                      onChange={(e) => setStakeAmount(e.target.value)}
                      className="w-full bg-transparent text-xl font-bold font-mono-tabular text-white focus:outline-none"
                    />
                    <span className="text-xs font-semibold text-[#D3C5AC] shrink-0">USDT</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#33353B] bg-[#191B21] p-3.5">
                  <div>
                    <div className="text-xs text-[#9B8F79]">30-Day Payout</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-[#3FE397] mt-0.5">
                      +${formatUsd(stakingPreview.monthlyPayout)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#9B8F79]">Total Yield</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-white mt-0.5">
                      +${formatUsd(stakingPreview.totalYield)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#9B8F79]">Maturity Total</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-[#F0B90B] mt-0.5">
                      ${formatUsd(stakingPreview.totalReturn)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenAuth('SIGNUP')}
                  className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Start Earning {selectedPlan.apr}% APR</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: Security Architecture & Mobile Application Showcase */}
        <section id="security" className="scroll-mt-20 py-14 lg:py-20 border-b border-[#33353B] bg-[#1D1F26]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            {/* Security Matrix */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 space-y-4">
                <div className="text-xs font-medium text-[#F0B90B]">Custody &amp; Account Protection</div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                  Multi-Layer Verification Built Around Every Transfer
                </h2>
                <p className="text-sm text-[#9B8F79] leading-relaxed">
                  Every withdrawal, payout channel modification, and session action is guarded by cryptographic
                  authentication and clear audit logs.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('SIGNUP')}
                    className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Protect Your Account</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    step: '01',
                    title: 'RFC 6238 TOTP 2FA',
                    desc: 'Required 6-digit Authenticator verification for logins, withdrawals, and saved payout methods.',
                  },
                  {
                    step: '02',
                    title: '4-Step Identity KYC',
                    desc: 'Structured government ID document submission and verification progress tracking.',
                  },
                  {
                    step: '03',
                    title: 'Device Session Revocation',
                    desc: 'Inspect active browser and mobile sessions with IP records and terminate unknown devices instantly.',
                  },
                  {
                    step: '04',
                    title: 'Escrow Arbitration Ledger',
                    desc: 'Locked P2P funds cannot release without buyer payment confirmation or admin review.',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-2xl border border-[#33353B] bg-[#191B21] p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono-tabular font-semibold text-[#F0B90B]">{item.step}</span>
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
              className="scroll-mt-24 rounded-2xl border border-[#33353B] bg-[#191B21] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
            >
              <div className="lg:col-span-5 relative min-h-[260px] bg-[#111319]">
                {!mobileImgFailed ? (
                  <img
                    src={MOBILE_APP_SHOWCASE_IMG}
                    alt="Nepefy mobile cryptocurrency portfolio and candlestick interface"
                    referrerPolicy="no-referrer"
                    onError={() => setMobileImgFailed(true)}
                    className="w-full h-full object-cover block"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#191B21]">
                    <Smartphone className="w-12 h-12 text-[#F0B90B] mb-3" />
                    <div className="text-sm font-semibold text-white">Nepefy Mobile Exchange</div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#9B8F79]">
                    Android APK{apkVersionLabel} <span aria-hidden="true">·</span> Installable Web App
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">
                    Trade Across Desktop &amp; Mobile Without Friction
                  </h2>
                  <p className="text-sm text-[#9B8F79] leading-relaxed max-w-xl">
                    Manage spot orders, live P2P trade chats, staking vaults, and support tickets from anywhere
                    with synced 2FA protection.
                  </p>
                </div>

                {installFeedback && (
                  <div className="border border-[#3FE397]/40 bg-[#3FE397]/15 text-[#3FE397] text-xs px-3.5 py-2.5 rounded-xl inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{installFeedback}</span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 pt-2 border-t border-[#33353B]">
                  <div className="flex flex-wrap items-center gap-3">
                    {apkAvailable ? (
                      <a
                        href="/downloads/nepefy.apk"
                        download="Nepefy-Exchange.apk"
                        className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download Android APK{apkVersionLabel}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDownloadModalOpen(true)}
                        className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download Android APK</span>
                      </button>
                    )}

                    {!isInstalled && (
                      <button
                        type="button"
                        onClick={handleInstantAppInstall}
                        className="min-h-[44px] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#E2E2EA] bg-[#282A30] hover:bg-[#33353B] border border-[#33353B] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Smartphone className="w-4 h-4 text-[#F0B90B]" />
                        <span>{isInstallable ? 'Install App Now' : 'Mobile Install Guide'}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt="Scan QR code to install Nepefy mobile app"
                        className="w-16 h-16 rounded-lg bg-white p-1 shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-lg bg-[#111319] border border-[#33353B] flex items-center justify-center shrink-0">
                        <QrCode className="w-6 h-6 text-[#9B8F79]" />
                      </div>
                    )}
                    <div className="text-xs text-[#9B8F79]">
                      <div className="font-semibold text-white">Scan QR</div>
                      <div>Open on mobile</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 6: FAQ & Direct Support Desk */}
        <section id="faq" className="scroll-mt-20 py-14 lg:py-20 bg-[#111319]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left 7 Cols: FAQ Accordion */}
              <div className="lg:col-span-7 space-y-5">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">
                    Frequently Asked Questions
                  </h2>
                  <p className="mt-1.5 text-sm text-[#9B8F79]">
                    Key operational details across custody, P2P escrow, fixed-APR vaults, and security.
                  </p>
                </div>

                <div className="divide-y divide-[#33353B] rounded-2xl border border-[#33353B] bg-[#191B21] overflow-hidden">
                  {faqItems.map((item, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          aria-expanded={isOpen}
                          className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                        >
                          <span className="text-sm font-semibold text-white">{item.q}</span>
                          <ChevronDown
                            className={`w-4 h-4 text-[#9B8F79] shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-[#F0B90B]' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="px-5 pb-4 text-xs sm:text-sm text-[#9B8F79] leading-relaxed">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right 5 Cols: Inquiry Desk */}
              <div className="lg:col-span-5 rounded-2xl bg-[#191B21] border border-[#33353B] p-6 sm:p-7">
                <div className="mb-5">
                  <h2 className="text-xl font-bold text-white">Direct Support Desk</h2>
                  <p className="mt-1.5 text-xs text-[#9B8F79] leading-relaxed">
                    Have questions before creating an account? Send an inquiry or sign in for live 24/7
                    ticket chat.
                  </p>
                </div>

                {contactSent ? (
                  <div className="rounded-xl border border-[#3FE397]/40 bg-[#3FE397]/10 p-5 text-center space-y-3">
                    <CheckCircle2 className="w-7 h-7 text-[#3FE397] mx-auto" />
                    <div className="text-sm font-semibold text-white">Inquiry Received</div>
                    {contactRefId && (
                      <div className="inline-block px-2.5 py-1 rounded-md bg-[#191B21] border border-[#33353B] text-xs font-mono-tabular text-[#E2E2EA]">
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
                        className="px-3.5 py-2 text-xs font-semibold text-[#D3C5AC] border border-[#33353B] hover:text-white rounded-lg cursor-pointer"
                      >
                        Send Another
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('LOGIN')}
                        className="px-3.5 py-2 text-xs font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] rounded-lg cursor-pointer"
                      >
                        Sign In to Support
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleContactSubmit} className="space-y-3.5">
                    {contactError && (
                      <div className="rounded-lg border border-[#F6465D]/40 bg-[#F6465D]/10 px-3 py-2 text-xs text-[#F6465D]">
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
                        className="w-full h-10 px-3.5 text-xs bg-[#111319] text-white placeholder-[#9B8F79] border border-[#33353B] rounded-xl focus:outline-none focus:border-[#F0B90B]"
                      />
                      <input
                        type="text"
                        value={contactForm.lastName}
                        onChange={(e) => setContactForm((p) => ({ ...p, lastName: e.target.value }))}
                        placeholder="Last Name"
                        required
                        className="w-full h-10 px-3.5 text-xs bg-[#111319] text-white placeholder-[#9B8F79] border border-[#33353B] rounded-xl focus:outline-none focus:border-[#F0B90B]"
                      />
                    </div>
                    <input
                      type="email"
                      value={contactForm.email}
                      onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="Email Address"
                      required
                      className="w-full h-10 px-3.5 text-xs bg-[#111319] text-white placeholder-[#9B8F79] border border-[#33353B] rounded-xl focus:outline-none focus:border-[#F0B90B]"
                    />
                    <textarea
                      rows={4}
                      value={contactForm.message}
                      onChange={(e) => setContactForm((p) => ({ ...p, message: e.target.value }))}
                      placeholder="How can our exchange desk help?"
                      required
                      minLength={5}
                      className="w-full p-3.5 text-xs bg-[#111319] text-white placeholder-[#9B8F79] border border-[#33353B] rounded-xl focus:outline-none focus:border-[#F0B90B] resize-none"
                    />
                    <button
                      type="submit"
                      disabled={contactSubmitting}
                      className="w-full min-h-[44px] h-11 text-xs font-semibold text-[#111319] bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{contactSubmitting ? 'Submitting...' : 'Submit Inquiry'}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Global Exchange Footer */}
      <footer className="border-t border-[#33353B] bg-[#111319]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <NepefyLogo size="sm" darkMode />
            <p className="text-xs sm:text-sm text-[#9B8F79] leading-relaxed max-w-sm">
              Global digital asset exchange supporting live USDT spot markets, {SUPPORTED_FIAT_CODES.length}-currency
              P2P escrow, fixed-APR staking vaults, and principal-safe presales.
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="text-sm font-semibold text-white">Exchange</h3>
            <ul className="space-y-2 text-xs sm:text-sm text-[#9B8F79]">
              <li>
                <a href="#markets" className="hover:text-[#F0B90B] transition-colors">
                  Live Markets
                </a>
              </li>
              <li>
                <a href="#products" className="hover:text-[#F0B90B] transition-colors">
                  Spot, P2P &amp; Staking
                </a>
              </li>
              <li>
                <a href="#earn" className="hover:text-[#F0B90B] transition-colors">
                  Fixed-APR Earn
                </a>
              </li>
              <li>
                <a href="#security" className="hover:text-[#F0B90B] transition-colors">
                  Custody Security
                </a>
              </li>
              <li>
                <a href="#mobile" className="hover:text-[#F0B90B] transition-colors">
                  Mobile &amp; APK
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-[#F0B90B] transition-colors">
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
                className="hover:text-[#F0B90B] cursor-pointer"
              >
                Terms of Service
              </button>
              <button
                type="button"
                onClick={() => openLegal('PRIVACY')}
                className="hover:text-[#F0B90B] cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => openLegal('RISK')}
                className="hover:text-[#F0B90B] cursor-pointer"
              >
                Risk Disclosure
              </button>
              <button
                type="button"
                onClick={() => openLegal('AML')}
                className="hover:text-[#F0B90B] cursor-pointer"
              >
                AML &amp; KYC Policy
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-[#33353B]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9B8F79]">
            <span>© {new Date().getFullYear()} Nepefy Exchange · All Rights Reserved</span>
            <a
              href="#top"
              className="inline-flex items-center gap-1.5 text-[#9B8F79] hover:text-[#F0B90B] transition-colors"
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
            className="bg-[#191B21] border border-[#33353B] text-[#E2E2EA] rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#33353B] pb-3.5">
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
              <div className="border border-[#F0B90B]/40 bg-[#111319] rounded-xl p-4 space-y-3">
                <div className="text-xs font-semibold text-white">
                  Direct Android Package Ready{apkVersionLabel}
                </div>
                <p className="text-xs text-[#9B8F79] leading-relaxed">
                  Download the signed Android APK installer directly to your phone and open it to
                  install Nepefy Exchange.
                </p>
                <a
                  href="/downloads/nepefy.apk"
                  download="Nepefy-Exchange.apk"
                  className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#111319] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Nepefy-Exchange.apk</span>
                </a>
              </div>
            ) : (
              <div className="border border-[#33353B] bg-[#111319] rounded-xl p-4 space-y-2.5">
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
                    className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#111319] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Install Nepefy App on This Device</span>
                  </button>
                )}
              </div>
            )}

            {qrDataUrl && (
              <div className="flex items-center gap-4 border border-[#33353B] bg-[#111319] rounded-xl p-3.5">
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
