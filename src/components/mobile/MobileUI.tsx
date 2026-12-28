import React from 'react';

/**
 * Mobile design primitives.
 *
 * Faithful web (Tailwind) ports of the Obsidian Exchange / Stitch React Native
 * design system (theme/tokens.ts + components/UIPrimitives.tsx + AppHeader).
 * These are used ONLY inside the `lg:hidden` mobile branches so the existing
 * desktop layout, logic and API wiring are completely untouched.
 */

export const MColors = {
  background: '#262b38',
  surface: '#303646',
  surfaceCard: '#303646',
  surfaceElevated: '#394052',
  surfaceHighest: '#424a5e',
  surfaceInput: '#394052',
  primary: '#ffb732',
  primaryBright: '#e59e1b',
  primaryHover: '#e59e1b',
  onPrimary: '#1b1f2a',
  secondary: '#3fe397',
  success: '#10b981',
  errorBright: '#ff6b6b',
  textPrimary: '#f4f5f7',
  textOnSurface: '#f4f5f7',
  textSecondary: '#b2b7c7',
  textMuted: '#8a91a4',
  border: '#56617c',
  borderSubtle: '#464f66',
  cyanSurface: '#363022',
  cyanBorder: '#7c622e',
} as const;

/* ------------------------------------------------------------------ */
/* Card                                                                */
/* ------------------------------------------------------------------ */
export const MCard: React.FC<{
  children: React.ReactNode;
  highlighted?: boolean;
  className?: string;
}> = ({ children, highlighted, className = '' }) => (
  <div
    className={`rounded-xl border border-[#56617c] bg-[#303646] p-4 ${
      highlighted
        ? 'border-l-2 border-l-[#ffb732] bg-[#394052]'
        : ''
    } ${className}`}
  >
    {children}
  </div>
);

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */
export const MButton: React.FC<{
  label: string;
  onPress?: () => void;
  icon?: React.ReactNode;
  variant?: 'gold' | 'green' | 'red' | 'blue' | 'ghost';
  disabled?: boolean;
  className?: string;
  type?: 'button' | 'submit';
}> = ({ label, onPress, icon, variant = 'gold', disabled, className = '', type = 'button' }) => {
  const bg = {
    gold: 'bg-[#ffb732]',
    green: 'bg-[#10b981]',
    red: 'bg-[#dc2626]',
    blue: 'bg-[#394052] border border-[#56617c]',
    ghost: 'bg-[#394052] border border-[#56617c]',
  }[variant];
  const text = variant === 'ghost' || variant === 'blue' || variant === 'red' ? 'text-[#f4f5f7]' : 'text-[#1b1f2a]';
  return (
    <button
      type={type}
      onClick={onPress}
      disabled={disabled}
      className={`min-h-[44px] inline-flex flex-row items-center justify-center gap-2 rounded-full px-[18px] py-3.5 text-[15px] font-bold transition-opacity active:opacity-85 disabled:opacity-45 ${bg} ${text} ${className}`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
};

/* ------------------------------------------------------------------ */
/* Segmented tabs                                                      */
/* ------------------------------------------------------------------ */
export const MSegmentedTabs: React.FC<{
  options: Array<{ key: string; label: string }>;
  selectedKey: string;
  onSelect: (key: string) => void;
  className?: string;
}> = ({ options, selectedKey, onSelect, className = '' }) => (
  <div className={`flex flex-row rounded-xl border border-[#56617c] bg-[#262b38] p-1 ${className}`}>
    {options.map((opt) => {
      const active = opt.key === selectedKey;
      return (
        <button
          key={opt.key}
          type="button"
          onClick={() => onSelect(opt.key)}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg py-2.5 text-[13px] font-semibold transition-colors ${
            active ? 'bg-[#ffb732] text-[#1b1f2a]' : 'text-[#b2b7c7]'
          }`}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);

/* ------------------------------------------------------------------ */
/* Status pill                                                         */
/* ------------------------------------------------------------------ */
export const MStatusPill: React.FC<{
  label: string;
  tone?: 'gold' | 'green' | 'red' | 'neutral';
  icon?: React.ReactNode;
}> = ({ label, tone = 'green', icon }) => {
  const map = {
    gold: 'bg-[#ffb732]/15 text-[#ffb732]',
    green: 'bg-[#10b981]/15 text-[#10b981]',
    red: 'bg-[#ff6b6b]/15 text-[#ff6b6b]',
    neutral: 'bg-[#394052] text-[#b2b7c7]',
  }[tone];
  return (
    <span className={`inline-flex flex-row items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${map}`}>
      {icon}
      <span>{label}</span>
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* Coin avatar (letter badge)                                          */
/* ------------------------------------------------------------------ */
export const MCoinAvatar: React.FC<{ symbolText: string; color: string; size?: number }> = ({
  symbolText,
  color,
  size = 38,
}) => (
  <span
    className="inline-flex shrink-0 items-center justify-center rounded-full border font-bold"
    style={{
      width: size,
      height: size,
      backgroundColor: `${color}22`,
      borderColor: `${color}55`,
      color,
      fontSize: size * 0.45,
    }}
  >
    {symbolText}
  </span>
);

/* ------------------------------------------------------------------ */
/* Sparkline                                                           */
/* ------------------------------------------------------------------ */
export const MSparkline: React.FC<{
  data: number[];
  positive: boolean;
  width?: number;
  height?: number;
}> = ({ data, positive, width = 76, height = 28 }) => {
  if (!data || data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const points = data
    .map((val, idx) => {
      const x = (idx / (data.length - 1)) * width;
      const y = height - ((val - min) / range) * (height - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={width} height={height} className="shrink-0">
      <polyline
        points={points}
        fill="none"
        stroke={positive ? MColors.secondary : MColors.errorBright}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

/* ------------------------------------------------------------------ */
/* Section header                                                      */
/* ------------------------------------------------------------------ */
export const MSectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onActionPress?: () => void;
}> = ({ title, subtitle, actionLabel, onActionPress }) => (
  <div className="mb-2.5 flex flex-row items-center justify-between">
    <div>
      <div className="font-display text-[17px] font-bold text-[#f4f5f7]">{title}</div>
      {subtitle ? <div className="mt-0.5 text-xs text-[#b2b7c7]">{subtitle}</div> : null}
    </div>
    {actionLabel && onActionPress ? (
      <button type="button" onClick={onActionPress} className="inline-flex min-h-[44px] shrink-0 flex-row items-center gap-1 px-1 text-[13px] font-semibold text-[#ffb732]">
        <span>{actionLabel}</span>
        <span aria-hidden="true">&rarr;</span>
      </button>
    ) : null}
  </div>
);

/* ------------------------------------------------------------------ */
/* Info row                                                            */
/* ------------------------------------------------------------------ */
export const MInfoRow: React.FC<{ label: string; value: string; valueColor?: string }> = ({
  label,
  value,
  valueColor,
}) => (
  <div className="flex flex-row items-center justify-between py-1.5">
    <span className="text-[13px] text-[#b2b7c7]">{label}</span>
    <span className="text-[13px] font-semibold" style={valueColor ? { color: valueColor } : undefined}>
      {value}
    </span>
  </div>
);

/* ------------------------------------------------------------------ */
/* App header (stack screens)                                          */
/* ------------------------------------------------------------------ */
export const MAppHeader: React.FC<{
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightActions?: React.ReactNode;
}> = ({ title, subtitle, onBack, rightActions }) => (
  <div className="sticky top-0 z-20 flex flex-row items-center justify-between border-b border-[#56617c]/60 bg-[#262b38]/90 px-4 py-3 backdrop-blur-xl">
    <div className="flex min-w-0 flex-1 flex-row items-center gap-2.5">
      {onBack ? (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#303646] border border-[#56617c] text-[#f4f5f7] active:opacity-72"
        >
          <span className="material-symbols-outlined text-[20px]">arrow_back</span>
        </button>
      ) : null}
      <div className="min-w-0">
        <div className="truncate font-display text-[18px] font-semibold text-[#f4f5f7]">{title}</div>
        {subtitle ? <div className="truncate text-xs text-[#b2b7c7]">{subtitle}</div> : null}
      </div>
    </div>
    <div className="flex shrink-0 flex-row items-center gap-2">{rightActions}</div>
  </div>
);

/* ------------------------------------------------------------------ */
/* Screen wrapper                                                      */
/* ------------------------------------------------------------------ */
export const MScreen: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => <div className={`space-y-4 pb-4 ${className}`}>{children}</div>;
