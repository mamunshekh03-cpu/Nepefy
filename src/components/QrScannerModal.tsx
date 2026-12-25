import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, QrCode, ScanLine, X } from 'lucide-react';
import { useHistoryOverlay } from '../hooks/useHistoryOverlay';

interface QrScannerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onClose: () => void;
  onResult: (raw: string) => void;
}

// Android APK-এ নেটিভ ক্যামেরা স্ক্যানার ব্যবহার হবে (WebView getUserMedia নির্ভরযোগ্য নয়)।
const isAndroidApp =
  typeof window !== 'undefined' && !!(window as any).NepefyAndroid;

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  title = 'Scan QR Code',
  subtitle = 'Point your camera at the QR code.',
  onClose,
  onResult,
}) => {
  const [scanError, setScanError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const handledRef = useRef(false);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useHistoryOverlay(open, onClose, 'qr-scanner');

  useEffect(() => {
    if (open) {
      handledRef.current = false;
      setScanError(null);
    }
  }, [open]);

  const handleDecoded = (raw: string) => {
    if (!raw?.trim() || handledRef.current) return;
    handledRef.current = true;
    onResultRef.current(raw);
  };

  const openNativeScanner = () => {
    handledRef.current = false;
    setScanError(null);
    try {
      (window as any).NepefyAndroid.scanQr();
    } catch {
      setScanError('Unable to open camera. Grant camera permission and try again.');
    }
  };

  // Android APK: নেটিভ স্ক্যানারের ফলাফল গ্রহণ (modal খুললেই নেটিভ ক্যামেরা চালু)।
  useEffect(() => {
    if (!open || !isAndroidApp) return;
    const w = window as any;
    w.__nepefyQrResult = (text: string) => handleDecoded(text);
    w.__nepefyQrError = (msg: string) => {
      setScanError(msg || 'QR scan was cancelled.');
    };
    openNativeScanner();
    return () => {
      delete w.__nepefyQrResult;
      delete w.__nepefyQrError;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Web: getUserMedia + jsQR দিয়ে লাইভ স্ক্যান।
  useEffect(() => {
    if (!open || isAndroidApp) return;
    let cancelled = false;
    let raf: number | null = null;
    let stream: MediaStream | null = null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('getUserMedia unsupported');
        }
        const { default: jsQR } = await import('jsqr');
        if (cancelled) return;
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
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
              inversionAttempts: 'attemptBoth',
            });
            if (decoded?.data?.trim()) {
              handleDecoded(decoded.data);
              return;
            }
          }
          raf = window.requestAnimationFrame(tick);
        };
        raf = window.requestAnimationFrame(tick);
      } catch {
        if (cancelled) return;
        setScanError(
          'Camera access is required to scan a QR code. Allow camera permission for this site, or upload a QR code image instead.'
        );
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const decodeImageFile = async (file: File) => {
    setScanError(null);
    try {
      const { default: jsQR } = await import('jsqr');
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error('image load failed'));
          image.src = url;
        });
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new Error('canvas unavailable');
        ctx.drawImage(img, 0, 0, width, height);
        const frame = ctx.getImageData(0, 0, width, height);
        const decoded = jsQR(frame.data, width, height, { inversionAttempts: 'attemptBoth' });
        if (decoded?.data?.trim()) {
          handleDecoded(decoded.data);
          return;
        }
        setScanError('No QR code found in this image. Try a clearer photo and keep the full code in frame.');
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch {
      setScanError('Could not read this image. Please upload a clear screenshot or photo of the QR code.');
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-md max-h-[92vh] overflow-y-auto bg-[#0a0a0a] border border-[#262626] rounded-t-2xl sm:rounded-2xl shadow-2xl">
        <div className="px-5 py-4 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F0B90B]/15 border border-[#F0B90B]/30 text-[#F0B90B] flex items-center justify-center shrink-0">
              <ScanLine className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#E2E2EA]">{title}</h3>
              <p className="text-xs text-[#9B8F79] truncate">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-full bg-[#171717] text-[#9B8F79] hover:text-[#E2E2EA] flex items-center justify-center shrink-0"
            aria-label="Close QR scanner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {scanError && (
            <div className="rounded-xl border border-[#ff3b3b]/30 bg-[#ff3b3b]/10 px-3.5 py-3 text-xs leading-relaxed text-[#ff3b3b]">
              {scanError}
            </div>
          )}

          {isAndroidApp ? (
            <div className="space-y-3">
              <div className="relative mx-auto w-full max-w-[300px] aspect-square rounded-2xl bg-black border border-[#262626] flex flex-col items-center justify-center gap-2 text-center px-6">
                <QrCode className="w-12 h-12 text-[#F0B90B]" />
                <p className="text-xs leading-relaxed text-[#9B8F79]">
                  Camera scanner খুলেছে। অন্য ইউজারের QR code ক্যামেরার সামনে ধরুন।
                </p>
              </div>
              <button
                type="button"
                onClick={openNativeScanner}
                className="w-full h-11 rounded-xl bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-sm font-bold inline-flex items-center justify-center gap-2"
              >
                <ScanLine className="w-4 h-4" />
                <span>Open Camera Scanner</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative mx-auto w-full max-w-[300px] aspect-square overflow-hidden rounded-2xl bg-black border border-[#262626]">
                <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="relative w-48 h-48 rounded-2xl border-2 border-[#F0B90B]/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
                    <span className="absolute inset-x-6 top-1/2 h-0.5 -translate-y-1/2 bg-[#F0B90B]/70 animate-pulse" />
                  </div>
                </div>
                {scanError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                    <QrCode className="w-10 h-10 text-[#9B8F79]" />
                  </div>
                )}
              </div>
              <p className="text-xs text-[#9B8F79] text-center leading-relaxed">
                Hold the QR code inside the frame. It will be scanned automatically.
              </p>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="Upload QR code image"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void decodeImageFile(file);
            }}
          />

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-xl border border-[#262626] bg-[#171717] text-xs font-semibold text-[#E2E2EA]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-11 rounded-xl border border-[#262626] bg-[#171717] hover:border-[#F0B90B]/50 text-xs font-semibold text-[#E2E2EA] inline-flex items-center justify-center gap-1.5"
            >
              <ImagePlus className="w-4 h-4 text-[#F0B90B]" />
              <span>Upload QR Image</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
