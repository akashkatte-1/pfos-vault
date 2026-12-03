import React, { useId } from 'react';

export default function KoshLogo({ variant = 'full', className = 'h-7 w-auto' }) {
  const gradId = useId();
  if (variant === 'mark') {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" className={className} aria-label="Kosh">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#5AF2C1" />
            <stop offset="100%" stopColor="#00A77B" />
          </linearGradient>
        </defs>
        <path
          d="M20 19 Q20 13 27 13 H39 Q46 13 46 21 V43 L66 22 Q73 15 80 22 Q86 28 79 35 L61 51 L81 69 Q88 76 81 83 Q74 90 67 83 L46 63 V79 Q46 87 38 87 H27 Q20 87 20 79 Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 100" className={className} aria-label="Kosh">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#5AF2C1" />
          <stop offset="100%" stopColor="#00A77B" />
        </linearGradient>
      </defs>
      <path
        d="M20 19 Q20 13 27 13 H39 Q46 13 46 21 V43 L66 22 Q73 15 80 22 Q86 28 79 35 L61 51 L81 69 Q88 76 81 83 Q74 90 67 83 L46 63 V79 Q46 87 38 87 H27 Q20 87 20 79 Z"
        fill={`url(#${gradId})`}
        transform="translate(0 4)"
      />
      <text
        x="104"
        y="74"
        fontFamily="Inter, Arial, sans-serif"
        fontSize="66"
        fontWeight="750"
        letterSpacing="-3"
        fill="#F1F5F9"
      >
        kosh
      </text>
    </svg>
  );
}
