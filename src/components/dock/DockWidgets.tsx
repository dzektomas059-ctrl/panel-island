import React, { useCallback, useMemo, useRef } from 'react';
import {
  BatteryCharging,
  Bluetooth,
  ChevronRight,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import type {
  AudioState,
  DockThemeId,
  DockWidgetId,
  IslandTabId,
  MediaTrackState,
  NoteFolder,
  SystemControlsState,
  SystemMetrics,
  TimerState,
  WeatherForecast,
} from '../../types/island';
import {
  computeYearProgressMetrics,
  extractNotePreview,
  formatDockDuration,
} from '../../lib/pureLogic';
import { AppleNotesSvgIcon, DockWeatherSvg } from './DockIcons';

const SHORT_MONTHS_RU = [
  'янв',
  'фев',
  'мар',
  'апр',
  'май',
  'июн',
  'июл',
  'авг',
  'сен',
  'окт',
  'ноя',
  'дек',
];

const SHORT_WEEKDAYS_RU = ['ВС', 'ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ'];
const SHORT_WEEKDAYS_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const SHORT_MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatDockClockTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDockShortDate(d: Date, locale: 'ru' | 'en' = 'ru'): string {
  const months = locale === 'en' ? SHORT_MONTHS_EN : SHORT_MONTHS_RU;
  return `${d.getDate()} ${months[d.getMonth()] || ''}`;
}

export function formatDockWeekday(d: Date, locale: 'ru' | 'en' = 'ru'): string {
  const days = locale === 'en' ? SHORT_WEEKDAYS_EN : SHORT_WEEKDAYS_RU;
  return days[d.getDay()] || '';
}

function getRingLoadColor(pct: number, baseColor: string): string {
  if (pct >= 85) return '#EF4444';
  if (pct >= 65) return '#F59E0B';
  return baseColor;
}

export interface DockWidgetRenderProps {
  widgetId: DockWidgetId;
  dockTheme: DockThemeId;
  locale: 'ru' | 'en';
  previewMode?: boolean;
  controls: SystemControlsState;
  audio: AudioState;
  notes: NoteFolder[];
  timer: TimerState;
  timerSec: number;
  metrics: SystemMetrics;
  media: MediaTrackState;
  mediaIsPlaying: boolean;
  forecast: WeatherForecast | null;
  clockNow: Date;
  accentColor: string;
  wifiPopoverOpen?: boolean;
  btPopoverOpen?: boolean;
  onOpenTab?: (tab: IslandTabId) => void;
  onTimerToggle?: () => void;
  onTimerReset?: () => void;
  onToggleWifi?: () => void;
  onToggleBluetooth?: () => void;
  onToggleWifiPopover?: () => void;
  onToggleBtPopover?: () => void;
  onMediaPlayPause?: () => void;
  onMediaSwitchOrNext?: () => void;
  onVolumeChange?: (vol: number) => void;
  onVolumeToggleMute?: () => void;
}

function DockStatRing({
  label,
  pct,
  color,
  isWhite,
}: {
  label: string;
  pct: number;
  color: string;
  isWhite: boolean;
}) {
  const safe = Math.max(0, Math.min(100, Math.round(pct)));
  const r = 9.5;
  const c = 2 * Math.PI * r;
  const strokeDashoffset = c - (safe / 100) * c;
  const activeColor = getRingLoadColor(safe, color);

  return (
    <div className="flex flex-col items-center justify-center leading-none">
      <div className="relative w-[26px] h-[26px] flex items-center justify-center">
        <svg viewBox="0 0 24 24" className="w-[26px] h-[26px] -rotate-90" aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r={r}
            fill="none"
            stroke={isWhite ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.12)'}
            strokeWidth="2.5"
          />
          <circle
            cx="12"
            cy="12"
            r={r}
            fill="none"
            stroke={activeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={strokeDashoffset}
            style={{
              filter: `drop-shadow(0 0 3px ${activeColor}66)`,
              transition: 'stroke-dashoffset 0.35s ease',
            }}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[8.5px] font-bold tabular-nums">
          {safe}
        </span>
      </div>
      <span
        className={`text-[7.5px] font-bold tracking-wider uppercase mt-[1px] ${
          isWhite ? 'text-slate-600' : 'text-[#94A3B8]'
        }`}
      >
        {label}
      </span>
    </div>
  );
}

const DockSpeakersSlider: React.FC<{
  audio: AudioState;
  isWhite: boolean;
  previewMode?: boolean;
  onVolumeChange?: (vol: number) => void;
  onVolumeToggleMute?: () => void;
}> = ({ audio, isWhite, previewMode, onVolumeChange, onVolumeToggleMute }) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const vol = Math.max(0, Math.min(100, Math.round(audio.masterVolume)));
  const activeDev = useMemo(
    () =>
      audio.devices.find((d) => d.id === audio.activeDeviceId) ||
      audio.devices.find((d) => d.isDefault) ||
      audio.devices[0],
    [audio.activeDeviceId, audio.devices]
  );
  const devLabel = activeDev?.name ? activeDev.name.split('(')[0].trim() : 'Speakers';

  const calcPctFromClientX = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return null;
    const ratio = (clientX - rect.left) / rect.width;
    return Math.max(0, Math.min(100, Math.round(ratio * 100)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (previewMode) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    const next = calcPctFromClientX(e.clientX);
    if (next !== null) onVolumeChange?.(next);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || previewMode) return;
    e.stopPropagation();
    const next = calcPctFromClientX(e.clientX);
    if (next !== null) onVolumeChange?.(next);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    e.stopPropagation();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (previewMode) return;
    e.stopPropagation();
    const delta = e.deltaY < 0 ? 4 : -4;
    onVolumeChange?.(Math.max(0, Math.min(100, vol + delta)));
  };

  const surfaceCls = isWhite
    ? 'bg-slate-900/[0.05] hover:bg-slate-900/[0.08] border-slate-900/[0.08] text-[#0F172A]'
    : 'bg-white/[0.055] hover:bg-white/[0.09] border-white/[0.08] text-[#F2F5FB]';

  return (
    <div
      onWheel={handleWheel}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      className={`h-[44px] w-[146px] px-2.5 py-[5px] rounded-[15px] border flex flex-col justify-between shrink-0 pointer-events-auto transition-colors ${surfaceCls}`}
    >
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <button
          type="button"
          title={audio.muted ? 'Включить звук' : 'Выключить звук'}
          aria-label="Mute toggle"
          onClick={(e) => {
            e.stopPropagation();
            if (!previewMode) onVolumeToggleMute?.();
          }}
          className={`flex items-center gap-1 min-w-0 cursor-pointer transition-opacity hover:opacity-85 ${
            audio.muted ? 'text-[#FB7185]' : isWhite ? 'text-[#2563EB]' : 'text-[#60A5FA]'
          }`}
        >
          {audio.muted || vol === 0 ? (
            <VolumeX className="w-3.5 h-3.5 shrink-0" />
          ) : vol < 45 ? (
            <Volume1 className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 shrink-0" />
          )}
          <span
            className={`text-[10.5px] font-medium truncate ${
              isWhite ? 'text-slate-700' : 'text-[#CBD5E1]'
            }`}
          >
            {devLabel}
          </span>
        </button>
        <span
          className={`text-[10.5px] font-bold tabular-nums shrink-0 ${
            audio.muted ? 'text-[#FB7185]' : isWhite ? 'text-slate-900' : 'text-[#F2F5FB]'
          }`}
        >
          {audio.muted ? 'Mute' : `${vol}%`}
        </span>
      </div>

      {/* Custom Blue Slider Track + White Circular Thumb */}
      <div
        ref={trackRef}
        role="slider"
        aria-label="Master Volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={audio.muted ? 0 : vol}
        tabIndex={previewMode ? -1 : 0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="relative h-3.5 flex items-center cursor-pointer touch-none"
      >
        <div
          className={`w-full h-[5px] rounded-full overflow-hidden ${
            isWhite ? 'bg-slate-900/12' : 'bg-white/[0.14]'
          }`}
        >
          <div
            className="h-full rounded-full transition-[width] duration-75"
            style={{
              width: `${audio.muted ? 0 : vol}%`,
              background: audio.muted
                ? '#F43F5E'
                : 'linear-gradient(90deg, #3B82F6 0%, #60A5FA 100%)',
              boxShadow: audio.muted ? 'none' : '0 0 8px rgba(59,130,246,0.5)',
            }}
          />
        </div>
        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[12px] h-[12px] rounded-full bg-white shadow-[0_1px_5px_rgba(0,0,0,0.55)] ring-1 ring-black/10 pointer-events-none transition-[left] duration-75"
          style={{ left: `calc(${Math.max(4, Math.min(96, audio.muted ? 0 : vol))}%)` }}
        />
      </div>
    </div>
  );
};

export const DockWidgetRenderer: React.FC<DockWidgetRenderProps> = ({
  widgetId,
  dockTheme,
  locale,
  previewMode = false,
  controls,
  audio,
  notes,
  timer,
  timerSec,
  metrics,
  media,
  mediaIsPlaying,
  forecast,
  clockNow,
  accentColor,
  wifiPopoverOpen = false,
  btPopoverOpen = false,
  onOpenTab,
  onTimerToggle,
  onTimerReset,
  onToggleWifi,
  onToggleBluetooth,
  onToggleWifiPopover,
  onToggleBtPopover,
  onMediaPlayPause,
  onMediaSwitchOrNext,
  onVolumeChange,
  onVolumeToggleMute,
}) => {
  const isWhite = dockTheme === 'white';
  const surfaceCls = isWhite
    ? 'bg-slate-900/[0.05] hover:bg-slate-900/[0.085] border-slate-900/[0.08] text-[#0F172A]'
    : 'bg-white/[0.055] hover:bg-white/[0.095] border-white/[0.08] text-[#F2F5FB]';
  const mutedCls = isWhite ? 'text-slate-500' : 'text-[#8B95AB]';

  switch (widgetId) {
    case 'media': {
      const coverBg = media.accentColor || accentColor || '#6366F1';
      return (
        <button
          type="button"
          title={
            media.title
              ? `${media.title} — ${media.artist || media.sourceApp} (ЛКМ: Play/Pause · ПКМ: Сменить)`
              : 'Медиа · Play/Pause (ПКМ: Сменить плеер)'
          }
          onClick={(e) => {
            e.stopPropagation();
            if (!previewMode) onMediaPlayPause?.();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!previewMode) onMediaSwitchOrNext?.();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`relative w-[44px] h-[44px] rounded-[14px] border overflow-hidden shrink-0 cursor-pointer pointer-events-auto transition-transform hover:scale-[1.03] active:scale-95 ${
            isWhite ? 'border-slate-900/12' : 'border-white/14'
          }`}
        >
          {media.coverUrl ? (
            <img
              src={media.coverUrl}
              alt={media.title || 'Cover'}
              draggable={false}
              className="w-full h-full object-cover select-none pointer-events-none"
            />
          ) : (
            <div
              className="w-full h-full"
              style={{
                background: `linear-gradient(135deg, ${coverBg} 0%, #1E1B4B 100%)`,
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/15" />

          {/* Live Equalizer Bars overlaid on cover */}
          <div className="absolute inset-0 flex items-center justify-center gap-[2.5px] px-2">
            {mediaIsPlaying ? (
              <>
                <span
                  className="w-[2.6px] h-[16px] rounded-full bg-white dock-eq-bar shadow-[0_0_6px_rgba(255,255,255,0.7)]"
                  style={{ animationDelay: '0ms', animationDuration: '0.68s' }}
                />
                <span
                  className="w-[2.6px] h-[20px] rounded-full bg-white dock-eq-bar shadow-[0_0_6px_rgba(255,255,255,0.7)]"
                  style={{ animationDelay: '160ms', animationDuration: '0.58s' }}
                />
                <span
                  className="w-[2.6px] h-[14px] rounded-full bg-white dock-eq-bar shadow-[0_0_6px_rgba(255,255,255,0.7)]"
                  style={{ animationDelay: '310ms', animationDuration: '0.76s' }}
                />
                <span
                  className="w-[2.6px] h-[18px] rounded-full bg-white dock-eq-bar shadow-[0_0_6px_rgba(255,255,255,0.7)]"
                  style={{ animationDelay: '90ms', animationDuration: '0.62s' }}
                />
              </>
            ) : (
              <div className="w-5 h-5 rounded-full bg-black/45 backdrop-blur-xs flex items-center justify-center">
                <Play className="w-2.5 h-2.5 text-white fill-white ml-0.5" />
              </div>
            )}
          </div>
        </button>
      );
    }

    case 'volume':
      return (
        <DockSpeakersSlider
          audio={audio}
          isWhite={isWhite}
          previewMode={previewMode}
          onVolumeChange={onVolumeChange}
          onVolumeToggleMute={onVolumeToggleMute}
        />
      );

    case 'wifi':
      return (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] rounded-[15px] border flex items-center overflow-hidden shrink-0 pointer-events-auto transition-all ${surfaceCls} ${
            controls.wifiEnabled
              ? isWhite
                ? 'ring-1 ring-[#3B82F6]/50'
                : 'ring-1 ring-[#3B82F6]/55 shadow-[0_0_12px_rgba(59,130,246,0.22)]'
              : ''
          }`}
        >
          <button
            type="button"
            title={
              controls.wifiEnabled
                ? `Wi-Fi: ${controls.wifiSsid || 'Включён'}`
                : 'Wi-Fi выключен'
            }
            aria-label="Toggle Wi-Fi"
            onClick={(e) => {
              e.stopPropagation();
              if (!previewMode) onToggleWifi?.();
            }}
            className="w-[34px] h-full flex items-center justify-center cursor-pointer transition-colors"
          >
            <div
              className={`w-[28px] h-[28px] rounded-[10px] flex items-center justify-center transition-all ${
                controls.wifiEnabled
                  ? 'bg-[#3B82F6]/25 text-[#3B82F6] shadow-[0_0_10px_rgba(59,130,246,0.35)]'
                  : mutedCls
              }`}
            >
              {controls.wifiEnabled ? (
                <Wifi className="w-[15px] h-[15px]" />
              ) : (
                <WifiOff className="w-[15px] h-[15px]" />
              )}
            </div>
          </button>
          <div className={`w-px h-5 ${isWhite ? 'bg-slate-900/10' : 'bg-white/[0.08]'}`} />
          <button
            type="button"
            title="Выбрать сеть Wi-Fi"
            aria-label="Wi-Fi networks"
            onClick={(e) => {
              e.stopPropagation();
              if (!previewMode) onToggleWifiPopover?.();
            }}
            className={`w-[21px] h-full flex items-center justify-center cursor-pointer transition-colors ${
              wifiPopoverOpen
                ? 'bg-[#3B82F6]/20 text-[#60A5FA]'
                : `${mutedCls} hover:text-current`
            }`}
          >
            <ChevronRight
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                wifiPopoverOpen ? '-rotate-90' : ''
              }`}
            />
          </button>
        </div>
      );

    case 'bluetooth':
      return (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] rounded-[15px] border flex items-center overflow-hidden shrink-0 pointer-events-auto transition-all ${surfaceCls} ${
            controls.bluetoothEnabled
              ? isWhite
                ? 'ring-1 ring-[#3B82F6]/50'
                : 'ring-1 ring-[#3B82F6]/55 shadow-[0_0_12px_rgba(59,130,246,0.22)]'
              : ''
          }`}
        >
          <button
            type="button"
            title={controls.bluetoothEnabled ? 'Bluetooth включён' : 'Bluetooth выключен'}
            aria-label="Toggle Bluetooth"
            onClick={(e) => {
              e.stopPropagation();
              if (!previewMode) onToggleBluetooth?.();
            }}
            className="w-[34px] h-full flex items-center justify-center cursor-pointer transition-colors"
          >
            <div
              className={`w-[28px] h-[28px] rounded-[10px] flex items-center justify-center transition-all ${
                controls.bluetoothEnabled
                  ? 'bg-[#3B82F6]/25 text-[#60A5FA] shadow-[0_0_10px_rgba(59,130,246,0.35)]'
                  : mutedCls
              }`}
            >
              <Bluetooth className="w-[15px] h-[15px]" />
            </div>
          </button>
          <div className={`w-px h-5 ${isWhite ? 'bg-slate-900/10' : 'bg-white/[0.08]'}`} />
          <button
            type="button"
            title="Устройства Bluetooth"
            aria-label="Bluetooth devices"
            onClick={(e) => {
              e.stopPropagation();
              if (!previewMode) onToggleBtPopover?.();
            }}
            className={`w-[21px] h-full flex items-center justify-center cursor-pointer transition-colors ${
              btPopoverOpen
                ? 'bg-[#3B82F6]/20 text-[#60A5FA]'
                : `${mutedCls} hover:text-current`
            }`}
          >
            <ChevronRight
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                btPopoverOpen ? '-rotate-90' : ''
              }`}
            />
          </button>
        </div>
      );

    case 'focus':
      return (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] px-2.5 rounded-[15px] border flex items-center gap-2 shrink-0 pointer-events-auto transition-colors ${
            timer.running
              ? 'border-[#EF4444] bg-[#EF4444]/[0.12] shadow-[0_0_14px_rgba(239,68,68,0.22)]'
              : isWhite
                ? 'border-[#EF4444]/80 bg-[#EF4444]/[0.06] text-[#0F172A]'
                : 'border-[#EF4444]/85 bg-[#EF4444]/[0.07] text-[#F2F5FB]'
          }`}
        >
          <button
            type="button"
            title={`${timer.label || 'Focus'} — открыть таймер`}
            onClick={(e) => {
              e.stopPropagation();
              if (!previewMode) onOpenTab?.('note');
            }}
            className="text-left cursor-pointer leading-none min-w-[44px]"
          >
            <div className="text-[9.5px] font-bold text-[#EF4444] truncate max-w-[60px] leading-tight">
              {timer.label || 'Focus'}
            </div>
            <div className="text-[13.5px] font-bold tabular-nums tracking-tight leading-tight mt-[1px]">
              {formatDockDuration(timerSec)}
            </div>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              title={locale === 'en' ? 'Reset timer' : 'Сброс таймера'}
              aria-label="Reset focus timer"
              onClick={(e) => {
                e.stopPropagation();
                if (!previewMode) onTimerReset?.();
              }}
              className={`w-[22px] h-[22px] rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                isWhite
                  ? 'text-slate-600 hover:bg-slate-900/10'
                  : 'text-[#94A3B8] hover:bg-white/10 hover:text-white'
              }`}
            >
              <RotateCcw className="w-3 h-3" />
            </button>
            <button
              type="button"
              title={timer.running ? 'Пауза' : 'Старт'}
              aria-label={timer.running ? 'Pause focus timer' : 'Start focus timer'}
              onClick={(e) => {
                e.stopPropagation();
                if (!previewMode) onTimerToggle?.();
              }}
              className="w-[26px] h-[26px] rounded-full bg-[#EF4444] hover:bg-[#DC2626] text-white flex items-center justify-center cursor-pointer transition-transform active:scale-95 shadow-[0_2px_10px_rgba(239,68,68,0.45)]"
            >
              {timer.running ? (
                <Pause className="w-3 h-3 fill-white" />
              ) : (
                <Play className="w-3 h-3 fill-white ml-0.5" />
              )}
            </button>
          </div>
        </div>
      );

    case 'notes': {
      const notePreview = extractNotePreview(notes);
      return (
        <button
          type="button"
          title={`${notePreview.title}: ${notePreview.subtitle}`}
          onClick={(e) => {
            e.stopPropagation();
            if (!previewMode) onOpenTab?.('note');
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] w-[140px] px-2 rounded-[15px] border flex items-center gap-2 text-left shrink-0 cursor-pointer pointer-events-auto transition-colors ${surfaceCls}`}
        >
          <AppleNotesSvgIcon className="w-[26px] h-[26px] shrink-0 rounded-[7px] shadow-[0_2px_6px_rgba(0,0,0,0.25)]" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-[11px] font-semibold truncate">{notePreview.title}</div>
            <div className={`text-[9.5px] truncate mt-[1px] ${mutedCls}`}>
              {notePreview.subtitle}
            </div>
          </div>
          <Pencil className={`w-3 h-3 shrink-0 opacity-60 ${mutedCls}`} />
        </button>
      );
    }

    case 'stats':
      return (
        <button
          type="button"
          title={`CPU ${Math.round(metrics.cpuPct)}% · RAM ${Math.round(metrics.ramPct)}%`}
          onClick={(e) => {
            e.stopPropagation();
            if (!previewMode) onOpenTab?.('controls');
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] px-2.5 rounded-[15px] border flex items-center gap-2.5 shrink-0 cursor-pointer pointer-events-auto transition-colors ${surfaceCls}`}
        >
          <DockStatRing label="CPU" pct={metrics.cpuPct} color="#22D3EE" isWhite={isWhite} />
          <DockStatRing label="RAM" pct={metrics.ramPct} color="#22C55E" isWhite={isWhite} />
        </button>
      );

    case 'progress': {
      const prog = computeYearProgressMetrics(clockNow, 36);
      return (
        <button
          type="button"
          title={
            locale === 'en'
              ? `Year progress: ${prog.yearPct}% (day ${prog.dayOfYear}/${prog.totalDays})`
              : `Прогресс года: ${prog.yearPct}% (${prog.dayOfYear}/${prog.totalDays} дн.)`
          }
          onClick={(e) => {
            e.stopPropagation();
            if (!previewMode) onOpenTab?.('home');
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] px-2.5 rounded-[15px] border flex items-center gap-2 shrink-0 cursor-pointer pointer-events-auto transition-colors ${surfaceCls}`}
        >
          <div className="grid grid-cols-9 gap-[2.2px]" aria-hidden="true">
            {Array.from({ length: prog.totalDots }).map((_, idx) => {
              const filled = idx < prog.filledDots;
              return (
                <span
                  key={idx}
                  className={`w-[2.6px] h-[2.6px] rounded-full ${
                    filled
                      ? isWhite
                        ? 'bg-[#0F172A]'
                        : 'bg-white'
                      : isWhite
                        ? 'bg-slate-900/18'
                        : 'bg-white/20'
                  }`}
                />
              );
            })}
          </div>
          <div className="text-right leading-none">
            <div className={`text-[9px] font-medium ${mutedCls}`}>
              {formatDockShortDate(clockNow, locale)}
            </div>
            <div className="text-[11.5px] font-bold tabular-nums mt-[2px]">{prog.yearPct}%</div>
          </div>
        </button>
      );
    }

    case 'clock':
      return (
        <button
          type="button"
          title={
            forecast
              ? `${forecast.city.name} · ${Math.round(forecast.currentTempC)}° · ${forecast.conditionLabel}`
              : 'Погода и время'
          }
          onClick={(e) => {
            e.stopPropagation();
            if (!previewMode) onOpenTab?.('weather');
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] px-2.5 rounded-[15px] border flex items-center gap-2 shrink-0 cursor-pointer pointer-events-auto transition-colors ${surfaceCls}`}
        >
          <div className="text-left leading-none">
            <div className="text-[9.5px] font-bold text-[#F97316] uppercase tracking-wide">
              {formatDockWeekday(clockNow, locale)}
            </div>
            <div className={`text-[9.5px] font-medium mt-[2px] whitespace-nowrap ${mutedCls}`}>
              {formatDockShortDate(clockNow, locale)}
            </div>
          </div>
          <div className={`w-px h-5 ${isWhite ? 'bg-slate-900/10' : 'bg-white/[0.08]'}`} />
          <div className="flex items-center gap-1.5 leading-none">
            <span className="text-[14.5px] font-bold tabular-nums tracking-tight">
              {formatDockClockTime(clockNow)}
            </span>
            <DockWeatherSvg
              code={forecast?.conditionCode}
              isNight={forecast?.isNight}
              className="w-[18px] h-[18px] shrink-0"
            />
            <span className="text-[11.5px] font-bold tabular-nums">
              {forecast ? `${Math.round(forecast.currentTempC)}°` : '—°'}
            </span>
          </div>
        </button>
      );

    case 'battery': {
      const pct = Math.max(0, Math.min(100, Math.round(metrics.batteryPct)));
      const isCharging =
        metrics.batteryStatus === 'charging' || metrics.batteryStatus === 'ac';
      const gradCls =
        pct <= 20 && !isCharging
          ? 'from-[#F43F5E] to-[#E11D48] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35),0_4px_14px_rgba(244,63,94,0.38)]'
          : isCharging
            ? 'from-[#22C55E] to-[#059669] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_4px_14px_rgba(16,185,129,0.36)]'
            : 'from-[#38BDF8] to-[#2563EB] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_4px_14px_rgba(37,99,235,0.38)]';

      return (
        <button
          type="button"
          title={
            isCharging
              ? `Питание / Зарядка · ${pct}%`
              : `Батарея · ${pct}%`
          }
          onClick={(e) => {
            e.stopPropagation();
            if (!previewMode) onOpenTab?.('controls');
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          className={`h-[44px] px-2.5 rounded-[15px] bg-gradient-to-br ${gradCls} border border-white/25 flex items-center gap-1 shrink-0 cursor-pointer pointer-events-auto transition-transform hover:scale-[1.03] active:scale-95`}
        >
          {isCharging ? (
            <BatteryCharging className="w-4 h-4 shrink-0 drop-shadow-xs" />
          ) : (
            <Zap className="w-3.5 h-3.5 shrink-0 fill-white/90 drop-shadow-xs" />
          )}
          <span className="text-[12.5px] font-bold tabular-nums leading-none">{pct}%</span>
        </button>
      );
    }
  }
};
