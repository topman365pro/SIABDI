'use client';

import type { Point2D } from '@siabdi/core/face-math';

type FaceApiModule = typeof import('@vladmandic/face-api/dist/face-api.esm.js');

export interface ModelLoadProgress {
  trackingPercent: number;
  trackingReady: boolean;
  recognitionPercent: number;
  recognitionReady: boolean;
  overallPercent: number;
  allReady: boolean;
  loadedBytes: number;
  totalBytes: number;
  stageLabel: string;
}

const TINY_DETECTOR_FALLBACK_BYTES = 194_000;
const LANDMARK_68_FALLBACK_BYTES = 356_000;
const RECOGNITION_FALLBACK_BYTES = 6_444_000;

let faceApiPromise: Promise<FaceApiModule> | null = null;
let trackingModelsPromise: Promise<void> | null = null;
let recognitionModelPromise: Promise<void> | null = null;
let trackingWarmedUp = false;

let progressState: ModelLoadProgress = {
  trackingPercent: 0,
  trackingReady: false,
  recognitionPercent: 0,
  recognitionReady: false,
  overallPercent: 0,
  allReady: false,
  loadedBytes: 0,
  totalBytes:
    TINY_DETECTOR_FALLBACK_BYTES +
    LANDMARK_68_FALLBACK_BYTES +
    RECOGNITION_FALLBACK_BYTES,
  stageLabel: 'Menyiapkan mesin AI wajah...',
};

const listeners = new Set<(p: ModelLoadProgress) => void>();

function updateProgress(patch: Partial<ModelLoadProgress>) {
  progressState = { ...progressState, ...patch };
  const overallPercent = Math.round(
    progressState.trackingPercent * 0.25 +
      progressState.recognitionPercent * 0.75,
  );
  const allReady =
    progressState.trackingReady && progressState.recognitionReady;
  progressState = {
    ...progressState,
    overallPercent: allReady ? 100 : overallPercent,
    allReady,
    stageLabel: allReady
      ? 'Model pengenalan wajah siap'
      : progressState.stageLabel,
  };
  for (const listener of listeners) {
    listener(progressState);
  }
}

export function getModelLoadProgress(): ModelLoadProgress {
  return progressState;
}

export function subscribeModelLoadProgress(
  listener: (p: ModelLoadProgress) => void,
): () => void {
  listeners.add(listener);
  listener(progressState);
  return () => {
    listeners.delete(listener);
  };
}

async function fetchWithProgress(
  url: string,
  fallbackBytes: number,
  onBytes: (loaded: number, total: number) => void,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'force-cache' });
  } catch {
    res = await fetch(url);
  }
  if (!res.ok) {
    throw new Error(`Gagal mengunduh model (${res.status})`);
  }

  const headerLen = Number(res.headers.get('content-length') || 0);
  const total = headerLen > 0 ? headerLen : fallbackBytes;

  if (!res.body) {
    await res.arrayBuffer();
    onBytes(total, total);
    return;
  }

  const reader = res.body.getReader();
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      loaded = Math.min(total, loaded + value.byteLength);
      onBytes(loaded, total);
    }
  }
  onBytes(total, total);
}

async function getFaceApi(): Promise<FaceApiModule> {
  if (typeof window === 'undefined') {
    throw new Error('face-api hanya dapat dijalankan di browser.');
  }
  if (!faceApiPromise) {
    faceApiPromise = import('@vladmandic/face-api/dist/face-api.esm.js');
  }
  return faceApiPromise;
}

/**
 * Memuat model pelacakan ringan (~537 KB total: tinyFaceDetector + faceLandmark68Net)
 * sambil melaporkan progres unduhan byte secara langsung.
 */
