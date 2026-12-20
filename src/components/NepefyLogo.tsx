import React, { useEffect, useId, useState } from 'react';

interface NepefyMarkProps {
  size?: number;
  loading?: boolean;
  cycleKey?: number;
  darkMode?: boolean;
  className?: string;
}

export const NepefyMark: React.FC<NepefyMarkProps> = ({
  size = 34,
  loading = false,
  cycleKey = 1,
  darkMode = true,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const accentGradId = `nepefy-accent-${uid}`;

  return (
    <span
      key={loading ? 'loading' : `mark-${cycleKey}`}
      style={{ width: size, height: size }}
      className={`relative inline-flex items-center justify-center shrink-0 nepefy-mark-box ${
        loading ? 'nepefy-loading-box' : 'nepefy-animate-mark'
      } ${className}`}
    >
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full block"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={accentGradId} x1="26" y1="10" x2="40" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFD87F" />
            <stop offset="100%" stopColor="#F0B90B" />
          </linearGradient>
        </defs>

        <path
          d="M11 37V11L20 20"
          stroke={darkMode ? '#E2E2EA' : '#000000'}
          strokeWidth="6.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={loading ? 'nepefy-loading-outer' : 'nepefy-draw-outer'}
        />
        <path
          d="M37 11V37L28 28"
          stroke={`url(#${accentGradId})`}
          strokeWidth="6.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={loading ? 'nepefy-loading-inner' : 'nepefy-draw-inner'}
        />
      </svg>
    </span>
  );
};

interface NepefyLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  markSize?: number;
  loading?: boolean;
  darkMode?: boolean;
  className?: string;
}

export const NepefyLogo: React.FC<NepefyLogoProps> = ({
  size = 'md',
  markSize,
  loading = false,
  darkMode = true,
  className = '',
}) => {
  const [pulseCycle, setPulseCycle] = useState(1);

  useEffect(() => {
    if (loading) return;
    const interval = setInterval(() => {
      setPulseCycle((c) => c + 1);
    }, 14000);
    return () => clearInterval(interval);
  }, [loading]);

  const markPx =
    markSize ?? (size === 'xl' ? 44 : size === 'lg' ? 32 : size === 'sm' ? 24 : 28);
  // The drawn "N" fills ~54% of the mark box, so the wordmark matches it when
  // the font is roughly 3/4 of the mark size (cap-height ≈ mark visual height).
  const textSize =
    size === 'xl' ? 'text-3xl' : size === 'lg' ? 'text-2xl' : size === 'sm' ? 'text-lg' : 'text-xl';

  return (
    <div
      className={`nepefy-logo-trigger inline-flex items-center gap-2 whitespace-nowrap shrink-0 select-none ${
        loading ? '' : 'cursor-pointer'
      } ${className}`}
      onClick={() => {
        if (!loading) setPulseCycle((c) => c + 1);
      }}
      title="Nepefy"
    >
      <NepefyMark
        size={markPx}
        loading={loading}
        cycleKey={pulseCycle}
        darkMode={darkMode}
      />

      <div className="flex flex-col justify-center">
        <span className={`${textSize} font-bold tracking-tight leading-none ${darkMode ? 'text-[#E2E2EA]' : 'text-slate-900'}`}>
          Nepefy
        </span>
      </div>
    </div>
  );
};
