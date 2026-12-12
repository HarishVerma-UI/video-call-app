// Face looks for the call camera: Soft (smooth, warm, gently lit) and Hard (crisp, high
// contrast). Each camera frame is drawn on a canvas with the look's filter, and the
// canvas becomes the video track everyone else receives. Off = the raw camera.
//
// Runs on the main thread with the 2D canvas (cheap on phones). When the tab is hidden,
// browsers stop animation frames, so the caller sends the raw camera until it is back.

export type LookId = 'off' | 'soft' | 'hard';

export const LOOKS: { id: LookId; label: string; hint: string }[] = [
  { id: 'off', label: 'Natural', hint: 'Your camera as it is' },
  { id: 'soft', label: 'Soft', hint: 'Smooth skin, warm light' },
  { id: 'hard', label: 'Hard', hint: 'Crisp, high contrast' },
];

/** Draw passes per look: a base layer, then an optional glow layer on top. */
const PASSES: Record<Exclude<LookId, 'off'>, { filter: string; alpha: number }[]> = {
  soft: [
    { filter: 'brightness(1.06) saturate(1.08) contrast(0.94) sepia(0.06)', alpha: 1 },
    { filter: 'blur(2.5px) brightness(1.1) saturate(1.05)', alpha: 0.42 }, // smooths skin, keeps the outline
  ],
  hard: [{ filter: 'contrast(1.22) saturate(1.18) brightness(1.03)', alpha: 1 }],
};

const STORE_KEY = 'huddle:call-look';
export const savedLook = (): LookId => {
  try { const v = localStorage.getItem(STORE_KEY); return v === 'soft' || v === 'hard' ? v : 'off'; } catch { return 'off'; }
};
export const saveLook = (id: LookId) => { try { localStorage.setItem(STORE_KEY, id); } catch { /* private mode */ } };

let supported: boolean | null = null;
/** Canvas filters and canvas capture are needed (Chrome, Edge, Firefox, Safari 18+). */
export function looksSupported(): boolean {
  if (supported !== null) return supported;
  try {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    if (!ctx || typeof c.captureStream !== 'function') return (supported = false);
    ctx.filter = 'blur(1px)';
    supported = ctx.filter === 'blur(1px)';
  } catch { supported = false; }
  return supported;
}

export interface LookPipeline {
  /** The filtered camera track to send. */
  track: MediaStreamTrack;
  setLook: (id: LookId) => void;
  stop: () => void;
}

/** Start drawing `source` (a camera track) with a look. */
export function startLook(source: MediaStreamTrack, look: Exclude<LookId, 'off'>): LookPipeline {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = new MediaStream([source]);
  void video.play().catch(() => {});
  const settings = source.getSettings();
  const canvas = document.createElement('canvas');
  canvas.width = settings.width || 1280;
  canvas.height = settings.height || 720;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const fps = Math.min(30, Math.round(settings.frameRate || 30));
  const out = canvas.captureStream(fps).getVideoTracks()[0];
  let current = look;
  let stopped = false;
  let handle = 0;

  const draw = () => {
    if (stopped) return;
    if (video.readyState >= 2) {
      const w = video.videoWidth || canvas.width;
      const h = video.videoHeight || canvas.height;
      if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; }
      for (const p of PASSES[current]) {
        ctx.globalAlpha = p.alpha;
        ctx.filter = p.filter;
        ctx.drawImage(video, 0, 0, w, h);
      }
      ctx.globalAlpha = 1;
      ctx.filter = 'none';
    }
    schedule();
  };
  // requestVideoFrameCallback draws once per camera frame; rAF is the fallback.
  const rvfc = (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }).requestVideoFrameCallback?.bind(video);
  const schedule = () => { handle = rvfc ? rvfc(draw) : requestAnimationFrame(draw); };
  schedule();

  // Mirror the camera's on/off state on the filtered track.
  out.enabled = source.enabled;

  return {
    track: out,
    setLook: (id) => { if (id !== 'off') current = id; },
    stop: () => {
      stopped = true;
      if (!rvfc) cancelAnimationFrame(handle);
      out.stop();
      video.srcObject = null;
    },
  };
}
