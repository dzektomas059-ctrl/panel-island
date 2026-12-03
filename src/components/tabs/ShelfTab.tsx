import React, { useEffect, useRef, useState } from 'react';
import {
  Smartphone,
  GripVertical,
  Trash2,
  Upload,
  Monitor,
  ExternalLink,
  Copy,
  Check,
} from 'lucide-react';
import type { ShelfItem } from '../../types/island';
import type { Translations } from '../../i18n/translations';
import { bridge } from '../../lib/bridge';

interface ShelfTabProps {
  items: ShelfItem[];
  isLightTheme: boolean;
  t: Translations;
  onUploadFiles: (files: File[]) => Promise<void>;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
}

function formatClockTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return 'вчера';
}

function getExtColor(ext: string): string {
  const e = ext.toUpperCase();
  if (e === 'PDF') return '#C83E3B';
  if (['PNG', 'JPG', 'JPEG', 'WEBP', 'SVG'].includes(e)) return '#3B82F6';
  if (['ZIP', 'RAR', '7Z'].includes(e)) return '#D97706';
  return '#5A6577';
}

export const ShelfTab: React.FC<ShelfTabProps> = ({
  items,
  isLightTheme,
  t,
  onUploadFiles,
  onDeleteItem,
  onClearAll,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [draggingOver, setDraggingOver] = useState(false);
  const [phoneSession, setPhoneSession] = useState<{
    token: string;
    shareUrl: string;
    qrDataUrl: string;
    connected: boolean;
  } | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const loadPhoneSession = async () => {
    const sess = await bridge.getPhoneSession();
    setPhoneSession(sess);
  };

  useEffect(() => {
    loadPhoneSession().catch(() => {});
  }, []);

  const handleConnectClick = async () => {
    if (showQr) {
      await bridge.disconnectPhone();
      setShowQr(false);
      await loadPhoneSession();
    } else {
      await loadPhoneSession();
      setShowQr(true);
    }
  };

  const cardSurface = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';

  return (
    <div className="px-5 pb-4 grid grid-cols-[210px_1fr] gap-4 h-full select-none">
      {/* Left: Phone QR Connect Card */}
      <div className={`${cardSurface} rounded-[20px] p-3.5 flex flex-col justify-between`}>
        <div>
          <div className="flex items-center gap-2.5 mb-3">
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-mono tabular-nums ${
                phoneSession?.connected
                  ? 'bg-[#22C55E]/20 text-[#4ADE80]'
                  : isLightTheme
                    ? 'bg-black/8 text-[#545C70]'
                    : 'bg-[#1F2430] text-[#858EA3]'
              }`}
            >
              {phoneSession?.connected ? 'OK' : '- -'}
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold leading-tight">{t.shelf.phone}</div>
              <div className="text-[11px] text-[#858EA3] leading-tight">
                {phoneSession?.connected ? t.shelf.connected : t.shelf.notConnected}
              </div>
            </div>
          </div>

          <div
            className={`rounded-[16px] border border-dashed p-3 flex flex-col items-center justify-center text-center min-h-[194px] ${
              isLightTheme ? 'border-black/15 bg-white/50' : 'border-[rgba(200,220,255,0.14)] bg-[#0E1016]'
            }`}
          >
            {showQr && phoneSession ? (
              <div className="flex flex-col items-center gap-2 w-full">
                <img
                  src={phoneSession.qrDataUrl}
                  alt="Phone share QR"
                  className="w-32 h-32 rounded-xl border border-white/10"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(phoneSession.shareUrl).catch(() => {});
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 1500);
                    }}
                    className="px-2 py-1 rounded-lg bg-[#1F2430] text-[10.5px] text-[#F2F5FB] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3 h-3 text-[#22C55E]" /> : <Copy className="w-3 h-3" />}
                    URL
                  </button>
                  <a
                    href={phoneSession.shareUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2 py-1 rounded-lg bg-[#1F2430] text-[10.5px] text-[#6E87FF] inline-flex items-center gap-1"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Открыть
                  </a>
                </div>
              </div>
            ) : (
              <>
                <Smartphone className="w-5 h-5 text-[#545C70] mb-2.5" />
                <p className="text-[11.5px] text-[#858EA3] leading-relaxed">{t.shelf.phoneDesc}</p>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleConnectClick}
          className={`w-full py-2.5 rounded-[14px] text-[13px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
            showQr
              ? 'bg-[#1F2430] text-[#F2F5FB] hover:bg-[#272D3D]'
              : 'bg-[#7C96FF] hover:bg-[#6E87FF] text-[#08090C]'
          }`}
        >
          <Smartphone className="w-4 h-4" />
          {showQr ? t.shelf.disconnect : t.shelf.connect}
        </button>
      </div>

      {/* Right: Shelf Files Area */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDraggingOver(true);
        }}
        onDragLeave={() => setDraggingOver(false)}
        onDrop={async (e) => {
          e.preventDefault();
          setDraggingOver(false);
          if (e.dataTransfer.files?.length) {
            await onUploadFiles(Array.from(e.dataTransfer.files));
          }
        }}
        className={`flex flex-col justify-between rounded-[20px] p-2 transition-colors ${
          draggingOver ? 'bg-[#6E87FF]/10 ring-1 ring-[#6E87FF]' : ''
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={async (e) => {
            if (e.target.files?.length) {
              await onUploadFiles(Array.from(e.target.files));
              e.target.value = '';
            }
          }}
        />

        {/* Top Bar */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`px-3.5 py-1.5 rounded-full text-[12.5px] font-medium inline-flex items-center gap-2 cursor-pointer ${
                isLightTheme ? 'bg-[#E2E6F0] text-[#0D111A]' : 'bg-[#1A1E28] text-[#F2F5FB] hover:bg-[#232836]'
              }`}
            >
              <GripVertical className="w-3.5 h-3.5 text-[#858EA3]" />
              <span>{t.shelf.dragAll}</span>
              <span className="text-[#858EA3] tabular-nums">{items.length}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Загрузить файлы на полку"
              className="p-2 rounded-full bg-[#161922] hover:bg-[#1F2430] text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClearAll}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 text-[12.5px] text-[#858EA3] hover:text-[#EF4444] disabled:opacity-40 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {t.shelf.clear}
          </button>
        </div>

        {/* File Cards Shelf */}
        {items.length === 0 ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-[#545C70] hover:text-[#858EA3] cursor-pointer"
          >
            <Upload className="w-6 h-6" />
            <span className="text-[13px]">{draggingOver ? t.shelf.dropPrompt : t.shelf.empty}</span>
          </button>
        ) : (
          <div className="flex-1 flex items-center gap-5 px-4 overflow-x-auto island-scroll">
            {items.map((item) => {
              const badgeColor = getExtColor(item.ext);
              return (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('DownloadURL', `${item.mimeType}:${item.name}:${window.location.origin}${item.downloadUrl}`);
                    e.dataTransfer.setData('text/plain', item.name);
                  }}
                  onDoubleClick={() => window.open(item.downloadUrl, '_blank', 'noopener')}
                  className="group relative flex flex-col items-center w-[98px] shrink-0 cursor-grab active:cursor-grabbing"
                >
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    aria-label={`Удалить ${item.name}`}
                    className="hidden group-hover:flex absolute -top-2 right-1 z-20 w-5 h-5 rounded-full bg-[#1F2430] border border-white/15 text-[#858EA3] hover:text-[#EF4444] items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>

                  {/* File Icon Card */}
                  {item.previewUrl ? (
                    <div className="w-[74px] h-[86px] rounded-[12px] bg-[#E2E8F0] p-1.5 shadow-lg flex items-center justify-center overflow-hidden">
                      <img src={item.previewUrl} alt={item.name} className="w-full h-full object-cover rounded-[8px]" />
                    </div>
                  ) : (
                    <div
                      className="w-[72px] h-[86px] rounded-[12px] p-3 flex flex-col justify-between shadow-lg relative overflow-hidden"
                      style={{ backgroundColor: badgeColor }}
                    >
                      <div className="space-y-1.5 opacity-45">
                        <div className="h-1 w-9 bg-white rounded-full" />
                        <div className="h-1 w-11 bg-white rounded-full" />
                        <div className="h-1 w-7 bg-white rounded-full" />
                      </div>
                      <span className="text-[13px] font-bold tracking-tight text-white">{item.ext.slice(0, 4)}</span>
                    </div>
                  )}

                  {/* Shelf Horizon Line & Reflection */}
                  <div className="w-full h-[1px] bg-gradient-to-r from-transparent via-white/25 to-transparent mt-2 mb-2" />

                  <div className="text-[12px] font-medium truncate w-full text-center">{item.name}</div>
                  <div className="flex items-center gap-1 text-[11px] text-[#858EA3] mt-0.5">
                    {item.source === 'phone' ? (
                      <Smartphone className="w-3 h-3 text-[#6E87FF]" />
                    ) : (
                      <Monitor className="w-3 h-3" />
                    )}
                    <span className="tabular-nums">{formatClockTime(item.createdAt)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="text-center text-[11.5px] text-[#545C70] pb-1">{t.shelf.hint}</div>
      </div>
    </div>
  );
};
