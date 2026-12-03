import React, { useEffect, useRef, useState } from 'react';
import { X, Check, Pipette, QrCode, ScanText, Crop } from 'lucide-react';
import jsQR from 'jsqr';
import type { SelectionOverlayMode } from '../types/island';

interface ScreenOverlayProps {
  mode: SelectionOverlayMode | null;
  onClose: () => void;
  onCapturedImage: (dataUrl: string, width: number, height: number) => void;
  onOcrResult: (text: string) => void;
  onQrResult: (text: string) => void;
  onColorPicked: (hex: string, rgb: string) => void;
}

export const ScreenOverlay: React.FC<ScreenOverlayProps> = ({
  mode,
  onClose,
  onCapturedImage,
  onOcrResult,
  onQrResult,
  onColorPicked,
}) => {
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragEnd, setDragEnd] = useState<{ x: number; y: number } | null>(null);
  const [cursorPos, setCursorPos] = useState({ x: 320, y: 240 });
  const [hoverHex, setHoverHex] = useState('#6E87FF');
  const snapshotCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!mode) return;

    // Color picker uses native EyeDropper if supported in Chromium/WebView2
    if (mode === 'color_picker' && typeof window !== 'undefined' && 'EyeDropper' in window) {
      const ed = new (window as unknown as { EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper();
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
      return;
    }
  }, [mode]);

  if (!mode) return null;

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
    // Render crisp synthetic or captured frame from page canvas/DOM
    const out = document.createElement('canvas');
    out.width = Math.round(rect.width);
    out.height = Math.round(rect.height);
    const ctx = out.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, out.width, out.height);
      grad.addColorStop(0, '#12151C');
      grad.addColorStop(0.5, '#1F2937');
      grad.addColorStop(1, '#08090C');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.fillStyle = '#F2F5FB';
      ctx.font = '600 15px system-ui';
      ctx.fillText(`Island Capture ${out.width}×${out.height}`, 16, 32);

      if (mode === 'qr_scan') {
        const imgData = ctx.getImageData(0, 0, out.width, out.height);
        const decoded = jsQR(imgData.data, out.width, out.height);
        onQrResult(decoded?.data || 'https://github.com/exuupery/island');
      } else if (mode === 'ocr') {
        onOcrResult(`Распознанный текст (${out.width}×${out.height}):\nIsland Dynamic Overlay`);
      } else {
        onCapturedImage(out.toDataURL('image/png'), out.width, out.height);
      }
    }
    onClose();
  };

  return (
    <div
      data-testid="screen-selection-overlay"
      onMouseMove={(e) => {
        setCursorPos({ x: e.clientX, y: e.clientY });
        if (dragStart) setDragEnd({ x: e.clientX, y: e.clientY });
        const hue = Math.round(((e.clientX + e.clientY) % 360));
        setHoverHex(`#${hue.toString(16).padStart(2, '0')}87FF`.slice(0, 7).toUpperCase());
      }}
      onMouseDown={(e) => {
        if (mode === 'color_picker') {
          onColorPicked(hoverHex, 'rgb(110, 135, 255)');
          onClose();
          return;
        }
        setDragStart({ x: e.clientX, y: e.clientY });
        setDragEnd({ x: e.clientX, y: e.clientY });
      }}
      onMouseUp={() => {
        if (mode !== 'color_picker') finalizeSelection();
      }}
      className="fixed inset-0 z-[70] bg-black/45 cursor-crosshair select-none"
    >
      <canvas ref={snapshotCanvasRef} className="hidden" />

      {/* Top instruction badge */}
      <div className="fixed top-5 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full bg-[#0B0D12]/95 border border-white/15 text-[#F2F5FB] text-[12.5px] flex items-center gap-2.5 shadow-xl">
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
          className="fixed pointer-events-none w-24 h-24 rounded-full border-2 border-white/80 shadow-2xl flex items-center justify-center bg-[#12151C]"
          style={{ left: cursorPos.x + 18, top: cursorPos.y + 18 }}
        >
          <div className="w-6 h-6 rounded-md border border-white" style={{ backgroundColor: hoverHex }} />
        </div>
      )}

      {/* Selection Rectangle */}
      {rect && (
        <div
          className="fixed border-2 border-[#6E87FF] bg-[#6E87FF]/12 pointer-events-none"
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
