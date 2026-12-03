import React, { useMemo, useState } from 'react';
import {
  Search,
  Trash2,
  Pin,
  Image as ImageIcon,
  File,
  QrCode,
  Sparkles,
  Copy,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import type { ClipboardItem } from '../../types/island';
import type { Translations } from '../../i18n/translations';

interface ClipboardTabProps {
  items: ClipboardItem[];
  isLightTheme: boolean;
  t: Translations;
  onPasteItem: (item: ClipboardItem, copyOnly: boolean) => void;
  onTogglePin: (id: string, pinned: boolean) => void;
  onDeleteItem: (id: string) => void;
  onClearUnpinned: () => void;
}

type ClipFilter = 'all' | 'text' | 'image' | 'file' | 'pinned';

function formatRelativeTime(ts: number): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 60) return `${diffMin} мин`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs} ч`;
  return `${Math.floor(hrs / 24)} д`;
}

export const ClipboardTab: React.FC<ClipboardTabProps> = ({
  items,
  isLightTheme,
  t,
  onPasteItem,
  onTogglePin,
  onDeleteItem,
  onClearUnpinned,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ClipFilter>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [qrPreview, setQrPreview] = useState<{ text: string; url: string } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'pinned' && !item.pinned) return false;
      if (filter === 'text' && item.kind !== 'text' && item.kind !== 'color') return false;
      if (filter === 'image' && item.kind !== 'image') return false;
      if (filter === 'file' && item.kind !== 'file') return false;
      if (!q) return true;
      return (
        item.previewText.toLowerCase().includes(q) ||
        item.sourceApp.toLowerCase().includes(q)
      );
    });
  }, [items, filter, query]);

  const showQr = async (text: string) => {
    const url = await QRCode.toDataURL(text, {
      width: 220,
      margin: 1,
      color: { dark: '#F2F5FB', light: '#12151C' },
    });
    setQrPreview({ text, url });
  };

  const surfaceCls = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';

  return (
    <div
      className="px-5 pb-4 flex flex-col h-full select-none"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSelectedIndex((i) => Math.max(0, i - 1));
        } else if (e.key === 'Enter' && filtered[selectedIndex]) {
          onPasteItem(filtered[selectedIndex], e.shiftKey);
        }
      }}
    >
      {/* Top search & trash row */}
      <div className="flex items-center gap-2 mb-2.5">
        <div
          className={`flex-1 flex items-center gap-2.5 rounded-full px-4 h-10 ${
            isLightTheme ? 'bg-[#ECEEF4] border border-black/8' : 'bg-[#161922] border border-[rgba(200,220,255,0.06)]'
          }`}
        >
          <Search className="w-4 h-4 text-[#858EA3] shrink-0" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder={t.clipboard.searchPlaceholder}
            className="w-full bg-transparent text-[13.5px] placeholder-[#545C70] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Очистить поиск"
              className="text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onClearUnpinned}
          aria-label={t.clipboard.clearAll}
          title={t.clipboard.clearAll}
          className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            isLightTheme
              ? 'bg-[#ECEEF4] hover:bg-[#E2E6F0] text-[#545C70]'
              : 'bg-[#161922] hover:bg-[#1C202B] text-[#858EA3] hover:text-[#EF4444] border border-[rgba(200,220,255,0.06)]'
          }`}
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>

      {/* Filter pills */}
      <div className="flex items-center gap-1.5 mb-2.5 overflow-x-auto no-scrollbar">
        {(
          [
            ['all', t.clipboard.all],
            ['text', t.clipboard.text],
            ['image', t.clipboard.images],
            ['file', t.clipboard.files],
            ['pinned', t.clipboard.pinned],
          ] as [ClipFilter, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setFilter(key);
              setSelectedIndex(0);
            }}
            className={`px-3 py-1 rounded-full text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              filter === key
                ? isLightTheme
                  ? 'bg-[#0D111A] text-white'
                  : 'bg-[#1F2430] text-[#F2F5FB] border border-[rgba(210,228,255,0.12)]'
                : 'text-[#858EA3] hover:text-[#F2F5FB]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Items List */}
      <div className="flex-1 overflow-y-auto island-scroll space-y-1.5 pr-1">
        {filtered.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-[#545C70] text-[13px]">
            {t.clipboard.empty}
          </div>
        ) : (
          filtered.map((item, idx) => {
            const isSel = idx === selectedIndex;
            return (
              <div
                key={item.id}
                onMouseEnter={() => setSelectedIndex(idx)}
                className={`group rounded-[16px] px-3 py-2.5 flex items-center gap-3 transition-colors ${
                  isSel
                    ? isLightTheme
                      ? 'bg-[#E2E6F0]'
                      : 'bg-[#181C26] border border-[rgba(210,228,255,0.1)]'
                    : isLightTheme
                      ? 'hover:bg-[#ECEEF4]'
                      : 'hover:bg-[#12151C] border border-transparent'
                }`}
              >
                {/* Kind icon */}
                {item.kind === 'image' && item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt="Clipboard preview"
                    className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
                  />
                ) : item.kind === 'color' && item.colorHex ? (
                  <div
                    className="w-9 h-9 rounded-xl border border-white/15 shrink-0"
                    style={{ backgroundColor: item.colorHex }}
                  />
                ) : (
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-[14px] font-serif ${
                      isLightTheme ? 'bg-[#DCE1EE] text-[#4E596F]' : 'bg-[#1F2430] text-[#858EA3]'
                    }`}
                  >
                    {item.kind === 'image' ? (
                      <ImageIcon className="w-4 h-4" />
                    ) : item.kind === 'file' ? (
                      <File className="w-4 h-4" />
                    ) : (
                      'T'
                    )}
                  </div>
                )}

                {/* Main clickable text */}
                <button
                  type="button"
                  onClick={(e) => onPasteItem(item, e.shiftKey)}
                  className="flex-1 min-w-0 text-left cursor-pointer"
                >
                  <div className="text-[13.5px] font-medium truncate leading-snug">
                    {item.previewText}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11.5px] text-[#858EA3] mt-0.5">
                    {item.pinned && <Pin className="w-3 h-3 text-[#6E87FF] fill-current" />}
                    <span>{item.sourceApp}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatRelativeTime(item.createdAt)}</span>
                  </div>
                </button>

                {/* Row actions */}
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                  <button
                    type="button"
                    onClick={() => onPasteItem({ ...item, content: item.content.replace(/\s+/g, ' ').trim() }, true)}
                    title={t.clipboard.cleanCopy}
                    aria-label={t.clipboard.cleanCopy}
                    className="p-1.5 rounded-lg hover:bg-white/10 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                  </button>
                  {item.kind === 'text' && (
                    <button
                      type="button"
                      onClick={() => showQr(item.content)}
                      title={t.clipboard.makeQr}
                      aria-label={t.clipboard.makeQr}
                      className="p-1.5 rounded-lg hover:bg-white/10 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onTogglePin(item.id, !item.pinned)}
                    title={item.pinned ? t.clipboard.unpin : t.clipboard.pin}
                    aria-label={item.pinned ? t.clipboard.unpin : t.clipboard.pin}
                    className={`p-1.5 rounded-lg hover:bg-white/10 cursor-pointer ${
                      item.pinned ? 'text-[#6E87FF]' : 'text-[#858EA3] hover:text-[#F2F5FB]'
                    }`}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onPasteItem(item, true)}
                    title="Copy"
                    aria-label="Copy"
                    className="p-1.5 rounded-lg hover:bg-white/10 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteItem(item.id)}
                    title="Удалить"
                    aria-label="Удалить запись"
                    className="p-1.5 rounded-lg hover:bg-white/10 text-[#858EA3] hover:text-[#EF4444] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer hints */}
      <div className="pt-2 flex items-center justify-between text-[11px] text-[#545C70]">
        <span>{t.clipboard.hint}</span>
        <span className="font-mono">↑↓ Enter</span>
      </div>

      {/* QR Modal */}
      {qrPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setQrPreview(null)}>
          <div
            className={`${surfaceCls} rounded-[22px] p-5 flex flex-col items-center gap-3 max-w-xs w-full`}
            onClick={(e) => e.stopPropagation()}
          >
            <img src={qrPreview.url} alt="QR code" className="w-48 h-48 rounded-xl" />
            <div className="text-[12px] text-[#858EA3] text-center break-all line-clamp-3">{qrPreview.text}</div>
            <button
              type="button"
              onClick={() => setQrPreview(null)}
              className="px-4 py-1.5 rounded-full bg-[#1F2430] text-[#F2F5FB] text-[12px] cursor-pointer"
            >
              Закрыть
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
