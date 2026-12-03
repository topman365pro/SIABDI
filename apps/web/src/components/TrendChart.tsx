'use client';

import React, { useState } from 'react';

export interface TrendPoint {
  date: string;
  label: string;
  present: number;
  total: number;
  rate: number;
}

export function TrendChart({ data }: { data: TrendPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-[#586b60]">
        Belum ada data tren kehadiran.
      </div>
    );
  }

  const width = 560;
  const height = 200;
  const padX = 36;
  const padTop = 26;
  const padBottom = 30;
  const chartW = width - padX * 2;
  const chartH = height - padTop - padBottom;

  const points = data.map((d, idx) => {
    const x =
      data.length === 1
        ? padX + chartW / 2
        : padX + (idx / (data.length - 1)) * chartW;
    const clampedRate = Math.max(0, Math.min(100, d.rate));
    const y = padTop + chartH - (clampedRate / 100) * chartH;
    return { ...d, x, y };
  });

  const linePath = points
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + chartH).toFixed(1)} Z`
      : '';

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label="Grafik tren kehadiran 7 hari terakhir"
      >
        <defs>
          <linearGradient id="smansaTrendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#235b45" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#235b45" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 50, 100].map((tick) => {
          const y = padTop + chartH - (tick / 100) * chartH;
          return (
            <g key={tick}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke="#e7ece9"
                strokeDasharray={tick === 0 ? undefined : '4 4'}
              />
              <text
                x={padX - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-[#7c8881] text-[10px] tabular-nums"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#smansaTrendFill)" />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="#235b45"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {points.map((p, idx) => {
          const isLast = idx === points.length - 1;
          const isHovered = hoverIdx === idx;
          return (
            <g
              key={p.date}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="cursor-pointer"
            >
              <circle
                cx={p.x}
                cy={p.y}
                r={isHovered || isLast ? 5 : 4}
                fill={isLast ? '#154d42' : '#ffffff'}
                stroke="#235b45"
                strokeWidth="2.5"
              />
              {(isHovered || isLast || idx % 2 === 0) && (
                <g transform={`translate(${p.x}, ${p.y - 12})`}>
                  <rect
                    x="-19"
                    y="-14"
                    width="38"
                    height="18"
                    rx="5"
                    fill={isLast ? '#154d42' : '#ffffff'}
                    stroke={isLast ? '#154d42' : '#dfe7e1'}
                  />
                  <text
                    x="0"
                    y="-2"
                    textAnchor="middle"
                    className={`text-[10px] font-bold tabular-nums ${
                      isLast ? 'fill-white' : 'fill-[#15372b]'
                    }`}
                  >
                    {p.rate}%
                  </text>
                </g>
              )}
              <text
                x={p.x}
                y={height - 8}
                textAnchor="middle"
                className="fill-[#586b60] text-[10px] tabular-nums"
              >
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
