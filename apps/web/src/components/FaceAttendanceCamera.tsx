'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  MoveHorizontal,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ModelLoadingBar } from '@/components/ModelLoadingBar';
import {
  captureVideoSnapshot,
  detectFaceTracking,
  extractFaceDescriptor,
  loadRecognitionModel,
  loadTrackingModels,
} from '@/lib/face-client';
import {
  createLivenessTracker,
  type LivenessFrameResult,
} from '@siabdi/core/face-math';

import type { AttendanceSessionInfo, AttendanceSubmission, AttendanceSubmitSuccess } from '@siabdi/core/attendance-session';
import type { GpsClientTelemetry } from '@siabdi/core/gps-spoof';
import { savePending, sendAttendance } from '@/lib/pending-attendance';

interface ChallengeData extends AttendanceSessionInfo {
  challengeId: string;
  requiredTurn: 'LEFT' | 'RIGHT';
}

export function FaceAttendanceCamera({
  userId,
  mode,
  gpsReady,
  bypassGeofence = false,
  latitude,
  longitude,
  accuracy,
  getGpsTelemetry,
  onSuccess,
  onSessionInfo,
}: {
  userId: number;
  mode: 'IN' | 'OUT';
  gpsReady: boolean;
  bypassGeofence?: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  getGpsTelemetry?: () => GpsClientTelemetry;
  onSuccess: (result: AttendanceSubmitSuccess) => void;
  onSessionInfo: (session: AttendanceSessionInfo) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<ReturnType<typeof createLivenessTracker> | null>(null);
  const submittedRef = useRef(false);
  const sessionRef = useRef(0);
  const latestPropsRef = useRef({
    gpsReady,
    bypassGeofence,
    latitude,
    longitude,
    accuracy,
    mode,
    getGpsTelemetry,
    onSuccess,
    onSessionInfo,
  });
  latestPropsRef.current = {
    gpsReady,
    bypassGeofence,
    latitude,
    longitude,
    accuracy,
    mode,
    getGpsTelemetry,
    onSuccess,
    onSessionInfo,
  };

  const [modelReady, setModelReady] = useState(false);
  const [challenge, setChallenge] = useState<ChallengeData | null>(null);
  const [liveness, setLiveness] = useState<LivenessFrameResult | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [multiFaceWarn, setMultiFaceWarn] = useState(false);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const initSession = useCallback(async () => {
    const session = ++sessionRef.current;
    submittedRef.current = false;
    setChallenge(null);
    trackerRef.current = null;
    setExtracting(false);
    setSubmitError(null);
    setCameraError(null);
    setLiveness(null);

    try {
      const trackingPromise = loadTrackingModels('/models').then(() => {
        if (session === sessionRef.current) setModelReady(true);
        loadRecognitionModel('/models').catch(() => {});
      });

      const cameraPromise = (async () => {
        const stream = streamRef.current ?? await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 480 },
            height: { ideal: 360 },
            frameRate: { ideal: 24, max: 30 },
          },
          audio: false,
        });
        if (session !== sessionRef.current) {
          if (stream !== streamRef.current) stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current && videoRef.current.srcObject !== stream) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      })();

      const challengePromise = (async () => {
        if (!navigator.onLine) return;
        try {
          const response = await fetch('/api/attendance/challenge', { method: 'POST' });
          const data = await response.json();
          if (session !== sessionRef.current) return;
          if (!response.ok) {
            setSubmitError(data.error || 'Gagal membuat sesi verifikasi.');
            return;
          }
          const challenge = data as ChallengeData;
          latestPropsRef.current.onSessionInfo(challenge);
          trackerRef.current = createLivenessTracker({
            requiredTurn: challenge.requiredTurn,
            mirroredPreview: true,
          });
          setChallenge(challenge);
        } catch {
          if (session === sessionRef.current) setSubmitError('Tidak dapat memulai verifikasi. Periksa koneksi internet.');
        }
      })();

      await Promise.all([cameraPromise, trackingPromise, challengePromise]);
      if (session === sessionRef.current && !navigator.onLine) {
        setSubmitError('Sambungkan internet untuk memulai verifikasi wajah.');
      }
    } catch (err) {
      if (session !== sessionRef.current) return;
      const msg = err instanceof Error ? err.message : 'Gagal memulai kamera.';
      setCameraError(
        `Kamera tidak tersedia (${msg}). Izinkan akses kamera lalu muat ulang.`,
      );
    }
  }, []);

  useEffect(() => {
    void initSession();
    const online = () => {
      if (!trackerRef.current && !submittedRef.current) void initSession();
    };
    window.addEventListener('online', online);
    return () => {
      sessionRef.current++;
      window.removeEventListener('online', online);
      stopCamera();
    };
  }, [initSession, stopCamera]);

  const submitAttendance = useCallback(
    async (descriptor: number[]) => {
      const {
        gpsReady: curGpsReady,
        bypassGeofence: curBypassGeofence,
        latitude: curLat,
        longitude: curLng,
        accuracy: curAcc,
        mode: curMode,
        onSuccess: curOnSuccess,
      } = latestPropsRef.current;

      if (submittedRef.current || !challenge || !videoRef.current) return;
      if (!curBypassGeofence && (!curGpsReady || curLat === null || curLng === null)) {
        setSubmitError('Lokasi GPS belum siap atau berada di luar radius sekolah.');
        return;
      }

      submittedRef.current = true;
      setSubmitting(true);
      setSubmitError(null);

      try {
        const payload: AttendanceSubmission = {
          userId,
          type: curMode,
          challengeId: challenge.challengeId,
          descriptor,
          latitude: curLat,
          longitude: curLng,
          accuracy: curAcc,
          livenessPassed: true,
          capturedAt: new Date().toISOString(),
          snapshotDataUrl: captureVideoSnapshot(videoRef.current, 360, 0.72),
          gpsTelemetry: latestPropsRef.current.getGpsTelemetry?.(),
        };

        let delivery;
        try {
          delivery = await sendAttendance(payload);
        } catch {
          await savePending(payload);
          stopCamera();
          return;
        }
        if (delivery.state === 'rejected') {
          setSubmitError(delivery.message);
          return;
        }
        stopCamera();
        curOnSuccess(delivery.result);
      } catch {
        setSubmitError('Gagal menyimpan data absensi. Silakan verifikasi wajah kembali.');
      } finally {
        setSubmitting(false);
      }
    },
    [challenge, stopCamera, userId],
  );

  useEffect(() => {
    if (!modelReady || !challenge || cameraError || submitError) return;
    let active = true;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;
    let consecutiveMissedFrames = 0;
    const MIN_FRAME_INTERVAL_MS = 30;

    const scheduleNext = (startedAt: number) => {
      if (!active || submittedRef.current) return;
      const elapsed = performance.now() - startedAt;
      const waitMs = Math.max(0, MIN_FRAME_INTERVAL_MS - elapsed);
      if (waitMs > 0) {
        timeoutId = setTimeout(() => {
          timeoutId = null;
          if (active && !submittedRef.current) {
            rafId = requestAnimationFrame(tick);
          }
        }, waitMs);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    const tick = async () => {
      rafId = null;
      if (!active || submittedRef.current) return;
      const startedAt = performance.now();

      if (videoRef.current && trackerRef.current) {
        try {
          const det = await detectFaceTracking(videoRef.current, canvasRef.current);
          if (!active) return;

          if (!det) {
            setMultiFaceWarn(false);
            consecutiveMissedFrames += 1;
            if (consecutiveMissedFrames >= 2) {
              trackerRef.current.notifyFaceLost();
            }
          } else if (det.faceCount > 1) {
            consecutiveMissedFrames = 0;
            setMultiFaceWarn(true);
            trackerRef.current.notifyFaceLost();
          } else {
            consecutiveMissedFrames = 0;
            setMultiFaceWarn(false);
            const state = trackerRef.current.processFrame(
              det.landmarks68,
              Date.now(),
            );
            setLiveness(state);

            if (state.passed && (latestPropsRef.current.bypassGeofence || latestPropsRef.current.gpsReady)) {
              active = false;
              setExtracting(true);
              let extracted = await extractFaceDescriptor(videoRef.current);
              if (!extracted) {
                // Brief retry if face shifted slightly during blink
                await new Promise((r) => setTimeout(r, 250));
                extracted = await extractFaceDescriptor(videoRef.current);
              }
              setExtracting(false);

              if (!extracted) {
                setSubmitError(
                  'Wajah tidak terbaca jelas setelah verifikasi liveness. Hadap kamera lalu coba lagi.',
                );
                return;
              }
              await submitAttendance(extracted.descriptor);
              return;
            }
          }
        } catch {
          // Ignore single frame errors
        }
      }

      scheduleNext(startedAt);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      active = false;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (timeoutId !== null) clearTimeout(timeoutId);
    };
  }, [modelReady, challenge, cameraError, submitError, submitAttendance]);

  return (
    <div className="space-y-4">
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

        <div className="absolute left-3 right-3 top-3 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#15372b]/90 px-3 py-1 text-xs font-semibold text-white backdrop-blur-sm">
            <span
              className={`h-2 w-2 rounded-full ${
                !modelReady
                  ? 'bg-amber-300 animate-pulse'
                  : liveness?.passed
                    ? 'bg-[#d5f386]'
                    : 'bg-[#709544]'
              }`}
            />
            {!modelReady
              ? 'Menyiapkan pengenal wajah...'
              : liveness?.passed && !bypassGeofence && !gpsReady
                ? 'Verifikasi berhasil! Menunggu GPS masuk area sekolah...'
                : liveness?.instruction || 'Posisikan wajah di tengah kamera'}
          </span>
        </div>

        {!cameraError && !multiFaceWarn && liveness?.step === 'TURN' && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#d5f386]/40 bg-[#15372b]/90 px-4 py-2 text-sm font-bold text-white shadow-lg backdrop-blur-sm">
              {liveness.requiredTurn === 'LEFT' ? (
                <>
                  <ArrowLeft className="h-4 w-4 text-[#d5f386]" />
                  <span>Toleh ke Kiri</span>
                </>
              ) : (
                <>
                  <span>Toleh ke Kanan</span>
                  <ArrowRight className="h-4 w-4 text-[#d5f386]" />
                </>
              )}
            </div>
          </div>
        )}

        {multiFaceWarn && (
          <div className="absolute bottom-3 left-3 right-3 rounded-lg bg-amber-500/95 px-3 py-2 text-xs font-bold text-[#15372b]">
            Terdeteksi lebih dari 1 wajah di kamera. Pastikan hanya Anda di depan layar.
          </div>
        )}

        {!cameraError && <ModelLoadingBar variant="overlay" />}

        {cameraError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#15372b]/95 p-6 text-center text-white">
            <AlertTriangle className="h-8 w-8 text-[#d5f386] mb-2" />
            <p className="text-sm max-w-sm">{cameraError}</p>
            <button
              type="button"
              onClick={initSession}
              className="mt-4 inline-flex items-center gap-2 rounded-[7px] bg-[#d5f386] px-4 py-2 text-sm font-bold text-[#15372b]"
            >
              <RefreshCw className="h-4 w-4" />
              Coba Lagi
            </button>
          </div>
        )}
      </div>

      <ModelLoadingBar variant="inline" />

      {/* Liveness Challenge Progress */}
      <div className="grid grid-cols-2 gap-2">
        <div
          className={`rounded-[10px] border p-3 text-xs ${
            liveness && liveness.step !== 'CALIBRATING'
              ? 'border-[#b9d4b3] bg-[#edf5ea] text-[#1c5439]'
              : 'border-[#dfe7e1] bg-white text-[#586b60]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-bold">
            <ShieldCheck className="h-3.5 w-3.5" />
            1. Kalibrasi
          </div>
          <div className="mt-1">
            {liveness && liveness.step !== 'CALIBRATING' ? 'Selesai' : 'Hadap lurus'}
          </div>
        </div>

        <div
          className={`rounded-[10px] border p-3 text-xs ${
            liveness?.turnDone
              ? 'border-[#b9d4b3] bg-[#edf5ea] text-[#1c5439]'
              : liveness?.step === 'TURN'
                ? 'border-[#154d42] bg-[#f8faf7] text-[#15372b]'
                : 'border-[#dfe7e1] bg-white text-[#586b60]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-bold">
            <MoveHorizontal className="h-3.5 w-3.5" />
            2. Toleh{' '}
            {(liveness?.requiredTurn ?? challenge?.requiredTurn) === 'RIGHT'
              ? 'Kanan'
              : 'Kiri'}
          </div>
          <div className="mt-1 tabular-nums">
            {liveness?.turnDone
              ? 'Selesai'
              : liveness?.step === 'TURN'
                ? `${liveness.turnProgress}%`
                : 'Menunggu'}
          </div>
          {liveness?.step === 'TURN' && !liveness.turnDone && (
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#e4ece7]">
              <div
                className="h-full bg-[#154d42] transition-all duration-75"
                style={{ width: `${liveness.turnProgress}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {!bypassGeofence && !gpsReady && (
        <div className="rounded-[10px] border border-[#eadbb8] bg-[#faf7ec] px-4 py-3 text-sm text-[#7a4f13]">
          {liveness?.passed
            ? 'Verifikasi wajah sudah selesai. Menunggu sinyal GPS berada di dalam radius sekolah untuk mengirim absen...'
            : 'Menunggu sinyal GPS valid di dalam radius sekolah sebelum absen dikirim...'}
        </div>
      )}

      {bypassGeofence && (
        <div className="rounded-[10px] border border-[#d6cbed] bg-[#f7f4fc] px-4 py-3 text-xs font-medium text-[#4c2e85]">
          Mode Tugas Luar aktif: verifikasi wajah bebas batas lokasi GPS, tanpa
          keterlambatan, dan cukup absen masuk 1x.
        </div>
      )}

      {(extracting || submitting) && (
        <div className="flex items-center gap-2 rounded-[10px] border border-[#b9d4b3] bg-[#edf5ea] px-4 py-3 text-sm font-semibold text-[#1c5439]">
          <CheckCircle2 className="h-4 w-4 animate-pulse" />
          {extracting
            ? 'Mengekstrak sidik wajah & memproses...'
            : 'Memverifikasi wajah dan koordinat lokasi di server...'}
        </div>
      )}

      {submitError && (
        <div className="flex flex-col gap-3 rounded-[10px] border border-[#ebc6c2] bg-[#f9ebe8] p-4 text-sm text-[#8b352c]">
          <div className="font-semibold">{submitError}</div>
          <div>
            <button
              type="button"
              onClick={initSession}
              className="inline-flex items-center gap-1.5 rounded-[7px] bg-[#154d42] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#226351] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Ulangi Verifikasi Wajah
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
