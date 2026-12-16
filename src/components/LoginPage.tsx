import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, AlertTriangle, CheckCircle2, Eye, EyeOff, KeyRound, Mail, QrCode, RefreshCw, ScanLine, ShieldCheck, User, X } from 'lucide-react';
import { apiFetch, setStoredToken } from '../lib/api';
import {
  getInstalledAppVersion,
  hasNewerAppVersion,
  isInstalledAndroidApp,
  triggerNativeUpdateCheck,
} from '../lib/appVersion';
import type { PlatformSettings, UserProfile } from '../types';
import { NepefyLogo } from './NepefyLogo';
import { LegalDocsModal, type LegalDocTab } from './LegalDocsModal';
import { QrScannerModal } from './QrScannerModal';

/** ডেস্কটপ/অন্য ডিভাইসে লগইন করা অবস্থায় দেখানো QR (`qr_claim`) থেকে সেশন আইডি ও সিক্রেট বের করে। */
function parseClaimQrPayload(raw: string): { sessionId: string; secret: string } | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const sessionId = url.searchParams.get('qr_claim')?.trim() || '';
    const secret = url.searchParams.get('s')?.trim() || '';
    if (sessionId && secret) return { sessionId, secret };
  } catch {
    const matchId = trimmed.match(/qr_claim=([^&\s]+)/);
    const matchSec = trimmed.match(/s=([^&\s]+)/);
    if (matchId?.[1] && matchSec?.[1]) {
      return { sessionId: decodeURIComponent(matchId[1]), secret: decodeURIComponent(matchSec[1]) };
    }
  }
  return null;
}

const EMAIL_TYPING_PLACEHOLDERS = ['name@domain.com', 'trader@gmail.com', 'you@example.com'];
const PASSWORD_TYPING_PLACEHOLDERS = ['Enter password', 'Minimum 6 characters'];
const CANDLE_LOADER_BARS: Array<{ h: number; up: boolean; delay: number; dur: number }> = [
  { h: 20, up: true, delay: 0, dur: 1200 },
  { h: 34, up: true, delay: 90, dur: 1350 },
  { h: 26, up: false, delay: 160, dur: 1150 },
  { h: 48, up: true, delay: 230, dur: 1400 },
  { h: 40, up: false, delay: 300, dur: 1250 },
  { h: 62, up: true, delay: 370, dur: 1320 },
  { h: 50, up: false, delay: 440, dur: 1180 },
  { h: 74, up: true, delay: 510, dur: 1420 },
  { h: 58, up: false, delay: 580, dur: 1280 },
  { h: 68, up: true, delay: 650, dur: 1360 },
  { h: 80, up: true, delay: 720, dur: 1460 },
];

