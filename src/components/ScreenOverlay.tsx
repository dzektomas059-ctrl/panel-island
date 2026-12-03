import React, { useEffect, useRef, useState } from 'react';
import { X, Check, Pipette, QrCode, ScanText, Crop } from 'lucide-react';
import jsQR from 'jsqr';
import type { SelectionOverlayMode } from '../types/island';
import { bridge, isTauriRuntime } from '../lib/bridge';

interface ScreenOverlayProps {
  mode: SelectionOverlayMode | null;
  onClose: () => void;
  onCapturedImage: (dataUrl: string, width: number, height: number) => void;
  onOcrResult: (text: string) => void;
  onQrResult: (text: string) => void;
  onColorPicked: (hex: string, rgb: string) => void;
  onError?: (msg: string) => void;
}

export const ScreenOverlay: React.FC<ScreenOverlayProps> = ({
  mode,
  onClose,
  onCapturedImage,
  onOcrResult,
  onQrResult,
  onColorPicked,
  onError,
}) => {
  const isTauri = isTauriRuntime();
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragEnd, setDragEnd] = useState<{ x: number; y: number } | null>(null);
  const [cursorPos, setCursorPos] = useState({ x: 320, y: 240 });
  const [hoverHex, setHoverHex] = useState('#6E87FF');
  const [hoverRgb, setHoverRgb] = useState('rgb(110, 135, 255)');
  const [hiddenForCapture, setHiddenForCapture] = useState(false);
  const [frameReady, setFrameReady] = useState(false);

  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    if (!mode) return;
    let cancelled = false;
    setFrameReady(false);
    setHiddenForCapture(false);
    setDragStart(null);
    setDragEnd(null);

    const drawImageToSnapshot = (dataUrl: string) => {
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        const canvas = snapshotCanvasRef.current;
        if (!canvas) return;
        canvas.width = img.naturalWidth || img.width;
        canvas.height = img.naturalHeight || img.height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          setFrameReady(true);
        }
      };
      img.src = dataUrl;
    };

    if (isTauri) {
      (async () => {
        try {
          const full = await bridge.captureFullscreen();
          if (cancelled) return;
          originRef.current = { x: full.originX ?? 0, y: full.originY ?? 0 };
          drawImageToSnapshot(full.dataUrl);
          await bridge.setSelectionFullscreen(true);
        } catch (err) {
          if (!cancelled) {
            onError?.(err instanceof Error ? err.message : 'Не удалось захватить экран');
            onClose();
          }
        }
      })();

      return () => {
        cancelled = true;
        bridge.setSelectionFullscreen(false).catch(() => {});
      };
    }

    // Web preview path: EyeDropper for color picker if supported; otherwise real getDisplayMedia frame
    if (mode === 'color_picker' && typeof window !== 'undefined' && 'EyeDropper' in window) {
      const ed = new (window as unknown as {
        EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> };
      }).EyeDropper();
      ed.open()
        .then((res) => {
          const hex = res.sRGBHex.toUpperCase();
          const r = parseInt(hex.slice(1, 3), 16);
          const g = parseInt(hex.slice(3, 5), 16);
          const b = parseInt(hex.slice(5, 7), 16);
          onColorPicked(hex, `rgb(${r}, ${g}, ${b})`);
          onClose();
        })
        .catch(() => onClose());
      return () => {
        cancelled = true;
      };
    }

    (async () => {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        onError?.('Браузер не поддерживает захват экрана (getDisplayMedia)');
        onClose();
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        await video.play();
        await new Promise((r) => window.requestAnimationFrame(() => r(null)));
        if (!cancelled && snapshotCanvasRef.current) {
          const canvas = snapshotCanvasRef.current;
          canvas.width = video.videoWidth || window.innerWidth;
          canvas.height = video.videoHeight || window.innerHeight;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            setFrameReady(true);
          }
        }
        stream.getTracks().forEach((tr) => tr.stop());
      } catch {
        if (!cancelled) {
          onError?.('Доступ к захвату экрана отклонён браузером');
          onClose();
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mode, isTauri]);

  if (!mode) return null;

  const sampleCanvasPixel = (clientX: number, clientY: number) => {
    const canvas = snapshotCanvasRef.current;
    if (!canvas || !frameReady || canvas.width === 0 || canvas.height === 0) return null;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    let px: number;
    let py: number;
    if (isTauri) {
      const dpr = window.devicePixelRatio || 1;
      const sx = Math.round((window.screenX + clientX) * dpr) - originRef.current.x;
      const sy = Math.round((window.screenY + clientY) * dpr) - originRef.current.y;
      px = Math.max(0, Math.min(canvas.width - 1, sx));
      py = Math.max(0, Math.min(canvas.height - 1, sy));
    } else {
      const scaleX = canvas.width / Math.max(1, window.innerWidth);
      const scaleY = canvas.height / Math.max(1, window.innerHeight);
      px = Math.max(0, Math.min(canvas.width - 1, Math.round(clientX * scaleX)));
      py = Math.max(0, Math.min(canvas.height - 1, Math.round(clientY * scaleY)));
    }

    const d = ctx.getImageData(px, py, 1, 1).data;
    const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
    const rgb = `rgb(${d[0]}, ${d[1]}, ${d[2]})`;
    return { hex, rgb };
  };

  const rect =
    dragStart && dragEnd
      ? {
          left: Math.min(dragStart.x, dragEnd.x),
          top: Math.min(dragStart.y, dragEnd.y),
          width: Math.abs(dragEnd.x - dragStart.x),
          height: Math.abs(dragEnd.y - dragStart.y),
        }
      : null;

  const finalizeSelection = async () => {
    if (!rect || rect.width < 10 || rect.height < 10) {
      onClose();
      return;
    }

    if (isTauri) {
      const dpr = window.devicePixelRatio || 1;
      const sx = Math.round((window.screenX + rect.left) * dpr);
      const sy = Math.round((window.screenY + rect.top) * dpr);
      const sw = Math.max(4, Math.round(rect.width * dpr));
      const sh = Math.max(4, Math.round(rect.height * dpr));

      setHiddenForCapture(true);
      await new Promise((r) => window.setTimeout(r, 45));

      try {
        if (mode === 'qr_scan') {
          const decoded = await bridge.scanQrRegion(sx, sy, sw, sh);
          onQrResult(decoded);
        } else if (mode === 'ocr') {
          const text = await bridge.ocrRegion(sx, sy, sw, sh);
          if (!text.trim()) {
            onError?.('Текст в выбранной области не найден');
          } else {
            onOcrResult(text);
          }
        } else {
          const res = await bridge.captureRegion(sx, sy, sw, sh);
          onCapturedImage(res.dataUrl, res.width, res.height);
        }
      } catch (err) {
        onError?.(err instanceof Error ? err.message : 'Ошибка обработки выбранной области');
      } finally {
        onClose();
      }
      return;
    }

    // Web preview path: crop real captured desktop frame
    const src = snapshotCanvasRef.current;
    if (!src || !frameReady) {
      onError?.('Кадр экрана ещё не готов');
      onClose();
      return;
    }

    const scaleX = src.width / Math.max(1, window.innerWidth);
    const scaleY = src.height / Math.max(1, window.innerHeight);
    const sx = Math.max(0, Math.round(rect.left * scaleX));
    const sy = Math.max(0, Math.round(rect.top * scaleY));
    const sw = Math.max(4, Math.min(src.width - sx, Math.round(rect.width * scaleX)));
    const sh = Math.max(4, Math.min(src.height - sy, Math.round(rect.height * scaleY)));

    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      onClose();
      return;
    }
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, sw, sh);

    if (mode === 'qr_scan') {
      const imgData = ctx.getImageData(0, 0, sw, sh);
      const decoded = jsQR(imgData.data, sw, sh);
      if (decoded?.data) {
        onQrResult(decoded.data);
      } else {
        onError?.('QR-код не найден в выбранной области');
      }
      onClose();
    } else if (mode === 'ocr') {
      const dataUrl = out.toDataURL('image/png');
      const ocrRes = await bridge.ocrWebImage(dataUrl);
      if (ocrRes.ok && ocrRes.text) {
        onOcrResult(ocrRes.text);
      } else if (ocrRes.error === 'NO_OCR_KEY') {
        onError?.('Для OCR в браузере задайте API-ключ ИИ в Настройках → ИИ');
      } else {
        onError?.(ocrRes.error || 'Текст в выбранной области не найден');
      }
      onClose();
    } else {
      onCapturedImage(out.toDataURL('image/png'), out.width, out.height);
      onClose();
    }
  };

  return (
    <div
      data-testid="screen-selection-overlay"
      onMouseMove={(e) => {
        setCursorPos({ x: e.clientX, y: e.clientY });
        if (dragStart) setDragEnd({ x: e.clientX, y: e.clientY });
        if (mode === 'color_picker') {
          const sampled = sampleCanvasPixel(e.clientX, e.clientY);
          if (sampled) {
            setHoverHex(sampled.hex);
            setHoverRgb(sampled.rgb);
          }
        }
      }}
      onMouseDown={async (e) => {
        if (mode === 'color_picker') {
          if (isTauri) {
            const dpr = window.devicePixelRatio || 1;
            const sx = Math.round((window.screenX + e.clientX) * dpr);
            const sy = Math.round((window.screenY + e.clientY) * dpr);
            setHiddenForCapture(true);
            await new Promise((r) => window.setTimeout(r, 35));
            try {
              const res = await bridge.pickScreenColor(sx, sy);
              onColorPicked(res.hex, res.rgb);
            } catch {
              const sampled = sampleCanvasPixel(e.clientX, e.clientY);
              if (sampled) onColorPicked(sampled.hex, sampled.rgb);
              else onError?.('Не удалось прочитать цвет пикселя');
            }
          } else {
            const sampled = sampleCanvasPixel(e.clientX, e.clientY);
            if (sampled) {
              onColorPicked(sampled.hex, sampled.rgb);
            } else {
              onError?.('Кадр экрана недоступен для пипетки');
            }
          }
          onClose();
          return;
        }
        setDragStart({ x: e.clientX, y: e.clientY });
        setDragEnd({ x: e.clientX, y: e.clientY });
      }}
      onMouseUp={() => {
        if (mode !== 'color_picker') finalizeSelection();
      }}
      className={`fixed inset-0 z-[70] cursor-crosshair select-none transition-opacity duration-75 ${
        hiddenForCapture ? 'opacity-0 pointer-events-none' : 'bg-black/45'
      }`}
    >
      {/* Frozen clean desktop frame in Web preview (and off-screen pixel source in Tauri) */}
      <canvas
        ref={snapshotCanvasRef}
        className={isTauri ? 'hidden' : 'fixed inset-0 w-full h-full object-cover pointer-events-none opacity-90'}
      />

      {!isTauri && frameReady && (
        <div className="fixed inset-0 bg-black/35 pointer-events-none" />
      )}

      {/* Top instruction badge */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-[#0B0D12]/95 border border-white/15 text-[#F2F5FB] text-[12.5px] flex items-center gap-2.5 shadow-xl z-10">
        {mode === 'region_screenshot' && <Crop className="w-4 h-4 text-[#6E87FF]" />}
        {mode === 'ocr' && <ScanText className="w-4 h-4 text-[#6E87FF]" />}
        {mode === 'qr_scan' && <QrCode className="w-4 h-4 text-[#6E87FF]" />}
        {mode === 'color_picker' && <Pipette className="w-4 h-4 text-[#6E87FF]" />}
        <span>
          {mode === 'color_picker'
            ? `Кликните для копирования цвета (${hoverHex})`
            : 'Выделите область на экране или нажмите Esc для отмены'}
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="p-1 rounded-full hover:bg-white/10 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Magnifier for Color Picker */}
      {mode === 'color_picker' && (
        <div
          className="fixed pointer-events-none w-24 h-24 rounded-full border-2 border-white/80 shadow-2xl flex flex-col items-center justify-center gap-1 bg-[#12151C] z-10"
          style={{ left: cursorPos.x + 18, top: cursorPos.y + 18 }}
        >
          <div className="w-7 h-7 rounded-md border border-white" style={{ backgroundColor: hoverHex }} />
          <span className="text-[10px] font-mono text-[#F2F5FB]">{hoverHex}</span>
        </div>
      )}

      {/* Selection Rectangle */}
      {rect && (
        <div
          className="fixed border-2 border-[#6E87FF] bg-[#6E87FF]/12 pointer-events-none z-10"
          style={{
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          }}
        >
          <span className="absolute -top-6 left-0 px-2 py-0.5 rounded bg-[#0B0D12] text-[11px] font-mono text-[#F2F5FB] tabular-nums">
            {Math.round(rect.width)}×{Math.round(rect.height)}
          </span>
          <span className="absolute -bottom-7 right-0 px-2 py-0.5 rounded-full bg-[#22C55E] text-[#08090C] text-[11px] inline-flex items-center gap-1">
            <Check className="w-3 h-3" /> Готово
          </span>
        </div>
      )}
    </div>
  );
};
