'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  ScanFace,
  Sparkles,
  X,
} from 'lucide-react';
import { ModelLoadingBar } from '@/components/ModelLoadingBar';
import {
  captureVideoSnapshot,
  detectFaceTracking,
  extractFaceDescriptor,
  loadRecognitionModel,
  loadTrackingModels,
} from '@/lib/face-client';
import { validateEnrollmentConsistency } from '@siabdi/core/face-math';

const AUTO_START_DELAY_MS = 5000;

const POSE_STEPS = [
  {
    key: 'front',
    direction: 'center' as const,
    overlayTitle: 'Hadap Lurus ke Kamera',
    title: 'Pose 1: Hadap Lurus',
    hint: 'Tatap kamera dengan wajah lurus dan pencahayaan terang.',
  },
  {
    key: 'left',
    direction: 'left' as const,
    overlayTitle: 'Toleh Sedikit ke Kiri',
    title: 'Pose 2: Toleh Sedikit ke Kiri',
    hint: 'Putar wajah perlahan ~15° ke kiri sambil tetap melihat layar.',
  },
  {
    key: 'right',
    direction: 'right' as const,
    overlayTitle: 'Toleh Sedikit ke Kanan',
    title: 'Pose 3: Toleh Sedikit ke Kanan',
    hint: 'Putar wajah perlahan ~15° ke kanan agar profil sudut lengkap.',
  },
];

interface CapturedSample {
  descriptor: number[];
  previewUrl: string;
}