export async function loadTrackingModels(modelUrl = '/models'): Promise<void> {
  if (!trackingModelsPromise) {
    trackingModelsPromise = (async () => {
      updateProgress({
        trackingPercent: 5,
        stageLabel: 'Menyiapkan mesin AI...',
      });

      const faceapi = await getFaceApi();
      const tfNs = (
        faceapi as unknown as { tf?: { ready?: () => Promise<void> } }
      ).tf;
      if (tfNs?.ready) {
        await tfNs.ready();
      }

      let detLoaded = 0;
      let detTotal = TINY_DETECTOR_FALLBACK_BYTES;
      let lmLoaded = 0;
      let lmTotal = LANDMARK_68_FALLBACK_BYTES;

      const emitTrackingBytes = () => {
        const combinedLoaded = detLoaded + lmLoaded;
        const combinedTotal = Math.max(1, detTotal + lmTotal);
        const ratio = Math.min(1, combinedLoaded / combinedTotal);
        const trackingPercent = Math.round(10 + ratio * 65);
        updateProgress({
          trackingPercent,
          loadedBytes: combinedLoaded,
          totalBytes: combinedTotal + RECOGNITION_FALLBACK_BYTES,
          stageLabel: 'Mengunduh model deteksi wajah...',
        });
      };

      await Promise.all([
        fetchWithProgress(
          `${modelUrl}/tiny_face_detector_model.bin`,
          TINY_DETECTOR_FALLBACK_BYTES,
          (l, t) => {
            detLoaded = l;
            detTotal = t;
            emitTrackingBytes();
          },
        ),
        fetchWithProgress(
          `${modelUrl}/face_landmark_68_model.bin`,
          LANDMARK_68_FALLBACK_BYTES,
          (l, t) => {
            lmLoaded = l;
            lmTotal = t;
            emitTrackingBytes();
          },
        ),
      ]);

      updateProgress({
        trackingPercent: 80,
        stageLabel: 'Memuat detektor landmark wajah...',
      });

      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(modelUrl),
        faceapi.nets.faceLandmark68Net.loadFromUri(modelUrl),
      ]);

      updateProgress({
        trackingPercent: 92,
        stageLabel: 'Mengoptimalkan kamera AI...',
      });

      if (!trackingWarmedUp) {
        trackingWarmedUp = true;
        try {
          const warmCanvas = document.createElement('canvas');
          warmCanvas.width = 64;
          warmCanvas.height = 64;
          await faceapi
            .detectSingleFace(
              warmCanvas,
              new faceapi.TinyFaceDetectorOptions({
                inputSize: 160,
                scoreThreshold: 0.9,
              }),
            )
            .withFaceLandmarks();
        } catch {
          // Ignore warmup failure on restricted canvases
        }
      }

      updateProgress({
        trackingPercent: 100,
        trackingReady: true,
        stageLabel: progressState.recognitionReady
          ? 'Model pengenalan wajah siap'
          : 'Mengunduh model pengenalan wajah...',
      });
    })().catch((err) => {
      trackingModelsPromise = null;
      updateProgress({
        trackingPercent: 0,
        trackingReady: false,
        stageLabel: 'Gagal memuat model deteksi wajah.',
      });
      throw err;
    });
  }
  return trackingModelsPromise;
}

/**
 * Memuat model ekstraksi sidik wajah 128-dimensi (~6.1 MB) secara bertahap dengan progres byte.
 */
export async function loadRecognitionModel(modelUrl = '/models'): Promise<void> {
  if (!recognitionModelPromise) {
    recognitionModelPromise = (async () => {
      const faceapi = await getFaceApi();
      const tfNs = (
        faceapi as unknown as { tf?: { ready?: () => Promise<void> } }
      ).tf;
      if (tfNs?.ready) {
        await tfNs.ready();
      }

      const trackingBytes =
        TINY_DETECTOR_FALLBACK_BYTES + LANDMARK_68_FALLBACK_BYTES;

      await fetchWithProgress(
        `${modelUrl}/face_recognition_model.bin`,
        RECOGNITION_FALLBACK_BYTES,
        (loaded, total) => {
          const ratio = Math.min(1, loaded / Math.max(1, total));
          updateProgress({
            recognitionPercent: Math.round(ratio * 85),
            loadedBytes: trackingBytes + loaded,
            totalBytes: trackingBytes + total,
            stageLabel: 'Mengunduh model pengenalan wajah...',
          });
        },
      );

      updateProgress({
        recognitionPercent: 90,
        stageLabel: 'Menginisialisasi pengenal wajah...',
      });

      await faceapi.nets.faceRecognitionNet.loadFromUri(modelUrl);

      updateProgress({
        recognitionPercent: 100,
        recognitionReady: true,
      });
    })().catch((err) => {
      recognitionModelPromise = null;
      updateProgress({
        recognitionPercent: 0,
        recognitionReady: false,
        stageLabel: 'Gagal memuat model pengenalan wajah.',
      });
      throw err;
    });
  }
  return recognitionModelPromise;
}

