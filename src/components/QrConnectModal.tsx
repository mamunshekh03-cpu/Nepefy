import React, { useEffect, useState } from 'react';
import { CheckCircle2, QrCode, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';

export interface QrPairParams {
  sessionId: string;
  secret: string;
}

interface QrConnectModalProps {
  open: boolean;
  onClose: () => void;
  initialPair?: QrPairParams | null;
  userEmail: string;
}

export function parseQrPayload(raw: string): QrPairParams | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const sessionId = url.searchParams.get('qr_pair')?.trim() || '';
    const secret = url.searchParams.get('s')?.trim() || '';
    if (sessionId && secret) return { sessionId, secret };
  } catch {
    const matchId = trimmed.match(/qr_pair=([^&\s]+)/);
    const matchSec = trimmed.match(/s=([^&\s]+)/);
    if (matchId?.[1] && matchSec?.[1]) {
      return {
        sessionId: decodeURIComponent(matchId[1]),
        secret: decodeURIComponent(matchSec[1]),
      };
    }
  }
  return null;
}

export const QrConnectModal: React.FC<QrConnectModalProps> = ({
  open,
  onClose,
  initialPair,
  userEmail,
}) => {
  const [pendingPair, setPendingPair] = useState<QrPairParams | null>(initialPair || null);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [handoff, setHandoff] = useState<{
    sessionId: string;
    secret: string;
    pairCode: string;
    qrDataUrl: string;
    expiresAt: number;
  } | null>(null);
  const [handoffLoading, setHandoffLoading] = useState(false);
  const [handoffSecondsLeft, setHandoffSecondsLeft] = useState(120);

  const loadHandoffQr = async () => {
    setHandoffLoading(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{
        sessionId: string;
        secret: string;
        pairCode: string;
        qrDataUrl: string;
        expiresAt: number;
      }>('/api/auth/qr/handoff', { method: 'POST' });
      setHandoff(res);
      setHandoffSecondsLeft(Math.max(1, Math.round((res.expiresAt - Date.now()) / 1000)));
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err.message || 'Unable to generate QR code.' });
    } finally {
      setHandoffLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (initialPair) {
      setPendingPair(initialPair);
      setStatusMsg(null);
    } else {
      setPendingPair(null);
      setStatusMsg(null);
      loadHandoffQr();
    }
  }, [initialPair, open]);

  useEffect(() => {
    if (!open || pendingPair || !handoff) return;
    const t = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((handoff.expiresAt - Date.now()) / 1000));
      setHandoffSecondsLeft(left);
    }, 1000);
    return () => window.clearInterval(t);
  }, [open, pendingPair, handoff]);

  const approveWithPayload = async (payload: { sessionId?: string; secret?: string; pairCode?: string }) => {
    if (busy) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/qr/approve', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setStatusMsg({ type: 'ok', text: res.message || 'Connected! Other device is signing in.' });
      setPendingPair(null);
    } catch (err: any) {
      setStatusMsg({ type: 'err', text: err.message || 'Failed to approve QR login.' });
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md bg-[#191B21] border border-[#33353B] rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#33353B] bg-[#1D1F26] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F0B90B]/15 border border-[#F0B90B]/30 text-[#F0B90B] flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#E2E2EA]">QR Device Connect</h3>
              <p className="text-xs text-[#9B8F79] truncate">Scan to sign in ({userEmail})</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[#282A30] text-[#9B8F79] hover:text-[#E2E2EA] flex items-center justify-center shrink-0"
            aria-label="Close QR Connect"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {statusMsg && (
            <div
              className={`rounded-xl border px-3.5 py-3 text-xs flex items-start gap-2.5 ${
                statusMsg.type === 'ok'
                  ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
                  : 'border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">{statusMsg.text}</div>
            </div>
          )}

          {statusMsg?.type === 'ok' ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FFD87F] text-[#111319] text-sm font-bold"
            >
              Done
            </button>
          ) : pendingPair ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#F0B90B]/30 bg-[#F0B90B]/10 p-4 space-y-1.5 text-xs">
                <div className="font-bold text-[#F0B90B] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Confirm Device Login</span>
                </div>
                <p className="text-[#D3C5AC] leading-relaxed">
                  Approve signing in to your account (<span className="font-semibold text-[#E2E2EA]">{userEmail}</span>) on the device displaying this QR code.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setPendingPair(null);
                    onClose();
                  }}
                  className="h-11 rounded-xl border border-[#33353B] bg-[#282A30] text-xs font-semibold text-[#E2E2EA]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => approveWithPayload(pendingPair)}
                  className="h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{busy ? 'Approving...' : 'Approve Login'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 text-center">
              <div className="relative mx-auto w-52 h-52 rounded-2xl bg-white p-3 flex items-center justify-center shadow-lg">
                {handoffLoading ? (
                  <RefreshCw className="w-7 h-7 text-[#111319] animate-spin" />
                ) : handoff?.qrDataUrl ? (
                  <img
                    src={handoff.qrDataUrl}
                    alt="Scan to sign in on Mobile or Desktop"
                    className={`w-full h-full object-contain ${handoffSecondsLeft <= 0 ? 'opacity-20 blur-[1px]' : ''}`}
                  />
                ) : null}

                {handoff && handoffSecondsLeft <= 0 && (
                  <button
                    type="button"
                    onClick={loadHandoffQr}
                    className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#111319]/80 text-[#E2E2EA] rounded-2xl text-xs font-bold"
                  >
                    <RefreshCw className="w-5 h-5 text-[#F0B90B]" />
                    <span>QR Expired · Refresh</span>
                  </button>
                )}
              </div>

              {handoff && handoffSecondsLeft > 0 && (
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#282A30] border border-[#33353B]">
                    <span className="text-xs text-[#9B8F79]">Connect Code:</span>
                    <span className="text-sm font-bold font-mono-tabular tracking-[0.2em] text-[#F0B90B]">
                      {handoff.pairCode}
                    </span>
                  </div>
                  <p className="text-xs text-[#9B8F79] leading-relaxed">
                    Scan this QR with your phone camera or enter the code on the Login screen · Expires in{' '}
                    <span className="font-mono-tabular text-[#E2E2EA]">
                      {Math.floor(handoffSecondsLeft / 60)}:{String(handoffSecondsLeft % 60).padStart(2, '0')}
                    </span>
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={loadHandoffQr}
                disabled={handoffLoading}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9B8F79] hover:text-[#F0B90B]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${handoffLoading ? 'animate-spin' : ''}`} />
                <span>Refresh QR Code</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