type CapturePhase = 'idle' | 'preparing' | 'countdown' | 'capturing' | 'captured';

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function FaceEnrollCamera({
  onSaved,
}: {
  onSaved: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const extractingRef = useRef(false);
  const sequenceRunIdRef = useRef(0);

  const [modelReady, setModelReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceStatus, setFaceStatus] = useState<{
    detected: boolean;
    count: number;
    score: number;
  }>({ detected: false, count: 0, score: 0 });
  const [samples, setSamples] = useState<CapturedSample[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [autoStartEnabled, setAutoStartEnabled] = useState(true);
  const [autoCapturing, setAutoCapturing] = useState(false);
  const [activePoseIndex, setActivePoseIndex] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [capturePhase, setCapturePhase] = useState<CapturePhase>('idle');
  const [shutterFlash, setShutterFlash] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const cancelSequence = useCallback(() => {
    sequenceRunIdRef.current += 1;
    extractingRef.current = false;
    setAutoCapturing(false);
    setCountdown(null);
    setCapturePhase('idle');
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    try {
      const streamPromise = navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 480 },
          height: { ideal: 360 },
          frameRate: { ideal: 24, max: 30 },
        },
        audio: false,
      });

      // Load lightweight tracking models (~537 KB) in parallel with camera startup
      const trackingPromise = loadTrackingModels('/models').then(() => {
        setModelReady(true);
        // Preload heavy recognition model (6.1 MB) silently in background
        loadRecognitionModel('/models').catch(() => {});
      });

      const stream = await streamPromise;
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      await trackingPromise;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Tidak dapat mengakses kamera perangkat.';
      setCameraError(
        `Akses kamera gagal (${msg}). Pastikan izin kamera diaktifkan di browser.`,
      );
    }
  }, []);

  useEffect(() => {
    startCamera();
    return () => {
      cancelSequence();
      stopCamera();
    };
  }, [cancelSequence, startCamera, stopCamera]);

  const sampleCount = samples.length;

  const handleStartAutoCapture = useCallback(async () => {
    if (!videoRef.current || sampleCount >= 3 || autoCapturing) return;

    const runId = sequenceRunIdRef.current + 1;
    sequenceRunIdRef.current = runId;

    setAutoStartEnabled(false);
    setErrorMsg(null);
    setAutoCapturing(true);
    setCapturePhase('preparing');
    setActivePoseIndex(sampleCount);
    setCountdown(null);

    try {
      await loadRecognitionModel('/models');
      if (runId !== sequenceRunIdRef.current) return;

      for (let idx = sampleCount; idx < 3; idx++) {
        if (runId !== sequenceRunIdRef.current || !videoRef.current) return;

        setActivePoseIndex(idx);
        setCapturePhase('countdown');

        for (const sec of [3, 2, 1]) {
          if (runId !== sequenceRunIdRef.current) return;
          setCountdown(sec);
          await delay(1000);
        }

        if (runId !== sequenceRunIdRef.current || !videoRef.current) return;

        setCountdown(null);
        setCapturePhase('capturing');
        extractingRef.current = true;

        let capturedDet = null;
        let multiFaceDetected = false;

        for (let attempt = 0; attempt < 3; attempt++) {
          if (runId !== sequenceRunIdRef.current || !videoRef.current) return;
          const det = await extractFaceDescriptor(videoRef.current);
          if (det && det.faceCount > 1) {
            multiFaceDetected = true;
            break;
          }
          if (det && det.score >= 0.42) {
            capturedDet = det;
            break;
          }
          if (attempt < 2) {
            await delay(300);
          }
        }

        if (runId !== sequenceRunIdRef.current) {
          extractingRef.current = false;
          return;
        }

        if (!capturedDet || !videoRef.current) {
          extractingRef.current = false;
          setErrorMsg(
            multiFaceDetected
              ? `Pose ${idx + 1} gagal diambil: terdeteksi lebih dari satu wajah di kamera.`
              : `Pose ${idx + 1} gagal diambil: wajah tidak terdeteksi jelas. Klik tombol untuk melanjutkan.`,
          );
          setAutoCapturing(false);
          setCapturePhase('idle');
          return;
        }

        setShutterFlash(true);
        setTimeout(() => setShutterFlash(false), 180);

        const previewUrl = captureVideoSnapshot(videoRef.current, 320, 0.78);
        extractingRef.current = false;

        setSamples((prev) => [
          ...prev,
          { descriptor: capturedDet.descriptor, previewUrl },
        ]);
        setCapturePhase('captured');

        if (idx < 2) {
          await delay(700);
        }
      }

      if (runId === sequenceRunIdRef.current) {
        setAutoCapturing(false);
        setCapturePhase('idle');
        setCountdown(null);
      }
    } catch (err) {
      extractingRef.current = false;
      if (runId === sequenceRunIdRef.current) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal mengambil sampel wajah.',
        );
        setAutoCapturing(false);
        setCapturePhase('idle');
        setCountdown(null);
      }
    }
  }, [autoCapturing, sampleCount]);

  useEffect(() => {
    if (!modelReady || cameraError) return;
    let active = true;
    let singleFaceSince: number | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (!active) return;
      if (videoRef.current && !extractingRef.current) {
        const runId = sequenceRunIdRef.current;
        try {
          const res = await detectFaceTracking(videoRef.current, canvasRef.current);
          if (!active) return;
          if (!res) {
            setFaceStatus({ detected: false, count: 0, score: 0 });
          } else {
            setFaceStatus({
              detected: true,
              count: res.faceCount,
              score: Math.round(res.score * 100),
            });
          }

          if (
            autoStartEnabled &&
            runId === sequenceRunIdRef.current &&
            res?.faceCount === 1
          ) {
            const now = performance.now();
            singleFaceSince ??= now;
            if (now - singleFaceSince >= AUTO_START_DELAY_MS) {
              void handleStartAutoCapture();
            }
          } else {
            singleFaceSince = null;
          }
        } catch {
          singleFaceSince = null;
        }
      }
      if (active) {
        timeoutId = setTimeout(tick, 110);
      }
    };

    tick();

    return () => {
      active = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [modelReady, cameraError, autoStartEnabled, handleStartAutoCapture]);

  async function handleSaveEnrollment() {
    if (samples.length < 3 || saving) return;
    setErrorMsg(null);

    const descriptors = samples.map((s) => s.descriptor);
    const consistency = validateEnrollmentConsistency(descriptors);
    if (!consistency.valid) {
      setErrorMsg(consistency.reason || 'Sampel wajah kurang konsisten.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/face/enroll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          descriptors,
          thumbnailDataUrl: samples[0].previewUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal menyimpan profil wajah.');
        return;
      }
      cancelSequence();
      stopCamera();
      onSaved();
    } catch {
      setErrorMsg('Koneksi bermasalah saat menyimpan profil wajah.');
    } finally {
      setSaving(false);
    }
  }

  const displayedPoseIdx = autoCapturing
    ? activePoseIndex
    : Math.min(samples.length, 2);
  const currentStep = POSE_STEPS[displayedPoseIdx];

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="lg:col-span-3 space-y-4">
        <div className="relative overflow-hidden rounded-[14px] border border-[#dfe7e1] bg-[#112720] aspect-[4/3]">
          <video
            ref={videoRef}
            muted
            playsInline
            className="h-full w-full object-cover scale-x-[-1]"
          />
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full scale-x-[-1]"
          />

          {/* Shutter flash */}
          <div
            className={`pointer-events-none absolute inset-0 bg-white transition-opacity duration-150 ${
              shutterFlash ? 'opacity-75' : 'opacity-0'
            }`}
          />

          {/* Oval framing guide */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div
              className={`h-[68%] w-[48%] rounded-full border-2 border-dashed transition-colors ${
                faceStatus.detected && faceStatus.count === 1
                  ? 'border-[#d5f386]'
                  : 'border-white/50'
              }`}
            />
          </div>

          <div className="absolute left-3 top-3 right-3 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#15372b]/85 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
              <span
                className={`h-2 w-2 rounded-full ${
                  !modelReady
                    ? 'bg-amber-300 animate-pulse'
                    : faceStatus.detected && faceStatus.count === 1
                      ? 'bg-[#d5f386]'
                      : 'bg-rose-400'
                }`}
              />
              {!modelReady
                ? 'Memuat model AI lokal...'
                : faceStatus.count > 1
                  ? 'Terdeteksi > 1 wajah!'
                  : faceStatus.detected
                    ? `Wajah siap (${faceStatus.score}%)`
                    : 'Arahkan wajah ke bingkai oval'}
            </span>
            <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs font-bold text-[#15372b] tabular-nums">
              {samples.length}/3 Sampel
            </span>
          </div>

          {/* Head-turn instruction & 3-second countdown overlay on camera preview */}
          {autoCapturing && !cameraError && (
            <>
              <div className="pointer-events-none absolute left-3 right-3 top-12 flex justify-center">
                <div className="inline-flex items-center gap-2.5 rounded-[12px] border border-[#d5f386]/45 bg-[#15372b]/90 px-4 py-2 text-white shadow-lg backdrop-blur-md">
                  {currentStep.direction === 'left' ? (
                    <ArrowLeft className="h-5 w-5 shrink-0 text-[#d5f386]" />
                  ) : currentStep.direction === 'right' ? (
                    <ArrowRight className="h-5 w-5 shrink-0 text-[#d5f386]" />
                  ) : (
                    <ScanFace className="h-5 w-5 shrink-0 text-[#d5f386]" />
                  )}
                  <div className="leading-tight">
                    <div className="text-[10px] font-bold uppercase tracking-[0.09em] text-[#d5f386]">
                      Pose {activePoseIndex + 1}/3
                    </div>
                    <div className="text-sm font-bold">{currentStep.overlayTitle}</div>
                  </div>
                </div>
              </div>

              <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2">
                {capturePhase === 'countdown' && countdown !== null ? (
                  <div className="inline-flex items-center gap-2.5 rounded-full border border-[#d5f386]/50 bg-[#15372b]/92 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#d5f386] text-sm font-extrabold text-[#15372b] tabular-nums">
                      {countdown}
                    </span>
                    <span>Mengambil foto dalam {countdown}...</span>
                  </div>
                ) : (
                  <div className="rounded-full border border-white/20 bg-[#15372b]/90 px-4 py-1.5 text-xs font-bold text-[#d5f386] shadow-lg backdrop-blur-md">
                    {capturePhase === 'preparing'
                      ? 'Menyiapkan kamera...'
                      : capturePhase === 'capturing'
                        ? 'Mengambil foto...'
                        : 'Pose tersimpan ✓'}
                  </div>
                )}
              </div>
            </>
          )}

          {!autoCapturing && samples.length < 3 && modelReady && !cameraError && (
            <div className="pointer-events-none absolute bottom-3 inset-x-3 flex justify-center">
              <div className="rounded-full bg-[#15372b]/85 px-3.5 py-1.5 text-center text-xs font-semibold text-white backdrop-blur-sm">
                {autoStartEnabled
                  ? 'Pengambilan dimulai setelah satu wajah terdeteksi selama 5 detik'
                  : currentStep.overlayTitle}
              </div>
            </div>
          )}

          {!cameraError && <ModelLoadingBar variant="overlay" />}

          {cameraError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#15372b]/95 p-6 text-center text-white">
              <p className="text-sm leading-relaxed max-w-sm">{cameraError}</p>
              <button
                type="button"
                onClick={startCamera}
                className="mt-4 inline-flex items-center gap-2 rounded-[7px] bg-[#d5f386] px-4 py-2 text-sm font-bold text-[#15372b]"
              >
                <RefreshCw className="h-4 w-4" />
                Coba Aktifkan Lagi
              </button>
            </div>
          )}
        </div>

        <ModelLoadingBar variant="inline" />

        {errorMsg && (
          <div className="rounded-[10px] border border-[#ebc6c2] bg-[#f9ebe8] px-4 py-3 text-sm font-medium text-[#8b352c]">
            {errorMsg}
          </div>
        )}
      </div>

      <div className="lg:col-span-2 flex flex-col justify-between space-y-4 rounded-[14px] border border-[#dfe7e1] bg-white p-5">
        <div className="space-y-4">
          {samples.length < 3 ? (
            <div className="rounded-[10px] border border-[#dfe7e1] bg-[#edf3ed] p-4">
              <div className="text-xs font-bold uppercase tracking-[0.09em] text-[#245b43]">
                Langkah {displayedPoseIdx + 1} dari 3
              </div>
              <h3 className="mt-1 font-display text-lg font-bold text-[#15372b]">
                {currentStep.title}
              </h3>
              <p className="mt-1 text-sm text-[#415247]">{currentStep.hint}</p>
            </div>
          ) : (
            <div className="rounded-[10px] border border-[#cfe0cb] bg-[#edf5ea] p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1c5439]">
                <CheckCircle2 className="h-5 w-5" />
                3 Sampel Wajah Lengkap
              </div>
              <p className="mt-1 text-sm text-[#415247]">
                Periksa pratinjau di bawah lalu klik tombol simpan untuk menyelesaikan pendaftaran.
              </p>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2.5">
            {[0, 1, 2].map((idx) => {
              const sample = samples[idx];
              const isActive = autoCapturing && activePoseIndex === idx;
              return (
                <div
                  key={idx}
                  className={`aspect-square overflow-hidden rounded-[10px] border bg-[#f6f8f7] flex items-center justify-center ${
                    isActive
                      ? 'border-[#154d42] ring-2 ring-[#d5f386]'
                      : 'border-[#dfe7e1]'
                  }`}
                >
                  {sample ? (
                    <img
                      src={sample.previewUrl}
                      alt={`Sampel wajah ${idx + 1}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-xs font-semibold text-[#7c8881]">
                      Pose {idx + 1}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5 pt-2">
          {samples.length < 3 ? (
            autoCapturing ? (
              <>
                <button
                  type="button"
                  disabled
                  className="flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#154d42] px-4 py-3 text-sm font-bold text-white opacity-75"
                >
                  <Camera className="h-4 w-4 animate-pulse" />
                  Mengambil Pose {activePoseIndex + 1}/3...
                </button>
                <button
                  type="button"
                  onClick={cancelSequence}
                  className="flex w-full items-center justify-center gap-2 rounded-[8px] border border-[#dce4de] bg-white px-4 py-2.5 text-sm font-semibold text-[#8b352c] hover:bg-[#f9ebe8] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                  Batalkan Pengambilan
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleStartAutoCapture}
                disabled={
                  !modelReady || Boolean(cameraError) || faceStatus.count !== 1
                }
                className="flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#154d42] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#226351] disabled:opacity-50 cursor-pointer"
              >
                <Camera className="h-4 w-4" />
                {samples.length === 0
                  ? 'Ambil Gambar (3 Pose Otomatis)'
                  : `Lanjutkan Pengambilan (Pose ${samples.length + 1}–3)`}
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={handleSaveEnrollment}
              disabled={saving}
              className="flex w-full items-center justify-center gap-2 rounded-[8px] bg-[#154d42] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#226351] disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-4 w-4 text-[#d5f386]" />
              {saving ? 'Menyimpan Profil...' : 'Simpan Profil Wajah'}
            </button>
          )}

          {samples.length > 0 && !autoCapturing && (
            <button
              type="button"
              onClick={() => {
                cancelSequence();
                setSamples([]);
                setAutoStartEnabled(true);
                setActivePoseIndex(0);
                setErrorMsg(null);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-[8px] border border-[#dce4de] bg-white px-4 py-2.5 text-sm font-semibold text-[#253832] hover:bg-[#f0f5ed] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Ulangi dari Awal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
