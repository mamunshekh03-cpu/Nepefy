import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, QrCode, RefreshCw, ScanLine, ShieldCheck, X } from 'lucide-react';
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

// Android APK-এ নেটিভ ক্যামেরা স্ক্যানার ব্যবহার হবে (HTTP LAN-এ WebView getUserMedia কাজ করে না)।
const isAndroidApp =
  typeof window !== 'undefined' && !!(window as any).NepefyAndroid;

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
  const [handoffSecondsLeft, setHandoffSecondsLeft] = useState(300);
  // true হলে অন্য ডিভাইস কোডটি ব্যবহার করে লগইন সম্পন্ন করেছে।
  const [handoffClaimed, setHandoffClaimed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  // একই handoff সেশন বারবার রিফ্রেশ না করার জন্য (expiry-তে একবারই auto-rotate)।
  const handoffAutoRefreshRef = useRef<string | null>(null);
  // onClose প্রতি render-এ নতুন function হতে পারে; auto-close timer স্থির রাখতে ref।
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // মোবাইলের ক্যামেরা দিয়ে অন্য ডিভাইসের QR পড়ে সেটি অনুমোদন করা (Binance/Bybit স্টাইল)।
  useEffect(() => {
    if (!scanning) return;
    let cancelled = false;
    let raf: number | null = null;
    let stream: MediaStream | null = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const start = async () => {
      try {
        const { default: jsQR } = await import('jsqr');
        if (cancelled) return;
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
        });
        stream = media;
        const video = videoRef.current;
        if (cancelled || !video) {
          media.getTracks().forEach((track) => track.stop());
          stream = null;
          return;
        }
        video.srcObject = media;
        await video.play().catch(() => {});

        const tick = () => {
          if (cancelled) return;
          const el = videoRef.current;
          if (el && ctx && el.readyState === el.HAVE_ENOUGH_DATA && el.videoWidth > 0) {
            canvas.width = el.videoWidth;
            canvas.height = el.videoHeight;
            ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
            const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const decoded = jsQR(frame.data, frame.width, frame.height, {
              inversionAttempts: 'dontInvert',
            });
            if (decoded?.data) {
              const parsed = parseQrPayload(decoded.data);
              if (parsed) {
                setStatusMsg(null);
                setPendingPair(parsed);
                setScanning(false);
                return;
              }
              setScanError(
                'This is not a Nepefy sign-in QR. On the other device open Log In → QR Connect, then scan the code shown there.'
              );
            }
          }
          raf = window.requestAnimationFrame(tick);
        };
        raf = window.requestAnimationFrame(tick);
      } catch {
        if (cancelled) return;
        setScanError('Camera access is required to scan a QR code. Allow camera permission and try again.');
        setScanning(false);
      }
    };

    start();

    return () => {
      cancelled = true;
      if (raf !== null) window.cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
      const el = videoRef.current;
      if (el) el.srcObject = null;
    };
  }, [scanning]);

  // Android APK নেটিভ স্ক্যানার থেকে ফলাফল গ্রহণ করা।
  useEffect(() => {
    if (!isAndroidApp) return;
    const w = window as any;
    w.__nepefyQrResult = (text: string) => {
      const parsed = parseQrPayload(text);
      if (parsed) {
        setStatusMsg(null);
        setScanError(null);
        setPendingPair(parsed);
      } else {
        setScanError(
          'This is not a Nepefy sign-in QR. On the other device open Log In → QR Connect, then scan the code shown there.'
        );
      }
    };
    w.__nepefyQrError = (msg: string) => {
      setScanError(msg || 'QR scan was cancelled.');
    };
    return () => {
      delete w.__nepefyQrResult;
      delete w.__nepefyQrError;
    };
  }, []);

  const startScan = () => {
    setScanError(null);
    setStatusMsg(null);
    if (isAndroidApp) {
      try {
        (window as any).NepefyAndroid.scanQr();
      } catch {
        setScanError('Unable to open camera. Grant camera permission and try again.');
      }
    } else {
      setScanning(true);
    }
  };

  const loadHandoffQr = async () => {
    setHandoffLoading(true);
    setStatusMsg(null);
    setHandoffClaimed(false);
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
    if (!open) {
      setScanning(false);
      setScanError(null);
      return;
    }
    // Recipient QR scanner (Android) global handler delete করে থাকলে পুনরায় নিবন্ধন।
    if (isAndroidApp) {
      const w = window as any;
      w.__nepefyQrResult = (text: string) => {
        const parsed = parseQrPayload(text);
        if (parsed) {
          setStatusMsg(null);
          setScanError(null);
          setPendingPair(parsed);
        } else {
          setScanError(
            'This is not a Nepefy sign-in QR. On the other device open Log In → QR Connect, then scan the code shown there.'
          );
        }
      };
      w.__nepefyQrError = (msg: string) => {
        setScanError(msg || 'QR scan was cancelled.');
      };
    }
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
    if (!open || pendingPair || !handoff || handoffClaimed) return;
    const t = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((handoff.expiresAt - Date.now()) / 1000));
      setHandoffSecondsLeft(left);
      // QR এক্সপায়ার হলে নিজে থেকেই নতুন কোড তৈরি হয়, যাতে অন্য ডিভাইস
      // স্ক্যান করার সময় কোড কখনো মৃত (expired) না থাকে।
      if (left <= 0 && handoffAutoRefreshRef.current !== handoff.sessionId && document.visibilityState === 'visible') {
        handoffAutoRefreshRef.current = handoff.sessionId;
        void loadHandoffQr();
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [open, pendingPair, handoff, handoffClaimed]);

  // অন্য ডিভাইস কোডটি ব্যবহার করে লগইন করলে এখানে সাথে সাথে জানানো হয়।
  // আগে কোনো feedback ছিল না — কোড দেখানো স্ক্রিনটি বুঝতেই পারত না যে লগইন
  // সফল হয়েছে, ফলে পপআপটি খোলাই থেকে যেত।
  useEffect(() => {
    if (!open || pendingPair || !handoff || handoffClaimed) return;
    let cancelled = false;
    let timer: number | null = null;

    const poll = async () => {
      if (cancelled) return;
      if (Date.now() > handoff.expiresAt) return; // expired UI নিজেই দেখাবে
      try {
        const res = await apiFetch<{ status: string }>(
          `/api/auth/qr/status/${encodeURIComponent(handoff.sessionId)}?s=${encodeURIComponent(handoff.secret)}`
        );
        if (cancelled) return;
        if (res.status === 'CONSUMED') {
          setHandoffClaimed(true);
          setStatusMsg({ type: 'ok', text: 'Logged in on the other device. You can close this window.' });
          try {
            window.navigator.vibrate?.(60);
          } catch {
            //
          }
          return;
        }
      } catch {
        // network / pruned row — expiry পর্যন্ত আবার চেষ্টা করা হয়
      }
      if (!cancelled) timer = window.setTimeout(poll, 2500);
    };

    timer = window.setTimeout(poll, 1500);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !cancelled) void poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [open, pendingPair, handoff, handoffClaimed]);

  // সফল হওয়ার পর পপআপটি নিজে থেকেই বন্ধ হয়ে যায় (ইউজারকে Done চাপতে হয় না)।
  useEffect(() => {
    if (!open || statusMsg?.type !== 'ok') return;
    const t = window.setTimeout(() => onCloseRef.current(), 2600);
    return () => window.clearTimeout(t);
  }, [open, statusMsg]);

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
      <div className="w-full sm:max-w-md bg-[#0a0a0a] border border-[#262626] rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-3">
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
            className="w-8 h-8 rounded-full bg-[#171717] text-[#9B8F79] hover:text-[#E2E2EA] flex items-center justify-center shrink-0"
            aria-label="Close QR Connect"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {statusMsg?.type === 'err' && (
            <div className="rounded-xl border px-3.5 py-3 text-xs flex items-start gap-2.5 border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">{statusMsg.text}</div>
            </div>
          )}

          {scanning ? (
            <div className="space-y-3">
              <div className="relative mx-auto w-full max-w-[260px] aspect-square overflow-hidden rounded-2xl bg-black border border-[#262626]">
                <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-40 h-40 rounded-2xl border-2 border-[#F0B90B]/80 shadow-[0_0_0_9999px_rgba(17,19,25,0.45)]" />
                </div>
              </div>
              <p className="text-xs text-[#9B8F79] text-center leading-relaxed">
                Point your camera at the QR code on the device you want to sign in.
              </p>
              <button
                type="button"
                onClick={() => setScanning(false)}
                className="w-full h-11 rounded-xl border border-[#262626] bg-[#171717] text-xs font-semibold text-[#E2E2EA]"
              >
                Cancel Scan
              </button>
            </div>
          ) : statusMsg?.type === 'ok' ? (
            <div className="space-y-3.5 py-3 text-center">
              <div className="mx-auto w-14 h-14 rounded-full bg-[#3FE397]/15 border border-[#3FE397]/30 text-[#3FE397] flex items-center justify-center">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#E2E2EA]">Login successful</p>
                <p className="text-xs text-[#9B8F79] leading-relaxed">{statusMsg.text}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-sm font-bold"
              >
                Done
              </button>
              <p className="text-[11px] text-[#6B7280]">This window closes automatically…</p>
            </div>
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
                  className="h-11 rounded-xl border border-[#262626] bg-[#171717] text-xs font-semibold text-[#E2E2EA]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => approveWithPayload(pendingPair)}
                  className="h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] text-xs font-bold inline-flex items-center justify-center gap-1.5"
                >
                  {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>{busy ? 'Approving...' : 'Approve Login'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5 text-center">
              {scanError && (
                <div className="rounded-xl border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 px-3.5 py-3 text-xs text-left text-[#ff3b3b]">
                  {scanError}
                </div>
              )}

              <button
                type="button"
                onClick={startScan}
                className="w-full h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <ScanLine className="w-4 h-4" />
                <span>Scan QR Code</span>
              </button>

              <div className="flex items-center gap-3">
                <span className="h-px flex-1 bg-[#262626]" />
                <span className="text-xs text-[#9B8F79]">or show this code</span>
                <span className="h-px flex-1 bg-[#262626]" />
              </div>

              <div className="relative mx-auto w-52 h-52 rounded-2xl bg-white p-3 flex items-center justify-center shadow-lg">
                {handoffLoading ? (
                  <RefreshCw className="w-7 h-7 text-[#000000] animate-spin" />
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
                    className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-[#000000]/80 text-[#E2E2EA] rounded-2xl text-xs font-bold"
                  >
                    <RefreshCw className="w-5 h-5 text-[#F0B90B]" />
                    <span>QR Expired · Refresh</span>
                  </button>
                )}
              </div>

              {handoff && handoffSecondsLeft > 0 && (
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-[#171717] border border-[#262626]">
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
