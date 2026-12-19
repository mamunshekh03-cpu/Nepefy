import React from 'react';

interface LoadingBarsProps {
  /** Extra classes for the wrapper (colour comes from the parent's text colour). */
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Small animated equalizer used inside buttons while an async action runs.
 * The bars inherit `currentColor`, so they stay readable on gold, green or red CTAs.
 */
export const LoadingBars: React.FC<LoadingBarsProps> = ({ className = '', size = 'md' }) => {
  const heights = size === 'sm' ? [6, 10, 14, 8, 12] : [10, 18, 26, 16, 22];
  const width = size === 'sm' ? 'w-[2px]' : 'w-1.5';
  return (
    <span className={`inline-flex items-end gap-1 ${className}`} aria-hidden="true">
      {heights.map((height, i) => (
        <span
          key={i}
          className={`loading-bar ${width} rounded-sm bg-current`}
          style={{ height, animationDelay: `${i * 0.11}s` }}
        />
      ))}
    </span>
  );
};
