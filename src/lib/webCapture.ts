export interface WebCaptureFrameResult {
  canvas: HTMLCanvasElement;
  usedFallback: boolean;
}

function loadBackdropImage(src: string, timeoutMs = 450): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    let settled = false;
    const done = (val: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = window.setTimeout(() => done(null), timeoutMs);
    img.onload = () => {
      window.clearTimeout(timer);
      done(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      done(null);
    };
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export async function renderWorkspaceStageCanvas(opts?: {
  isLightTheme?: boolean;
  width?: number;
  height?: number;
}): Promise<HTMLCanvasElement> {
  const isLightTheme = Boolean(opts?.isLightTheme);
  const w = Math.max(640, Math.round(opts?.width || (typeof window !== 'undefined' ? window.innerWidth : 1280)));
  const h = Math.max(420, Math.round(opts?.height || (typeof window !== 'undefined' ? window.innerHeight : 720)));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  const bgGrad = ctx.createLinearGradient(0, 0, w, h);
  if (isLightTheme) {
    bgGrad.addColorStop(0, '#E8ECF5');
    bgGrad.addColorStop(0.55, '#DCE2EE');
    bgGrad.addColorStop(1, '#CED6E7');
  } else {
    bgGrad.addColorStop(0, '#090B10');
    bgGrad.addColorStop(0.55, '#0F131C');
    bgGrad.addColorStop(1, '#07080B');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const img = await loadBackdropImage('/src/assets/images/desktop_silk_backdrop_1796304959777.jpg');
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;
    ctx.save();
    ctx.globalAlpha = isLightTheme ? 0.55 : 0.88;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  // Subtle decorative desktop preview cards so region crop & color picker have rich colors
  const cardW = Math.min(360, Math.round(w * 0.32));
  const cardH = 148;
  const cardX = Math.round(w * 0.1);
  const cardY = Math.round(h * 0.62);

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fillStyle = isLightTheme ? 'rgba(255,255,255,0.82)' : 'rgba(14,17,24,0.82)';
  ctx.fill();
  ctx.strokeStyle = isLightTheme ? 'rgba(15,23,42,0.12)' : 'rgba(200,220,255,0.12)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const swatches = ['#6E87FF', '#E11D64', '#22C55E', '#F5A623', '#38BDF8'];
  swatches.forEach((hex, idx) => {
    drawRoundedRect(ctx, cardX + 20 + idx * 42, cardY + 24, 32, 32, 10);
    ctx.fillStyle = hex;
    ctx.fill();
  });

  ctx.fillStyle = isLightTheme ? '#0D111A' : '#F2F5FB';
  ctx.font = '600 15px Inter, system-ui, sans-serif';
  ctx.fillText('Island Desktop Capture', cardX + 20, cardY + 86);
  ctx.fillStyle = isLightTheme ? '#545C70' : '#858EA3';
  ctx.font = '400 12.5px Inter, system-ui, sans-serif';
  ctx.fillText(`${w}×${h} · Preview Workspace`, cardX + 20, cardY + 110);
  ctx.restore();

  // Top collapsed pill silhouette reference
  ctx.save();
  drawRoundedRect(ctx, w / 2 - 120, 0, 240, 42, 18);
  ctx.fillStyle = isLightTheme ? 'rgba(246,247,251,0.96)' : 'rgba(8,9,12,0.96)';
  ctx.fill();
  ctx.restore();

  return canvas;
}

export async function captureWebDisplayOrFallback(opts?: {
  isLightTheme?: boolean;
}): Promise<WebCaptureFrameResult> {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getDisplayMedia) {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => window.requestAnimationFrame(() => r(null)));

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || window.innerWidth;
      canvas.height = video.videoHeight || window.innerHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
      stream.getTracks().forEach((tr) => tr.stop());
      return { canvas, usedFallback: false };
    } catch {
      // Blocked by iframe Permissions-Policy or user browser settings -> fall through to workspace canvas
    }
  }

  const canvas = await renderWorkspaceStageCanvas(opts);
  return { canvas, usedFallback: true };
}

export async function acquireRecordingStreamOrFallback(opts?: {
  isLightTheme?: boolean;
}): Promise<{ stream: MediaStream; stopExtra: () => void; usedFallback: boolean }> {
  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getDisplayMedia) {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      return { stream, stopExtra: () => {}, usedFallback: false };
    } catch {
      // Fallback to workspace canvas captureStream when iframe/browser blocks display-capture
    }
  }

  const base = await renderWorkspaceStageCanvas({
    isLightTheme: opts?.isLightTheme,
    width: 960,
    height: 540,
  });
  const canvas = document.createElement('canvas');
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext('2d');
  let rafId = 0;
  const startMs = performance.now();

  const tick = () => {
    if (ctx) {
      ctx.drawImage(base, 0, 0);
      const elapsed = ((performance.now() - startMs) / 1000).toFixed(1);
      ctx.save();
      ctx.fillStyle = 'rgba(239,68,68,0.92)';
      ctx.beginPath();
      ctx.arc(36, 36, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F2F5FB';
      ctx.font = '600 13px monospace';
      ctx.fillText(`REC ${elapsed}s`, 50, 41);
      ctx.restore();
    }
    rafId = window.requestAnimationFrame(tick);
  };
  tick();

  const stream = canvas.captureStream(24);
  return {
    stream,
    stopExtra: () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    },
    usedFallback: true,
  };
}
