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
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#0a0a0a] border border-[#262626] rounded-xl max-w-md w-full max-h-[calc(100dvh-1.5rem)] overflow-y-auto p-5 sm:p-6 space-y-5 shadow-2xl my-auto"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#262626] pb-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#F0B90B] shrink-0" />
            <div>
              <h3 className="text-base font-semibold text-[#E2E2EA]">{title}</h3>
              <p className="text-xs text-[#9B8F79] mt-0.5">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA] rounded-md"
            aria-label="Close security verification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b] text-xs px-3.5 py-2.5 rounded-lg">
            {error}
          </div>
        )}

        {missingRequired2fa ? (
          <div className="space-y-4">
            <div className="border border-[#F0B90B]/30 bg-[#F0B90B]/10 text-[#F0B90B] text-xs px-3.5 py-3 rounded-lg leading-relaxed">
              2FA Authenticator is not enabled on your account yet. To set, update, or remove a payment method, please enable 6-digit 2FA Verification first.
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] rounded-lg transition-colors whitespace-nowrap"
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
                  className="px-4 py-2 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] rounded-lg transition-colors whitespace-nowrap"
                >
                  Setup 2FA Authenticator
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {!authenticatorEnabled && (
              <div className="border border-[#F0B90B]/25 bg-[#F0B90B]/10 text-[#E2E2EA] text-xs px-3.5 py-2.5 rounded-lg">
                Authenticator is not enabled yet. Confirm with your Account Password, or activate Authenticator in{' '}
                <span className="font-semibold text-[#F0B90B]">Profile &amp; Security → Authenticator</span>.
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3">
              {authenticatorEnabled ? (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#D3C5AC] mb-1.5">
                    <Smartphone className="w-3.5 h-3.5 text-[#F0B90B]" />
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
                    className="w-full h-11 px-3 text-lg font-mono-tabular tracking-[0.35em] text-center bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder:text-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B] focus:ring-1 focus:ring-[#F0B90B]"
                  />
                </div>
              ) : (
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[#D3C5AC] mb-1.5">
                    <Lock className="w-3.5 h-3.5 text-[#9B8F79]" />
                    <span>Account Password</span>
                  </label>
                  <input
                    type="password"
                    autoFocus
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter account password"
                    className="w-full h-11 px-3 text-sm bg-[#171717] border border-[#262626] text-[#E2E2EA] placeholder:text-[#9B8F79] rounded-lg focus:outline-none focus:border-[#F0B90B] focus:ring-1 focus:ring-[#F0B90B]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy || (authenticatorEnabled ? totpCode.length !== 6 : password.length === 0)}
                className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-50 text-[#000000] text-xs font-bold rounded-lg transition-colors"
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