export async function preloadAllFaceModels(modelUrl = '/models'): Promise<void> {
  await loadTrackingModels(modelUrl);
  await loadRecognitionModel(modelUrl);
}

export async function loadFaceModels(modelUrl = '/models'): Promise<void> {
  await preloadAllFaceModels(modelUrl);
}

export interface TrackedFaceFrame {
  faceCount: number;
  score: number;
  box: { x: number; y: number; width: number; height: number };
  landmarks68: Point2D[];
}

export interface DetectedFaceFrame extends TrackedFaceFrame {
  descriptor: number[];
}

/**
 * Pelacakan cepat tiap frame (tanpa faceRecognitionNet) agar Safari & HP tetap ringan.
 */
export async function detectFaceTracking(
  videoEl: HTMLVideoElement,
  overlayCanvas?: HTMLCanvasElement | null,
): Promise<TrackedFaceFrame | null> {
  if (
    !videoEl ||
    videoEl.readyState < 2 ||
    videoEl.videoWidth === 0 ||
    videoEl.videoHeight === 0
  ) {
    return null;
  }

  const faceapi = await getFaceApi();
  await loadTrackingModels();

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 160,
    scoreThreshold: 0.45,
  });

  const all = await faceapi
    .detectAllFaces(videoEl, options)
    .withFaceLandmarks();

  if (overlayCanvas) {
    if (
      overlayCanvas.width !== videoEl.videoWidth ||
      overlayCanvas.height !== videoEl.videoHeight
    ) {
      overlayCanvas.width = videoEl.videoWidth;
      overlayCanvas.height = videoEl.videoHeight;
    }
    const ctx = overlayCanvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

      for (const det of all) {
        const box = det.detection.box;
        ctx.strokeStyle = all.length === 1 ? '#d5f386' : '#f59e0b';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(box.x, box.y, box.width, box.height);

        ctx.fillStyle = all.length === 1 ? '#d5f386' : '#f59e0b';
        for (const pt of det.landmarks.positions) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  if (all.length === 0) return null;

  const sorted = [...all].sort(
    (a, b) =>
      b.detection.box.width * b.detection.box.height -
      a.detection.box.width * a.detection.box.height,
  );
  const primary = sorted[0];

  return {
    faceCount: all.length,
    score: primary.detection.score,
    box: {
      x: primary.detection.box.x,
      y: primary.detection.box.y,
      width: primary.detection.box.width,
      height: primary.detection.box.height,
    },
    landmarks68: primary.landmarks.positions.map((p) => ({ x: p.x, y: p.y })),
  };
}

/**
 * Ekstraksi descriptor 128-dimensi sekali saja saat dibutuhkan (saat ambil foto / selesai liveness).
 */
export async function extractFaceDescriptor(
  videoEl: HTMLVideoElement,
): Promise<DetectedFaceFrame | null> {
  if (
    !videoEl ||
    videoEl.readyState < 2 ||
    videoEl.videoWidth === 0 ||
    videoEl.videoHeight === 0
  ) {
    return null;
  }

  const faceapi = await getFaceApi();
  await Promise.all([loadTrackingModels(), loadRecognitionModel()]);

  const options = new faceapi.TinyFaceDetectorOptions({
    inputSize: 224,
    scoreThreshold: 0.45,
  });

  const all = await faceapi
    .detectAllFaces(videoEl, options)
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (all.length === 0) return null;

  const sorted = [...all].sort(
    (a, b) =>
      b.detection.box.width * b.detection.box.height -
      a.detection.box.width * a.detection.box.height,
  );
  const primary = sorted[0];

  return {
    faceCount: all.length,
    score: primary.detection.score,
    box: {
      x: primary.detection.box.x,
      y: primary.detection.box.y,
      width: primary.detection.box.width,
      height: primary.detection.box.height,
    },
    landmarks68: primary.landmarks.positions.map((p) => ({ x: p.x, y: p.y })),
    descriptor: Array.from(primary.descriptor),
  };
}

export function captureVideoSnapshot(
  videoEl: HTMLVideoElement,
  maxWidth = 360,
  quality = 0.72,
): string {
  const vw = videoEl.videoWidth || 480;
  const vh = videoEl.videoHeight || 360;
  const scale = Math.min(1, maxWidth / vw);
  const width = Math.round(vw * scale);
  const height = Math.round(vh * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Gagal membuat kanvas foto.');
  ctx.translate(width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(videoEl, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}
