'use client';

import React, { useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';
import {
  getModelLoadProgress,
  subscribeModelLoadProgress,
  type ModelLoadProgress,
} from '@/lib/face-client';

function formatMb(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',');
}

export function ModelLoadingBar({
  variant,
}: {
  variant: 'overlay' | 'inline';
}) {
  const [progress, setProgress] = useState<ModelLoadProgress>(() =>
    getModelLoadProgress(),
  );

  useEffect(() => {
    return subscribeModelLoadProgress(setProgress);
  }, []);

  if (variant === 'overlay') {
    if (progress.trackingReady) return null;
    return (
      <div className="pointer-events-none absolute inset-x-4 bottom-4 z-10 rounded-[12px] border border-white/15 bg-[#15372b]/90 p-3.5 text-white backdrop-blur-sm">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Cpu className="h-3.5 w-3.5 text-[#d5f386] animate-pulse" />
            {progress.stageLabel}
          </span>
          <span className="font-display font-bold text-[#d5f386] tabular-nums">
            {progress.trackingPercent}%
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/15">
          <div
            className="h-full rounded-full bg-[#d5f386] transition-all duration-150"
            style={{ width: `${Math.max(4, progress.trackingPercent)}%` }}
          />
        </div>
      </div>
    );
  }

  // Inline bar shows until both tracking & recognition models finish loading
  if (!progress.trackingReady || progress.allReady) {
    return null;
  }

  return (
    <div className="rounded-[12px] border border-[#dfe7e1] bg-white p-3.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#15372b]">
          <Cpu className="h-3.5 w-3.5 text-[#245b43] animate-pulse" />
          {progress.stageLabel}
        </span>
        <span className="font-display font-bold text-[#154d42] tabular-nums">
          {progress.overallPercent}%
        </span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#edf3ed]">
        <div
          className="h-full rounded-full bg-[#235b45] transition-all duration-150"
          style={{ width: `${Math.max(6, progress.overallPercent)}%` }}
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#586b60] tabular-nums">
        <span>Model pengenal wajah dimuat di latar belakang</span>
        <span>
          {formatMb(progress.loadedBytes)} / {formatMb(progress.totalBytes)} MB
        </span>
      </div>
    </div>
  );
}
