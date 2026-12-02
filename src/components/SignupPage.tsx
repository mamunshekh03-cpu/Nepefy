import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Mail,
  RefreshCw,
  User,
  X,
} from 'lucide-react';
import { apiFetch, setStoredToken } from '../lib/api';
import type { PlatformSettings, UserProfile } from '../types';
import { NepefyLogo, NepefyMark } from './NepefyLogo';
import { LegalDocsModal, type LegalDocTab } from './LegalDocsModal';

interface SignupPageProps {
  onAuthenticated: (user: UserProfile) => void;
  onBackHome: () => void;
  onGoLogin: () => void;
}

export const SignupPage: React.FC<SignupPageProps> = ({
  onAuthenticated,
  onBackHome,
  onGoLogin,
}) => {
  const initialRef =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('ref')?.trim() || '' : '';

  const [step, setStep] = useState<1 | 2>(1);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [referralCode, setReferralCode] = useState(initialRef);

  const [signupOtp, setSignupOtp] = useState('');
  const [signupOtpPreview, setSignupOtpPreview] = useState<string | null>(null);
  const [otpSentEmail, setOtpSentEmail] = useState<string | null>(null);
  const [otpBlocked, setOtpBlocked] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);

  const [publicSettings, setPublicSettings] = useState<PlatformSettings | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab>('TERMS');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ settings: PlatformSettings }>('/api/public/settings')
      .then((res) => setPublicSettings(res.settings))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  const requestSignupOtp = async (targetEmail: string): Promise<boolean> => {
    setSendingOtp(true);
    setError(null);
    setInfoNotice(null);
    try {
      const res = await apiFetch<{ message: string; verificationCodePreview?: string }>('/api/auth/send-signup-otp', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      setOtpCooldown(60);
      setOtpSentEmail(targetEmail);
      setOtpBlocked(false);
      setSignupOtpPreview(res.verificationCodePreview || null);
      setSignupOtp('');
      setInfoNotice(res.message);
      return true;
    } catch (err: any) {
      setError(err.message || 'Could not send verification code');
      return false;
    } finally {
      setSendingOtp(false);
    }
  };

  const handleStepOneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 80) {
      setError('Full name must be between 2 and 80 characters.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6 || password.length > 72) {
      setError('Password must be between 6 and 72 characters.');
      return;
    }

    if (otpSentEmail === cleanEmail && !otpBlocked) {
      setStep(2);
      return;
    }

    const sent = await requestSignupOtp(cleanEmail);
    if (sent) {
      setStep(2);
    }
  };

  const handleResendOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || sendingOtp || (!otpBlocked && otpCooldown > 0)) return;
    await requestSignupOtp(cleanEmail);
  };

  const handleStepTwoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const otpClean = signupOtp.trim();
    if (!/^\d{6}$/.test(otpClean)) {
      setError('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token?: string; user?: UserProfile }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          full_name: fullName.trim(),
          password,
          otp_code: otpClean,
          referral_code: referralCode.trim() || undefined,
        }),
      });
      if (res.token && res.user) {
        setStoredToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: any) {
      const msg = err.message || 'Account creation failed';
      if (msg.toLowerCase().includes('blocked') || msg.toLowerCase().includes('inactive')) {
        setOtpBlocked(true);
        setSignupOtp('');
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#111319] text-[#E2E2EA] flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Institutional Onboarding Panel (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 bg-[#1D1F26] border-r border-[#33353B] p-10 xl:p-14 flex-col justify-between relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#F0B90B]/10 blur-[110px]"
        />
        <div className="relative z-10">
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
              Open Your Multi-Currency Exchange Account
            </h2>
            <p className="text-sm text-[#9B8F79] leading-relaxed">
              Verify your email once to unlock instant Spot markets, escrow P2P liquidity, fixed-APR
              staking vaults, and principal-safe presale allocations.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-[#33353B] bg-[#191B21] p-5 text-xs text-[#D3C5AC]">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
              <span>Email OTP verification &amp; encrypted session security</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
              <span>Instant Claimable Yield sweep into Main Balance</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#3FE397] shrink-0 mt-0.5" />
              <span>Milestone USDT referral rewards &amp; 24/7 Support Chat</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-[#9B8F79]">
          © {new Date().getFullYear()} Nepefy Exchange · Built for Global Traders
        </div>
      </aside>

      {/* Right Focused Registration Workspace */}
      <div className="lg:col-span-7 flex-1 flex flex-col justify-between">
        <header className="px-4 sm:px-6 lg:px-10 h-14 lg:h-16 flex items-center justify-between lg:justify-end gap-4">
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
            className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#9B8F79] hover:text-[#E2E2EA] bg-[#282A30] border border-[#33353B] hover:bg-[#33353B] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>

          <button
            type="button"
            onClick={onGoLogin}
            className="lg:hidden inline-flex min-h-[44px] items-center gap-1.5 px-3.5 rounded-full bg-[#1D1F26] border border-[#33353B]/70 text-xs font-semibold text-[#F0B90B] active:opacity-80"
          >
            <span>Log In</span>
          </button>
        </header>

        <main className="flex-1 flex items-start lg:items-center justify-center px-4 pt-2 pb-8 lg:py-10">
          <div className="w-full max-w-[440px]">
            <div className="lg:bg-[#191B21] lg:border lg:border-[#33353B] lg:rounded-2xl p-1 sm:p-4 lg:p-8 lg:shadow-2xl">
              <div className="mb-6 text-center lg:text-left">
                <div className="lg:hidden flex justify-center mb-3.5">
                  <div className="relative w-12 h-12 rounded-2xl bg-[#191B21] border border-[#33353B] flex items-center justify-center shadow-md">
                    <div className="absolute inset-0 rounded-2xl bg-gradient-to-tr from-[#F0B90B]/20 via-transparent to-[#FFD87F]/10 pointer-events-none" />
                    <NepefyMark size={30} />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#F0B90B]">
                    Step {step} of 2 · {step === 1 ? 'Account details' : 'Verify email'}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 w-20">
                    <div className="h-1 rounded-full bg-[#F0B90B] transition-colors" />
                    <div className={`h-1 rounded-full transition-colors ${step === 2 ? 'bg-[#F0B90B]' : 'bg-[#33353B]'}`} />
                  </div>
                </div>

                <h1 className="text-2xl font-bold tracking-tight text-[#E2E2EA]">
                  {step === 1 ? 'Create Account' : 'Verify your email'}
                </h1>
              <p className="text-xs sm:text-sm text-[#9B8F79] mt-1.5">
                {step === 1
                  ? 'Get started with Nepefy in under two minutes.'
                  : `Enter the 6-digit code sent to ${email.trim().toLowerCase()}`}
              </p>
            </div>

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
              <div className="mb-5 border border-[#F6465D]/40 bg-[#F6465D]/12 text-[#F6465D] text-xs px-3.5 py-2.5 rounded-lg">
                {error}
              </div>
            )}

            {step === 2 && infoNotice && !otpBlocked && (
              <div className="mb-5 border border-[#3FE397]/40 bg-[#3FE397]/12 text-[#3FE397] text-xs px-3.5 py-2.5 rounded-lg space-y-1.5">
                <div className="flex items-start gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#3FE397] mt-0.5" />
                  <span>{infoNotice}</span>
                </div>
                {signupOtpPreview && (
                  <div className="font-mono-tabular text-xs bg-[#111319] border border-[#3FE397]/30 rounded px-2.5 py-1 inline-block text-[#E2E2EA]">
                    Verification OTP:{' '}
                    <strong className="tracking-widest text-[#F0B90B]">{signupOtpPreview}</strong>
                  </div>
                )}
              </div>
            )}

            {step === 1 ? (
              <form onSubmit={handleStepOneSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Full Name</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter your full name"
                      className="w-full h-11 lg:h-10 pl-9 pr-3 text-sm bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@domain.com"
                      className="w-full h-11 lg:h-10 pl-9 pr-3 text-sm bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                    Password <span className="text-[#9B8F79] font-normal">(Min 6 characters)</span>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      minLength={6}
                      maxLength={72}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a password"
                      className="w-full h-11 lg:h-10 pl-9 pr-10 text-sm bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#9B8F79] hover:text-[#E2E2EA] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                    Referral Code <span className="text-[#9B8F79] font-normal">(Optional)</span>
                  </label>
                  <div className="relative">
                    <Gift className="w-4 h-4 text-[#9B8F79] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="Optional referral code"
                      className="w-full h-11 lg:h-10 pl-9 pr-3 text-sm font-mono-tabular bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={sendingOtp}
                  className="w-full h-12 lg:h-10.5 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold rounded-xl lg:rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span>{sendingOtp ? 'Sending Verification Code...' : 'Continue'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleStepTwoSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    autoFocus
                    value={signupOtp}
                    onChange={(e) => setSignupOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full h-11 px-3 text-base font-mono-tabular tracking-[0.28em] text-center bg-[#282A30] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                  <div className="mt-2.5 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setStep(1);
                      }}
                      className="inline-flex items-center gap-1 text-[#9B8F79] hover:text-[#E2E2EA] font-medium cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Edit details</span>
                    </button>

                    <button
                      type="button"
                      disabled={sendingOtp || (!otpBlocked && otpCooldown > 0)}
                      onClick={handleResendOtp}
                      className="inline-flex items-center gap-1 text-[#F0B90B] hover:text-[#FFD87F] disabled:text-[#9B8F79] font-semibold cursor-pointer disabled:cursor-not-allowed"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${sendingOtp ? 'animate-spin' : ''}`} />
                      <span>
                        {sendingOtp
                          ? 'Sending...'
                          : !otpBlocked && otpCooldown > 0
                            ? `Resend in ${otpCooldown}s`
                            : 'Resend code'}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || signupOtp.trim().length !== 6}
                  className="w-full h-12 lg:h-10.5 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold rounded-xl lg:rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span>{loading ? 'Creating Account...' : 'Verify & Create Account'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            <div className="mt-6 pt-5 border-t border-[#33353B] text-center text-xs text-[#9B8F79]">
              Already have an account?{' '}
              <button
                type="button"
                onClick={onGoLogin}
                className="font-semibold text-[#F0B90B] hover:underline cursor-pointer"
              >
                Sign in
              </button>
            </div>

            {/* Mobile security reassurance (mirrors desktop showcase) */}
            <div className="lg:hidden mt-6 space-y-2 rounded-2xl border border-[#1F232D] bg-[#181A20] p-3.5 text-xs text-[#94A3B8]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#3FE397]" />
                <span>Email OTP verification &amp; encrypted session security</span>
              </div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#3FE397]" />
                <span>Milestone USDT referral rewards &amp; 24/7 support</span>
              </div>
            </div>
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
        </div>
        </main>

        <LegalDocsModal open={legalOpen} initialTab={legalTab} onClose={() => setLegalOpen(false)} />
      </div>
    </div>
  );
};
