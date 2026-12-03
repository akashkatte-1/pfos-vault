import React from 'react';

export default function Sparkline({ values = [], strokeColor = '#00D6A0' }) {
  const pts = (values || []).map(Number);
  if (pts.length < 2) {
    return (
      <svg width="78" height="28" viewBox="0 0 78 28">
        <path d="M2 18 L76 18" stroke={strokeColor} strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.5" />
      </svg>
    );
  }
  const w = 78;
  const h = 28;
  const pad = 3;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const span = max - min || 1;
  const coords = pts.map((v, i) => {
    const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / span) * (h - pad * 2);
    return [x.toFixed(1), y.toFixed(1)];
  });
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
  const last = coords[coords.length - 1];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 overflow-visible">
      <path d={line} fill="none" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0]} cy={last[1]} r="2.8" fill={strokeColor} />
    </svg>
  );
}