/** Typewriter placeholder: types/erases phrases while the field is empty & unfocused. */
function TypingPlaceholder({
  phrases,
  focused,
  value,
  className = '',
}: {
  phrases: readonly string[];
  focused: boolean;
  value: string;
  className?: string;
}) {
  const [text, setText] = useState('');
  const [index, setIndex] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const active = !focused && !value;

  useEffect(() => {
    if (!active) return;
    const phrase = phrases[index % phrases.length] || '';
    let timer: number;
    if (!deleting) {
      if (text.length < phrase.length) {
        timer = window.setTimeout(() => setText(phrase.slice(0, text.length + 1)), 60 + Math.random() * 60);
      } else {
        timer = window.setTimeout(() => setDeleting(true), 1400);
      }
    } else if (text.length > 0) {
      timer = window.setTimeout(() => setText(phrase.slice(0, text.length - 1)), 28);
    } else {
      timer = window.setTimeout(() => {
        setDeleting(false);
        setIndex((i) => (i + 1) % phrases.length);
      }, 280);
    }
    return () => window.clearTimeout(timer);
  }, [active, deleting, index, phrases, text]);

  if (value) return null;
  if (!active) {
    return (
      <span
        aria-hidden="true"
        className={`pointer-events-none select-none absolute top-1/2 -translate-y-1/2 truncate text-base lg:text-sm leading-none text-[#9B8F79] ${className}`}
      >
        {phrases[0]}
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none select-none absolute top-1/2 -translate-y-1/2 truncate text-base lg:text-sm leading-none text-[#9B8F79] ${className}`}
    >
      {text}
      <span className="ml-[1px] inline-block h-[1.05em] w-[1.5px] translate-y-[0.18em] bg-current animate-pulse" />
    </span>
  );
}

interface LoginPageProps {
  onAuthenticated: (user: UserProfile) => void;
  onBackHome: () => void;
  onGoSignup: () => void;
  /** Installed Android app: the public landing page is not reachable. */
  hideBackHome?: boolean;
  /** Latest Android APK version advertised by the server. */
  latestAppVersion?: string;
  /** Download URL for the latest Android APK. */
  apkDownloadUrl?: string;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onAuthenticated,
  onBackHome,
  onGoSignup,
  hideBackHome = false,
  latestAppVersion,
  apkDownloadUrl,
}) => {
  const [mode, setMode] = useState<'LOGIN' | 'QR' | 'FORGOT' | 'RESET' | 'CLAIM_ADMIN'>('LOGIN');
  const [qrSession, setQrSession] = useState<{
    sessionId: string;
    secret: string;
    pairCode: string;
    qrDataUrl: string;
    expiresAt: number;
  } | null>(null);
  const [qrExpired, setQrExpired] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrSecondsLeft, setQrSecondsLeft] = useState(120);
  const [claimCodeInput, setClaimCodeInput] = useState('');
  const [claimBusy, setClaimBusy] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  // একই QR সেশন বারবার রিফ্রেশ না করার জন্য (expiry-তে একবারই auto-rotate)।
  const qrAutoRefreshRef = useRef<string | null>(null);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [adminName, setAdminName] = useState('Master Administrator');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailFocused, setEmailFocused] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [needs2fa, setNeeds2fa] = useState(false);

  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [codePreview, setCodePreview] = useState<string | null>(null);

  const [publicSettings, setPublicSettings] = useState<PlatformSettings | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab>('TERMS');

  const loadQrSession = async () => {
    setQrLoading(true);
    setQrExpired(false);
    setError(null);
    try {
      const res = await apiFetch<{
        sessionId: string;
        secret: string;
        pairCode: string;
        qrDataUrl: string;
        expiresAt: number;
      }>('/api/auth/qr/create', { method: 'POST' });
      setQrSession(res);
      setQrSecondsLeft(Math.max(1, Math.round((res.expiresAt - Date.now()) / 1000)));
    } catch (err: any) {
      setError(err.message || 'Unable to generate QR login code.');
    } finally {
      setQrLoading(false);
    }
  };

  // মোবাইল স্ক্যানার দিয়ে ডেস্কটপে দেখানো QR স্ক্যান করে সরাসরি এই ডিভাইসে লগইন।
  const handleScannedLogin = async (raw: string) => {
    setScanOpen(false);
    setError(null);
    setInfoNotice(null);
    const claim = parseClaimQrPayload(raw);
    const codeOnly = String(raw || '').replace(/\D/g, '');
    const payload = claim
      ? { sessionId: claim.sessionId, secret: claim.secret }
      : codeOnly.length === 6
      ? { pairCode: codeOnly }
      : null;
    if (!payload) {
      setError(
        'Unrecognized QR code. Open QR Device Connect on a device where you are already signed in, then scan that QR code.'
      );
      return;
    }
    setClaimBusy(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/qr/claim', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStoredToken(res.token);
      onAuthenticated(res.user);
    } catch (err: any) {
      setError(err.message || 'This QR code is invalid or has expired.');
    } finally {
      setClaimBusy(false);
    }
  };

  useEffect(() => {
    if (mode !== 'QR') return;
    if (!qrSession) {
      loadQrSession();
      return;
    }

    const countdown = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((qrSession.expiresAt - Date.now()) / 1000));
      setQrSecondsLeft(left);
      if (left <= 0) {
        setQrExpired(true);
        // QR এক্সপায়ার হলে নিজে থেকেই নতুন কোড তৈরি হয়, তাই স্ক্রিনে থাকা
        // কোড স্ক্যান করলে কখনো "expired" হয় না।
        if (qrAutoRefreshRef.current !== qrSession.sessionId && document.visibilityState === 'visible') {
          qrAutoRefreshRef.current = qrSession.sessionId;
          void loadQrSession();
        }
      }
    }, 1000);

    const poller = window.setInterval(async () => {
      if (Date.now() > qrSession.expiresAt) {
        setQrExpired(true);
        return;
      }
      try {
        const st = await apiFetch<{ status: string; token?: string; user?: UserProfile }>(
          `/api/auth/qr/status/${qrSession.sessionId}?s=${encodeURIComponent(qrSession.secret)}`
        );
        if (st.status === 'APPROVED' && st.token && st.user) {
          window.clearInterval(poller);
          window.clearInterval(countdown);
          setStoredToken(st.token);
          onAuthenticated(st.user);
        } else if (st.status === 'EXPIRED') {
          setQrExpired(true);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2000);

    return () => {
      window.clearInterval(countdown);
      window.clearInterval(poller);
    };
  }, [mode, qrSession]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    apiFetch<{ settings: PlatformSettings }>('/api/public/settings')
      .then((res) => setPublicSettings(res.settings))
      .catch(() => {});
    apiFetch<{ needsAdminSetup: boolean; defaultEmail: string }>('/api/auth/admin-bootstrap-status')
      .then((res) => {
        if (res.needsAdminSetup) {
          setNeedsAdminSetup(true);
          setAdminEmail(res.defaultEmail || 'admin@nepefy.app');
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);
    setLoading(true);
    try {
      if (mode === 'CLAIM_ADMIN') {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/claim-admin', {
          method: 'POST',
          body: JSON.stringify({
            full_name: adminName.trim(),
            email: adminEmail.trim().toLowerCase(),
            password: adminPassword,
          }),
        });
        setStoredToken(res.token);
        setNeedsAdminSetup(false);
        onAuthenticated(res.user);
        return;
      }

      if (mode === 'FORGOT') {
        const res = await apiFetch<{ message: string; verificationCodePreview?: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email: resetEmail.trim() }),
        });
        setCodePreview(res.verificationCodePreview || null);
        setResetCode('');
        setInfoNotice(res.message);
        setMode('RESET');
        return;
      }

      if (mode === 'RESET') {
        const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            email: resetEmail.trim(),
            code: resetCode.trim(),
            new_password: newPassword,
          }),
        });
        setEmail(resetEmail.trim());
        setPassword('');
        setResetCode('');
        setNewPassword('');
        setCodePreview(null);
        setMode('LOGIN');
        setInfoNotice(res.message);
        return;
      }

      const res = await apiFetch<{ token?: string; user?: UserProfile; requires2fa?: boolean }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(needs2fa ? { totp_code: totpCode.trim() } : {}),
        }),
      });
      if (res.requires2fa) {
        setNeeds2fa(true);
        return;
      }
      if (res.token && res.user) {
        setStoredToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
      if (needs2fa) setTotpCode('');
    } finally {
      setLoading(false);
    }
  };

  // 2FA ধাপে ৬ ডিজিট পূর্ণ হলেই ফর্মটি নিজে থেকে সাবমিট হয়ে সরাসরি সাইন ইন করে।
  useEffect(() => {
    if (mode !== 'LOGIN' || !needs2fa || loading) return;
    if (!/^\d{6}$/.test(totpCode)) return;
    formRef.current?.requestSubmit();
  }, [mode, needs2fa, loading, totpCode]);

  return (
    <div className="min-h-screen bg-black text-[#E2E2EA] flex flex-col lg:grid lg:grid-cols-12 lg:items-start">
      {/* Left Institutional Brand Showcase Panel (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 lg:h-screen lg:sticky lg:top-0 bg-[#0d0d0d] border-r border-[#262626] p-10 xl:p-14 flex-col justify-between relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#F0B90B]/10 blur-[110px]"
        />
        <div className="relative z-10 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackHome}
            className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F0B90B] rounded cursor-pointer"
            aria-label="Back to Nepefy Home"
          >
            <NepefyLogo size="md" />
          </button>
        </div>

        <div className="relative z-10 space-y-6 my-auto py-8">
          <div className="space-y-3">
            <h2 className="text-3xl font-bold tracking-tight text-[#E2E2EA] leading-tight">
              Unified Spot Trading, P2P Escrow &amp; Vault Custody
            </h2>
            <p className="text-sm text-[#9B8F79] leading-relaxed">
              Sign in to access live WebSocket orderbooks, instant fiat P2P settlement, and automated
              fixed-APR stake payouts.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="rounded-xl bg-[#0a0a0a] border border-[#262626] p-3.5">
              <div className="text-lg font-bold font-mono-tabular text-[#F0B90B]">30+</div>
              <div className="text-xs text-[#9B8F79] mt-0.5">USDT Spot Pairs</div>
            </div>
            <div className="rounded-xl bg-[#0a0a0a] border border-[#262626] p-3.5">
              <div className="text-lg font-bold font-mono-tabular text-[#3FE397]">25% APR</div>
              <div className="text-xs text-[#9B8F79] mt-0.5">Stake Vaults</div>
            </div>
            <div className="rounded-xl bg-[#0a0a0a] border border-[#262626] p-3.5">
              <div className="text-lg font-bold font-mono-tabular text-[#E2E2EA]">TOTP 2FA</div>
              <div className="text-xs text-[#9B8F79] mt-0.5">Hardware Security</div>
            </div>
          </div>

          <div className="rounded-xl border border-[#262626] bg-[#0a0a0a] p-4 space-y-2.5 text-xs text-[#D3C5AC]">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#3FE397] shrink-0" />
              <span>Isolated Main Liquidity &amp; Claimable Yield Custody</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#3FE397] shrink-0" />
              <span>15-Minute Escrow Protected Local Fiat P2P Market</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-[#9B8F79]">
          © {new Date().getFullYear()} Nepefy Exchange · Real-Time Institutional Ledger
        </div>
      </aside>

      {/* Right Focused Auth Workspace */}
      <div className="lg:col-span-7 flex-1 flex flex-col justify-between">
        <header className="px-4 sm:px-6 lg:px-10 h-14 lg:h-16 flex items-center justify-between lg:justify-end gap-4">
          {!hideBackHome && (
            <>
              <button
                type="button"
                onClick={onBackHome}
                className="lg:hidden inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-[#94A3B8] active:opacity-80"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              <button
                type="button"
                onClick={onBackHome}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#9B8F79] hover:text-[#E2E2EA] bg-[#171717] border border-[#262626] hover:bg-[#262626] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Home</span>
              </button>
            </>
          )}
        </header>

        <main className="flex-1 flex items-center justify-center px-4 pt-2 pb-8 lg:py-10">
          <div className="w-full max-w-[440px]">
            <div className="auth-form-shell relative lg:bg-[#0a0a0a] lg:border lg:border-[#262626] lg:rounded-2xl p-1 sm:p-4 lg:p-8 lg:shadow-2xl">
              {loading && mode === 'LOGIN' && (
                <div
                  role="status"
                  aria-live="polite"
                  className="nepefy-loader-fade-in absolute inset-0 z-30 rounded-2xl bg-[#0a0a0a]/95 backdrop-blur-sm border border-[#262626] flex flex-col items-center justify-center gap-4 px-6 text-center"
                >
                  <div className="relative w-[200px] h-[118px] flex items-end justify-center gap-1.5 pb-2.5 pt-2.5" aria-hidden="true">
                    <div className="nepefy-candle-scan" />
                    {CANDLE_LOADER_BARS.map((bar, i) => (
                      <span
                        key={i}
                        className={`nepefy-candle ${bar.up ? 'bg-[#3FE397] text-[#3FE397]' : 'bg-[#ff3b3b] text-[#ff3b3b]'}`}
                        style={{
                          height: `${bar.h}px`,
                          animationDelay: `${bar.delay}ms`,
                          animationDuration: `${bar.dur}ms`,
                        }}
                      />
                    ))}
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#E2E2EA]">
                      {needs2fa ? 'Verifying authenticator code' : 'Signing you in'}
                      <span className="inline-flex w-5 justify-start">
                        <span className="animate-pulse">...</span>
                      </span>
                    </div>
                    <div className="text-xs text-[#9B8F79] mt-1">
                      {email.trim() ? `Securing ${email.trim()} session` : 'Loading your trading workspace'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="h-1.5 w-6 rounded-full bg-[#F0B90B] animate-pulse" />
                    <span className="h-1.5 w-1.5 rounded-full bg-[#F0B90B]/60 animate-pulse [animation-delay:150ms]" />
                    <span className="h-1.5 w-1.5 rounded-full bg-[#F0B90B]/40 animate-pulse [animation-delay:300ms]" />
                  </div>
                </div>
              )}
              <div className="mb-7 text-center lg:mb-6 lg:text-left">
                <div className="lg:hidden flex justify-center mb-5">
                  <NepefyLogo size="lg" markSize={34} />
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-[#E2E2EA]">
                {needs2fa && mode === 'LOGIN'
                  ? 'Authenticator Code'
                  : mode === 'CLAIM_ADMIN'
                  ? 'Claim Master Admin'
                  : mode === 'LOGIN'
                  ? 'Log In'
                  : mode === 'FORGOT'
                  ? 'Reset your password'
                  : 'Enter recovery code'}
              </h1>
              <p className="hidden lg:block text-xs sm:text-sm text-[#9B8F79] mt-1.5 max-w-[300px] mx-auto lg:mx-0 lg:max-w-none">
                {needs2fa && mode === 'LOGIN'
                  ? 'Open your authenticator app and enter the 6-digit code to finish signing in.'
                  : mode === 'CLAIM_ADMIN'
                  ? 'Set the initial Master Administrator credentials for this deployment.'
                  : mode === 'LOGIN'
                  ? 'Enter your verified credentials to access your trading portfolio.'
                  : mode === 'FORGOT'
                  ? 'We will send a 6-digit recovery code to your email.'
                  : 'Verify the 6-digit code and choose a new password.'}
              </p>
            </div>

            {needsAdminSetup && mode === 'LOGIN' && (
              <div className="mb-5 border border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#E2E2EA] text-xs px-3.5 py-3 rounded-lg flex items-center justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#F0B90B] mt-0.5" />
                  <div>
                    <div className="font-semibold">Fresh Deployment Setup</div>
                    <p className="text-[#9B8F79] mt-0.5">No Master Admin claimed yet.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setInfoNotice(null);
                    setMode('CLAIM_ADMIN');
                  }}
                  className="px-2.5 py-1.5 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] font-bold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Setup Admin
                </button>
              </div>
            )}

            {publicSettings?.maintenanceMode && (
              <div className="mb-5 border border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#E2E2EA] text-xs px-3.5 py-2.5 rounded-lg flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#F0B90B] mt-0.5" />
                <div>
                  <div className="font-semibold text-[#F0B90B]">Maintenance Notice</div>
                  <p className="mt-0.5 text-[#D3C5AC]">{publicSettings.maintenanceMessage}</p>
                </div>
              </div>
            )}

            {error && (
              <div className="mb-5 border border-[#ff3b3b]/40 bg-[#ff3b3b]/12 text-[#ff3b3b] text-xs px-3.5 py-2.5 rounded-lg">
                {error}
              </div>
            )}

            {infoNotice && (
              <div className="mb-5 border border-[#3FE397]/40 bg-[#3FE397]/12 text-[#3FE397] text-xs px-3.5 py-2.5 rounded-lg space-y-1.5">
                <div className="flex items-start gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#3FE397] mt-0.5" />
                  <span>{infoNotice}</span>
                </div>
                {codePreview && (
                  <div className="font-mono-tabular text-xs bg-[#000000] border border-[#3FE397]/30 rounded px-2.5 py-1 inline-block text-[#E2E2EA]">
                    Recovery Code: <strong className="tracking-widest text-[#F0B90B]">{codePreview}</strong>
                  </div>
                )}
              </div>
            )}

            {(mode === 'LOGIN' || mode === 'QR') && (
              <div
                className={`grid-cols-2 gap-1 p-1 rounded-xl bg-[#0d0d0d] border border-[#262626] mb-5 ${
                  mode === 'QR' ? 'grid' : 'hidden lg:grid'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('LOGIN');
                  }}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    mode === 'LOGIN' ? 'bg-[#171717] text-[#F0B90B]' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>Password</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('QR');
                    if (!qrSession || qrExpired) loadQrSession();
                  }}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    mode === 'QR' ? 'bg-[#171717] text-[#F0B90B]' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR Connect</span>
                </button>
              </div>
            )}

            {mode === 'QR' ? (
              <div className="space-y-4 text-center">
                <div className="relative mx-auto w-52 h-52 rounded-2xl bg-white p-3 flex items-center justify-center shadow-lg">
                  {qrLoading ? (
                    <RefreshCw className="w-7 h-7 text-[#000000] animate-spin" />
                  ) : qrSession?.qrDataUrl ? (
                    <img
                      src={qrSession.qrDataUrl}
                      alt="Nepefy QR Login Code"
                      className={`w-full h-full object-contain ${qrExpired ? 'opacity-20 blur-[1px]' : ''}`}
                    />
                  ) : null}

                  {qrExpired && (
                    <button
                      type="button"
                      onClick={loadQrSession}
                      className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#000000]/80 text-[#E2E2EA] rounded-2xl text-xs font-bold"
                    >
                      <RefreshCw className="w-5 h-5 text-[#F0B90B]" />
                      <span>QR Expired · Tap to Refresh</span>
                    </button>
                  )}
                </div>

                {qrSession && !qrExpired && (
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#171717] border border-[#262626]">
                      <span className="text-xs text-[#9B8F79]">Pair Code:</span>
                      <span className="text-sm font-bold font-mono-tabular tracking-[0.2em] text-[#F0B90B]">
                        {qrSession.pairCode}
                      </span>
                    </div>
                    <p className="text-xs text-[#9B8F79]">
                      Scan with your logged-in Mobile or Desktop app · Expires in{' '}
                      <span className="font-mono-tabular text-[#E2E2EA]">
                        {Math.floor(qrSecondsLeft / 60)}:{String(qrSecondsLeft % 60).padStart(2, '0')}
                      </span>
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={loadQrSession}
                  disabled={qrLoading}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9B8F79] hover:text-[#F0B90B]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${qrLoading ? 'animate-spin' : ''}`} />
                  <span>Generate New QR Code</span>
                </button>

                <div className="pt-3 border-t border-[#262626] space-y-2 text-left">
                  <div className="text-xs text-[#9B8F79] text-center">
                    Or enter the 6-digit Connect Code from your logged-in device:
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={claimCodeInput}
                      onChange={(e) => setClaimCodeInput(e.target.value.replace(/\D/g, ''))}
                      placeholder="6-digit code"
                      className="flex-1 h-10 px-3 text-center text-sm font-mono-tabular tracking-[0.2em] bg-[#171717] border border-[#262626] focus:border-[#F0B90B] rounded-lg text-[#E2E2EA] placeholder-[#9B8F79] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={claimBusy || claimCodeInput.length !== 6}
                      onClick={async () => {
                        setClaimBusy(true);
                        setError(null);
                        try {
                          const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/qr/claim', {
                            method: 'POST',
                            body: JSON.stringify({ pairCode: claimCodeInput }),
                          });
                          setStoredToken(res.token);
                          onAuthenticated(res.user);
                        } catch (err: any) {
                          setError(err.message || 'Invalid or expired connect code.');
                        } finally {
                          setClaimBusy(false);
                        }
                      }}
                      className="h-10 px-4 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-50 text-[#000000] text-xs font-bold whitespace-nowrap"
                    >
                      {claimBusy ? 'Connecting...' : 'Connect'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
            <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
              {mode === 'CLAIM_ADMIN' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Administrator Name</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="Master Administrator"
                        className="w-full h-11 lg:h-10 pl-9 pr-3 text-sm bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Admin Email Address</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@yourdomain.com"
                        className="w-full h-11 lg:h-10 pl-9 pr-3 text-sm bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                      Strong Admin Password
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showAdminPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        maxLength={72}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="8+ chars (Aa1!)"
                        className="w-full h-11 lg:h-10 pl-9 pr-10 text-sm bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((v) => !v)}
                        aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9B8F79] hover:text-[#E2E2EA] cursor-pointer"
                      >
                        {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-xs text-[#9B8F79] mt-1">
                      Include uppercase, lowercase, number, and special symbol. Locks permanently after setup.
                    </p>
                  </div>
                </>
              ) : mode === 'LOGIN' ? (
                needs2fa ? (
                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                      6-Digit Authenticator Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="\d{6}"
                      maxLength={6}
                      required
                      autoFocus
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full h-11 lg:h-10 px-3 text-base font-mono-tabular tracking-[0.28em] text-center bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                    <p className="text-[11px] text-[#9B8F79] mt-2">
                      Sign in completes automatically once all 6 digits are entered.
                    </p>
                  </div>
                ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Email Address</label>
                    <div className="relative nepefy-field-shell rounded-2xl">
                      <Mail className="w-4 h-4 text-[#9B8F79] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onFocus={() => setEmailFocused(true)}
                        onBlur={() => setEmailFocused(false)}
                        aria-label="Email Address"
                        className="w-full h-13 lg:h-10 pl-10 pr-4 text-base lg:text-sm bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border-0 rounded-[15px] focus:outline-none focus:ring-0"
                      />
                      <TypingPlaceholder
                        phrases={EMAIL_TYPING_PLACEHOLDERS}
                        focused={emailFocused}
                        value={email}
                        className="left-10 right-4"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-[#D3C5AC]">Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetEmail(email.trim());
                          setCodePreview(null);
                          setError(null);
                          setInfoNotice(null);
                          setMode('FORGOT');
                        }}
                        className="text-xs font-medium text-[#F0B90B] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative nepefy-field-shell rounded-2xl">
                      <KeyRound className="w-4 h-4 text-[#9B8F79] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        minLength={6}
                        maxLength={72}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        aria-label="Password"
                        className="w-full h-13 lg:h-10 pl-10 pr-11 text-base lg:text-sm bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border-0 rounded-[15px] focus:outline-none focus:ring-0"
                      />
                      <TypingPlaceholder
                        phrases={PASSWORD_TYPING_PLACEHOLDERS}
                        focused={passwordFocused}
                        value={password}
                        className="left-10 right-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9B8F79] hover:text-[#E2E2EA] cursor-pointer z-10"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </>
                )
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Registered Email</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="name@domain.com"
                        className="w-full h-11 lg:h-10 pl-9 pr-3 text-sm bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                      />
                    </div>
                  </div>

                  {mode === 'RESET' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                          6-Digit Recovery Code
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="\d{6}"
                          maxLength={6}
                          required
                          value={resetCode}
                          onChange={(e) => setResetCode(e.target.value.replace(/\D/g, ''))}
                          placeholder="000000"
                          className="w-full h-11 lg:h-10 px-3 text-sm font-mono-tabular tracking-[0.22em] text-center bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                          New Password (Min 6 characters)
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type={showNewPassword ? 'text' : 'password'}
                            minLength={6}
                            maxLength={72}
                            required
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Enter new password"
                            className="w-full h-11 lg:h-10 pl-9 pr-10 text-sm bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((v) => !v)}
                            aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9B8F79] hover:text-[#E2E2EA] cursor-pointer"
                          >
                            {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 lg:h-10.5 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-sm font-bold rounded-xl lg:rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <span>
                  {loading
                    ? needs2fa
                      ? 'Verifying...'
                      : 'Please wait...'
                    : mode === 'CLAIM_ADMIN'
                    ? 'Create Master Admin'
                    : mode === 'LOGIN'
                    ? needs2fa
                      ? 'Verify & Sign In'
                      : 'Sign In'
                    : mode === 'FORGOT'
                    ? 'Send Recovery Code'
                    : 'Reset Password'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {mode === 'LOGIN' && !needs2fa && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setInfoNotice(null);
                    setScanOpen(true);
                  }}
                  className="w-full h-12 lg:h-10.5 rounded-xl lg:rounded-lg border border-[#262626] bg-[#171717] hover:border-[#F0B90B]/50 text-sm font-semibold text-[#E2E2EA] transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <ScanLine className="w-4 h-4 text-[#F0B90B]" />
                  <span>Scan QR Code to Sign In</span>
                </button>
              )}
            </form>
            )}

            {mode !== 'LOGIN' ? (
              <div className="mt-5 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setMode('LOGIN');
                    setError(null);
                    setInfoNotice(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F0B90B] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            ) : (
              <div className="mt-6 text-center text-xs text-[#9B8F79] lg:pt-5 lg:border-t lg:border-[#262626]">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={onGoSignup}
                  className="font-semibold text-[#F0B90B] hover:underline cursor-pointer"
                >
                  Create account
                </button>
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[#9B8F79]">
            <button
              type="button"
              onClick={() => {
                setLegalTab('TERMS');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline cursor-pointer"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('PRIVACY');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline cursor-pointer"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('RISK');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline cursor-pointer"
            >
              Risk Disclosure
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('AML');
                setLegalOpen(true);
              }}
              className="hover:text-[#F0B90B] hover:underline cursor-pointer"
            >
              AML &amp; KYC
            </button>
          </div>

          {(() => {
            const installedVersion = getInstalledAppVersion();
            const onAndroidApp = isInstalledAndroidApp();
            const latest = (latestAppVersion || '').trim();
            const updateAvailable = hasNewerAppVersion(installedVersion, latest);
            const handleUpdate = () => {
              if (triggerNativeUpdateCheck()) return;
              if (apkDownloadUrl) window.open(apkDownloadUrl, '_blank', 'noopener,noreferrer');
            };
            return (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-[#9B8F79]">
                <span className="font-medium">Nepefy Exchange</span>
                <span className="text-[#4A4D55]">•</span>
                <span className="font-mono-tabular font-semibold text-[#D3C5AC]">
                  {onAndroidApp
                    ? `App ${installedVersion ? `v${installedVersion}` : ''}`.trim()
                    : 'Web App'}
                </span>
                {onAndroidApp && updateAvailable ? (
                  <button
                    type="button"
                    onClick={handleUpdate}
                    className="font-semibold text-[#F0B90B] hover:text-[#FFD87F] underline underline-offset-2"
                  >
                    Update to v{latest}
                  </button>
                ) : onAndroidApp && latest ? (
                  <span className="text-[#3FE397]">• Up to date</span>
                ) : null}
              </div>
            );
          })()}
        </div>
        </main>

        <LegalDocsModal open={legalOpen} initialTab={legalTab} onClose={() => setLegalOpen(false)} />
      </div>

      <QrScannerModal
        open={scanOpen}
        title="Scan QR to Sign In"
        subtitle="Scan the QR code shown on a device where you are already signed in."
        onClose={() => setScanOpen(false)}
        onResult={handleScannedLogin}
      />
    </div>
  );
};
