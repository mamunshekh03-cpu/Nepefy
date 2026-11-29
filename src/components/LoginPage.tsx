import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, AlertTriangle, CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck, User } from 'lucide-react';
import { apiFetch, setStoredToken } from '../lib/api';
import type { PlatformSettings, UserProfile } from '../types';
import { NepefyLogo, NepefyMark } from './NepefyLogo';
import { LegalDocsModal, type LegalDocTab } from './LegalDocsModal';

interface LoginPageProps {
  onAuthenticated: (user: UserProfile) => void;
  onBackHome: () => void;
  onGoSignup: () => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  onAuthenticated,
  onBackHome,
  onGoSignup,
}) => {
  const [mode, setMode] = useState<'LOGIN' | 'FORGOT' | 'RESET' | 'CLAIM_ADMIN'>('LOGIN');
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [adminName, setAdminName] = useState('Master Administrator');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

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
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#EAECEF] flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Institutional Brand Showcase Panel (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 bg-[#12161C] border-r border-[#2B3139] p-10 xl:p-14 flex-col justify-between relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#F7A600]/10 blur-[110px]"
        />
        <div className="relative z-10 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackHome}
            className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F7A600] rounded cursor-pointer"
            aria-label="Back to Nepefy Home"
          >
            <NepefyLogo size="md" />
          </button>
        </div>

        <div className="relative z-10 space-y-6 my-auto py-8">
          <div className="space-y-3">
            <h2 className="text-3xl font-bold tracking-tight text-[#EAECEF] leading-tight">
              Unified Spot Trading, P2P Escrow &amp; Vault Custody
            </h2>
            <p className="text-sm text-[#848E9C] leading-relaxed">
              Sign in to access live WebSocket orderbooks, instant fiat P2P settlement, and automated
              fixed-APR staking payouts.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="rounded-xl bg-[#161A1E] border border-[#2B3139] p-3.5">
              <div className="text-lg font-bold font-mono-tabular text-[#F7A600]">30+</div>
              <div className="text-[11px] text-[#848E9C] mt-0.5">USDT Spot Pairs</div>
            </div>
            <div className="rounded-xl bg-[#161A1E] border border-[#2B3139] p-3.5">
              <div className="text-lg font-bold font-mono-tabular text-[#0ECB81]">25% APR</div>
              <div className="text-[11px] text-[#848E9C] mt-0.5">Staking Vaults</div>
            </div>
            <div className="rounded-xl bg-[#161A1E] border border-[#2B3139] p-3.5">
              <div className="text-lg font-bold font-mono-tabular text-[#EAECEF]">TOTP 2FA</div>
              <div className="text-[11px] text-[#848E9C] mt-0.5">Hardware Security</div>
            </div>
          </div>

          <div className="rounded-xl border border-[#2B3139] bg-[#161A1E] p-4 space-y-2.5 text-xs text-[#B7BDC6]">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0ECB81] shrink-0" />
              <span>Isolated Main Liquidity &amp; Claimable Yield Custody</span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0ECB81] shrink-0" />
              <span>15-Minute Escrow Protected Local Fiat P2P Market</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-[#848E9C]">
          © {new Date().getFullYear()} Nepefy Exchange · Real-Time Institutional Ledger
        </div>
      </aside>

      {/* Right Focused Auth Workspace */}
      <div className="lg:col-span-7 flex-1 flex flex-col justify-between">
        <header className="border-b border-[#2B3139] bg-[#161A1E] lg:bg-transparent lg:border-b-0 px-6 lg:px-10 h-16 flex items-center justify-between lg:justify-end gap-6">
          <button
            type="button"
            onClick={onBackHome}
            className="lg:hidden text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F7A600] rounded cursor-pointer"
            aria-label="Back to Nepefy Home"
          >
            <NepefyLogo size="sm" showTagline={false} />
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#848E9C] hover:text-[#EAECEF] bg-[#1E2329] border border-[#2B3139] hover:bg-[#252A32] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-8 lg:py-10">
          <div className="w-full max-w-[440px]">
            <div className="bg-[#161A1E] border border-[#2B3139] rounded-2xl p-7 sm:p-8 shadow-2xl">
              <div className="mb-6">
                <div className="lg:hidden flex justify-center mb-4">
                  <NepefyMark size={38} />
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#EAECEF]">
                {mode === 'CLAIM_ADMIN'
                  ? 'Claim Master Admin'
                  : mode === 'LOGIN'
                  ? 'Sign in to Nepefy'
                  : mode === 'FORGOT'
                  ? 'Reset your password'
                  : 'Enter recovery code'}
              </h1>
              <p className="text-xs text-[#848E9C] mt-1.5">
                {mode === 'CLAIM_ADMIN'
                  ? 'Set the initial Master Administrator credentials for this deployment.'
                  : mode === 'LOGIN'
                  ? 'Enter your email and password to continue.'
                  : mode === 'FORGOT'
                  ? 'We will send a 6-digit recovery code to your email.'
                  : 'Verify the 6-digit code and choose a new password.'}
              </p>
            </div>

            {needsAdminSetup && mode === 'LOGIN' && (
              <div className="mb-5 border border-[#F7A600]/30 bg-[#F7A600]/10 text-[#EAECEF] text-xs px-3.5 py-3 rounded-lg flex items-center justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[#F7A600] mt-0.5" />
                  <div>
                    <div className="font-semibold">Fresh Deployment Setup</div>
                    <p className="text-[#848E9C] mt-0.5">No Master Admin claimed yet.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setInfoNotice(null);
                    setMode('CLAIM_ADMIN');
                  }}
                  className="px-2.5 py-1.5 bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] font-bold rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Setup Admin
                </button>
              </div>
            )}

            {publicSettings?.maintenanceMode && (
              <div className="mb-5 border border-[#F7A600]/30 bg-[#F7A600]/10 text-[#EAECEF] text-xs px-3.5 py-2.5 rounded-lg flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#F7A600] mt-0.5" />
                <div>
                  <div className="font-semibold text-[#F7A600]">Maintenance Notice</div>
                  <p className="mt-0.5 text-[#B7BDC6]">{publicSettings.maintenanceMessage}</p>
                </div>
              </div>
            )}

            {error && (
              <div className="mb-5 border border-[#F6465D]/40 bg-[#F6465D]/12 text-[#F6465D] text-xs px-3.5 py-2.5 rounded-lg">
                {error}
              </div>
            )}

            {infoNotice && (
              <div className="mb-5 border border-[#0ECB81]/40 bg-[#0ECB81]/12 text-[#0ECB81] text-xs px-3.5 py-2.5 rounded-lg space-y-1.5">
                <div className="flex items-start gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0ECB81] mt-0.5" />
                  <span>{infoNotice}</span>
                </div>
                {codePreview && (
                  <div className="font-mono-tabular text-xs bg-[#0B0E11] border border-[#0ECB81]/30 rounded px-2.5 py-1 inline-block text-[#EAECEF]">
                    Recovery Code: <strong className="tracking-widest text-[#F7A600]">{codePreview}</strong>
                  </div>
                )}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'CLAIM_ADMIN' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">Administrator Name</label>
                    <div className="relative">
                      <User className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        value={adminName}
                        onChange={(e) => setAdminName(e.target.value)}
                        placeholder="Master Administrator"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">Admin Email Address</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        value={adminEmail}
                        onChange={(e) => setAdminEmail(e.target.value)}
                        placeholder="admin@yourdomain.com"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">
                      Strong Admin Password
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showAdminPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        maxLength={72}
                        value={adminPassword}
                        onChange={(e) => setAdminPassword(e.target.value)}
                        placeholder="8+ chars (Aa1!)"
                        className="w-full h-10 pl-9 pr-10 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword((v) => !v)}
                        aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#848E9C] hover:text-[#EAECEF] cursor-pointer"
                      >
                        {showAdminPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                    <p className="text-[11px] text-[#848E9C] mt-1">
                      Include uppercase, lowercase, number, and special symbol. Locks permanently after setup.
                    </p>
                  </div>
                </>
              ) : mode === 'LOGIN' ? (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">Email Address</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@domain.com"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-medium text-[#B7BDC6]">Password</label>
                      <button
                        type="button"
                        onClick={() => {
                          setResetEmail(email.trim());
                          setCodePreview(null);
                          setError(null);
                          setInfoNotice(null);
                          setMode('FORGOT');
                        }}
                        className="text-xs font-medium text-[#F7A600] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        minLength={6}
                        maxLength={72}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className="w-full h-10 pl-9 pr-10 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#848E9C] hover:text-[#EAECEF] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {needs2fa && (
                    <div className="bg-[#F7A600]/10 border border-[#F7A600]/30 rounded-lg p-3.5 space-y-2">
                      <label className="block text-xs font-semibold text-[#F7A600]">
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
                        className="w-full h-10 px-3 text-sm font-mono-tabular tracking-[0.22em] text-center bg-[#1E2329] text-[#EAECEF] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                      />
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">Registered Email</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={resetEmail}
                        onChange={(e) => setResetEmail(e.target.value)}
                        placeholder="name@domain.com"
                        className="w-full h-10 pl-9 pr-3 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                      />
                    </div>
                  </div>

                  {mode === 'RESET' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">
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
                          className="w-full h-10 px-3 text-sm font-mono-tabular tracking-[0.22em] text-center bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">
                          New Password (Min 6 characters)
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type={showNewPassword ? 'text' : 'password'}
                            minLength={6}
                            maxLength={72}
                            required
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Enter new password"
                            className="w-full h-10 pl-9 pr-10 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((v) => !v)}
                            aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#848E9C] hover:text-[#EAECEF] cursor-pointer"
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
                className="w-full h-10.5 bg-[#F7A600] hover:bg-[#FFB82E] disabled:opacity-60 text-[#0B0E11] text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : mode === 'CLAIM_ADMIN'
                    ? 'Create Master Admin'
                    : mode === 'LOGIN'
                    ? 'Sign In'
                    : mode === 'FORGOT'
                    ? 'Send Recovery Code'
                    : 'Reset Password'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            {mode !== 'LOGIN' ? (
              <div className="mt-5 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setMode('LOGIN');
                    setError(null);
                    setInfoNotice(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F7A600] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Sign In</span>
                </button>
              </div>
            ) : (
              <div className="mt-6 pt-5 border-t border-[#2B3139] text-center text-xs text-[#848E9C]">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={onGoSignup}
                  className="font-semibold text-[#F7A600] hover:underline cursor-pointer"
                >
                  Create account
                </button>
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-[#848E9C]">
            <button
              type="button"
              onClick={() => {
                setLegalTab('TERMS');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('PRIVACY');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('RISK');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
            >
              Risk Disclosure
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('AML');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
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
