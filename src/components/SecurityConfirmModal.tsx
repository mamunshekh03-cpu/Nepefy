import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, Smartphone, X } from 'lucide-react';

export interface SensitiveActionAuthPayload {
  totp_code?: string;
  password?: string;
}

interface SecurityConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  authenticatorEnabled?: boolean;
  require2fa?: boolean;
  onGoTo2faSetup?: () => void;
  onClose: () => void;
  onAuthorize: (auth: SensitiveActionAuthPayload) => Promise<void>;
}

export const SecurityConfirmModal: React.FC<SecurityConfirmModalProps> = ({
  open,
  title,
  description,
  authenticatorEnabled = false,
  require2fa = false,
  onGoTo2faSetup,
  onClose,
  onAuthorize,
}) => {
  const [totpCode, setTotpCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTotpCode('');
      setPassword('');
      setError(null);
      setBusy(false);
    }
  }, [open]);

  if (!open) return null;

  const missingRequired2fa = require2fa && !authenticatorEnabled;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missingRequired2fa) return;

    if (authenticatorEnabled) {
      if (!/^\d{6}$/.test(totpCode)) {
        setError('Authenticator code must be exactly 6 numeric digits.');
        return;
      }
      setError(null);
      setBusy(true);
      try {
        await onAuthorize({ totp_code: totpCode });
      } catch (err: any) {
        setError(err?.message || 'Authenticator verification failed');
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!password) {
      setError('Enter your Account Password to confirm.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onAuthorize({ password });
    } catch (err: any) {
      setError(err?.message || 'Password verification failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      onClick={() => !busy && onClose()}
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#161A1E] border border-[#2B3139] rounded-xl max-w-md w-full p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#2B3139] pb-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#F7A600] shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-[#EAECEF]">{title}</h3>
              <p className="text-xs text-[#848E9C] mt-0.5">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1 text-[#848E9C] hover:text-[#EAECEF] rounded-md"
            aria-label="Close security verification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="border border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D] text-xs px-3.5 py-2.5 rounded-lg">
            {error}
          </div>
        )}

        {missingRequired2fa ? (
          <div className="space-y-4">
            <div className="border border-[#F7A600]/30 bg-[#F7A600]/10 text-[#F7A600] text-xs px-3.5 py-3 rounded-lg leading-relaxed">
              2FA Authenticator is not enabled on your account yet. To set, update, or remove a payment method, please enable 6-digit 2FA Verification first.
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium border border-[#2B3139] bg-[#1E2329] hover:bg-[#252A32] text-[#EAECEF] rounded-lg transition-colors whitespace-nowrap"
              >
                Cancel
              </button>
              {onGoTo2faSetup && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoTo2faSetup();
                  }}
                  className="px-4 py-2 text-xs font-bold bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] rounded-lg transition-colors whitespace-nowrap"
                >
                  Setup 2FA Authenticator
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {!authenticatorEnabled && (
              <div className="border border-[#F7A600]/25 bg-[#F7A600]/10 text-[#EAECEF] text-xs px-3.5 py-2.5 rounded-lg">
                Authenticator is not enabled yet. Confirm with your Account Password, or activate Authenticator in{' '}
                <span className="font-semibold text-[#F7A600]">Profile &amp; Security → Authenticator</span>.
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {authenticatorEnabled ? (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#B7BDC6] mb-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#F7A600]" />
                    <span>6-Digit 2FA Authenticator Code</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    autoFocus
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full h-11 px-3 text-lg font-mono-tabular tracking-[0.35em] text-center bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] placeholder:text-[#707A8A] rounded-lg focus:outline-none focus:border-[#F7A600] focus:ring-1 focus:ring-[#F7A600]"
                  />
                </div>
              ) : (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#B7BDC6] mb-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#848E9C]" />
                    <span>Account Password</span>
                  </label>
                  <input
                    type="password"
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter account password"
                    className="w-full h-11 px-3 text-sm bg-[#1E2329] border border-[#2B3139] text-[#EAECEF] placeholder:text-[#707A8A] rounded-lg focus:outline-none focus:border-[#F7A600] focus:ring-1 focus:ring-[#F7A600]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy || (authenticatorEnabled ? totpCode.length !== 6 : password.length === 0)}
                className="w-full h-10 bg-[#F7A600] hover:bg-[#FFB82E] disabled:opacity-50 text-[#0B0E11] text-xs font-bold rounded-lg transition-colors"
              >
                {busy
                  ? 'Verifying...'
                  : authenticatorEnabled
                  ? 'Verify 2FA & Confirm'
                  : 'Verify Password & Confirm'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
