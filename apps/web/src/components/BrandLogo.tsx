import React from 'react';

export function BrandLogo({
  variant = 'app',
  size = 'md',
}: {
  variant?: 'app' | 'editorial';
  size?: 'sm' | 'md';
}) {
  const iconBox =
    variant === 'editorial'
      ? 'bg-[#e6ef9d] text-[#15372b]'
      : 'bg-[#154d42] text-[#d5f386]';

  const boxSize = size === 'sm' ? 'h-8 w-8 rounded-[9px]' : 'h-9 w-9 rounded-[10px]';
  const textSize = size === 'sm' ? 'text-[17px]' : 'text-[19px]';

  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <span
        className={`inline-flex items-center justify-center shrink-0 ${boxSize} ${iconBox}`}
      >
        <svg
          width={size === 'sm' ? 18 : 20}
          height={size === 'sm' ? 18 : 20}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M4 16v2a2 2 0 0 0 2 2h2M16 20h2a2 2 0 0 0 2-2v-2"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="9.5" cy="10.5" r="1" fill="currentColor" />
          <circle cx="14.5" cy="10.5" r="1" fill="currentColor" />
          <path
            d="M9.5 14.5c.8 1 1.6 1.5 2.5 1.5s1.7-.5 2.5-1.5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <span
        className={`font-display font-extrabold tracking-[-0.045em] text-[#15372b] ${textSize}`}
      >
        siabdi<span className="text-[#709544]">.</span>
      </span>
    </div>
  );
}
