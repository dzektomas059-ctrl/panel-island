import React, { useEffect, useState } from 'react';
import {
  CloudRain,
  Sun,
  CloudSnow,
  Cloud,
  BatteryCharging,
  Cpu,
  HardDrive,
  Monitor,
  ArrowDown,
  Headphones,
  Mic,
  Square,
  X,
  Inbox,
  Check,
  Bell,
  Timer as TimerIcon,
  Pipette,
  FolderOpen,
  Languages,
  Pencil,
  ShieldCheck,
  Copy,
  ExternalLink,
  Disc3,
  RotateCcw,
  Wand2,
} from 'lucide-react';
import type {
  ActiveDownloadState,
  CharacterReaction,
  IslandSettings,
  LiveEventCard,
  LivePillStateId,
  MediaTrackState,
  SystemMetrics,
  TimerState,
  WeatherForecast,
} from '../types/island';
import { CharacterRenderer } from './CharacterRenderer';

interface CollapsedPillProps {
  pillState: LivePillStateId;
  settings: IslandSettings;
  weather: WeatherForecast | null;
  media: MediaTrackState | null;
  metrics: SystemMetrics;
  timer: TimerState;
  shelfCount: number;
  download: ActiveDownloadState;
  voiceRecording: boolean;
  voiceRms: number;
  voiceElapsedSec: number;
  screenRecording: boolean;
  screenRecordSec: number;
  reaction: CharacterReaction;
  activeCard: LiveEventCard | null;
  isLightTheme: boolean;
  onExpand: () => void;
  onStopVoice: (cancel: boolean) => void;
  onStopScreenRecord: () => void;
  onDismissCard: (id: string) => void;
  onCardAction: (card: LiveEventCard, secondary?: boolean, actionKey?: 'open' | 'folder' | 'undo') => void;
  onCardMouseEnter?: () => void;
  onCardMouseLeave?: () => void;
  onFilesDropped: (files: FileList) => void;
}

function WeatherMiniIcon({ code }: { code?: string }) {
  const c = (code || '').toLowerCase();
  if (c.includes('snow') || c.includes('sleet')) return <CloudSnow className="w-3.5 h-3.5 text-[#C7D2FE]" />;
  if (c.includes('rain') || c.includes('drizzle')) return <CloudRain className="w-3.5 h-3.5 text-[#93C5FD]" />;
  if (c.includes('clear') || c.includes('fair')) return <Sun className="w-3.5 h-3.5 text-[#F5A623]" />;
  return <Cloud className="w-3.5 h-3.5 text-[#CBD5E1]" />;
}

function formatClock(date: Date, showSeconds: boolean): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  if (!showSeconds) return `${h}:${m}`;
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function computeTimerRemainingSec(timer: TimerState): number {
  if (timer.running && timer.endTimeMs != null) {
    return Math.max(0, Math.round((timer.endTimeMs - Date.now()) / 1000));
  }
  return Math.max(0, timer.remainingSec);
}

const PillTimerContent: React.FC<{
  timer: TimerState;
  weatherCode?: string;
  showSeconds: boolean;
  tempStr: string;
}> = React.memo(({ timer, weatherCode, showSeconds, tempStr }) => {
  const [remainingSec, setRemainingSec] = useState(() => computeTimerRemainingSec(timer));

  useEffect(() => {
    setRemainingSec(computeTimerRemainingSec(timer));
    if (!timer.running || timer.endTimeMs == null) return;
    const id = window.setInterval(() => {
      const next = computeTimerRemainingSec(timer);
      setRemainingSec((prev) => (prev === next ? prev : next));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timer.running, timer.endTimeMs, timer.remainingSec, timer.totalSec]);

  const timerProgress =
    timer.totalSec > 0 ? Math.max(0, Math.min(1, remainingSec / timer.totalSec)) : 0;

  return (
    <>
      <WeatherMiniIcon code={weatherCode} />
      <span className="text-[12.5px] font-medium text-[#F5A623] max-w-[90px] truncate">{timer.label}</span>
      <svg width="16" height="16" viewBox="0 0 20 20" className="-rotate-90 shrink-0">
        <circle cx="10" cy="10" r="7.5" fill="none" stroke="rgba(245,166,35,0.2)" strokeWidth="2.4" />
        <circle
          cx="10"
          cy="10"
          r="7.5"
          fill="none"
          stroke="#F5A623"
          strokeWidth="2.4"
          strokeDasharray={2 * Math.PI * 7.5}
          strokeDashoffset={2 * Math.PI * 7.5 * (1 - timerProgress)}
          strokeLinecap="round"
        />
      </svg>
      <span className="text-[13px] font-semibold tabular-nums text-[#F5A623]">
        {formatDuration(remainingSec)}
      </span>
      <PillClock showSeconds={showSeconds} className="text-[13px] font-medium tabular-nums opacity-80" />
      <span className="text-[12.5px] tabular-nums opacity-70">{tempStr}</span>
    </>
  );
});

const PillClock: React.FC<{ showSeconds: boolean; className?: string }> = React.memo(
  ({ showSeconds, className = 'text-[13px] font-semibold tracking-tight tabular-nums' }) => {
    const [clockStr, setClockStr] = useState(() => formatClock(new Date(), showSeconds));

    useEffect(() => {
      const update = () => {
        const next = formatClock(new Date(), showSeconds);
        setClockStr((prev) => (prev === next ? prev : next));
      };
      update();
      const id = window.setInterval(update, 1000);
      return () => window.clearInterval(id);
    }, [showSeconds]);

    return <span className={className}>{clockStr}</span>;
  }
);

const CollapsedPillInner: React.FC<CollapsedPillProps> = ({
  pillState,
  settings,
  weather,
  media,
  metrics,
  timer,
  shelfCount,
  download,
  voiceRecording,
  voiceRms,
  voiceElapsedSec,
  screenRecording,
  screenRecordSec,
  reaction,
  activeCard,
  isLightTheme,
  onExpand,
  onStopVoice,
  onStopScreenRecord,
  onDismissCard,
  onCardAction,
  onCardMouseEnter,
  onCardMouseLeave,
  onFilesDropped,
}) => {
  const tempStr = weather ? `${weather.currentTempC}°` : '0°';

  const basePillCls = isLightTheme
    ? 'bg-transparent text-[#0D111A]'
    : 'bg-transparent text-[#F2F5FB]';

  // If a transient Live Event Card is active, render it cleanly right in the pill slot
  if (activeCard) {
    const noDragStyle = { WebkitAppRegion: 'no-drag' } as React.CSSProperties;
    return (
      <div
        data-testid="live-event-card"
        style={noDragStyle}
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseEnter={onCardMouseEnter}
        onMouseLeave={onCardMouseLeave}
        className={`${basePillCls} px-4 py-2.5 w-full h-full flex items-center justify-between gap-3.5 select-none pointer-events-auto relative z-20`}
      >
        <div className="flex items-center gap-3 min-w-0">
          {activeCard.type === 'screenshot' && activeCard.imageUrl ? (
            <img
              src={activeCard.imageUrl}
              alt={activeCard.title}
              className="w-16 h-11 rounded-lg object-cover border border-white/10 shrink-0"
            />
          ) : activeCard.type === 'color_picker' && activeCard.colorHex ? (
            <div
              className="w-10 h-10 rounded-xl border border-white/15 shrink-0"
              style={{ backgroundColor: activeCard.colorHex }}
            />
          ) : (
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
              style={{ backgroundColor: `${activeCard.accentColor}22`, color: activeCard.accentColor }}
            >
              {activeCard.type === 'reminder' && <Bell className="w-4 h-4" />}
              {activeCard.type === 'timer_done' && <TimerIcon className="w-4 h-4" />}
              {activeCard.type === 'dictated_text' && <Mic className="w-4 h-4" />}
              {activeCard.type === 'download_done' && <Inbox className="w-4 h-4" />}
              {activeCard.type === 'headphones_low' && <Headphones className="w-4 h-4" />}
              {activeCard.type === 'vpn_connected' && <ShieldCheck className="w-4 h-4" />}
              {activeCard.type === 'rain_warning' && <CloudRain className="w-4 h-4" />}
              {activeCard.type === 'color_picker' && <Pipette className="w-4 h-4" />}
              {activeCard.type === 'dragshift_done' && <Wand2 className="w-4 h-4" />}
            </div>
          )}

          <div className="min-w-0">
            <div className="text-[13px] font-semibold truncate leading-tight">{activeCard.title}</div>
            <div className={`text-[11.5px] truncate mt-0.5 ${isLightTheme ? 'text-[#545C70]' : 'text-[#858EA3]'}`}>
              {activeCard.subtitle}
            </div>
            {activeCard.colorPalette && (
              <div className="flex items-center gap-1.5 mt-1.5">
                {activeCard.colorPalette.map((hex) => (
                  <span
                    key={hex}
                    className="w-3.5 h-3.5 rounded-sm border border-white/15"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 pointer-events-auto relative z-20" style={noDragStyle}>
          {activeCard.type === 'screenshot' && (
            <>
              <button
                type="button"
                style={noDragStyle}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onCardAction(activeCard, true);
                }}
                aria-label="Перевести текст"
                className="w-8 h-8 rounded-full bg-[#161922] hover:bg-[#1F2430] text-[#F2F5FB] flex items-center justify-center cursor-pointer pointer-events-auto"
              >
                <Languages className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                style={noDragStyle}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onCardAction(activeCard, false);
                }}
                aria-label="Сохранить"
                className="w-8 h-8 rounded-full bg-[#F2F5FB] text-[#08090C] flex items-center justify-center cursor-pointer pointer-events-auto"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {activeCard.type === 'dragshift_done' && (
            <>
              <button
                type="button"
                data-testid="dragshift-card-undo"
                style={noDragStyle}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onCardAction(activeCard, true, 'undo');
                }}
                aria-label="Отменить (в корзину)"
                title="Отменить (в корзину)"
                className="w-8 h-8 rounded-full bg-[#161922] hover:bg-[#EF4444]/20 text-[#FCA5A5] flex items-center justify-center cursor-pointer pointer-events-auto"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="dragshift-card-folder"
                style={noDragStyle}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onCardAction(activeCard, true, 'folder');
                }}
                aria-label="Открыть в папке"
                title="Открыть в папке"
                className="w-8 h-8 rounded-full bg-[#161922] hover:bg-[#1F2430] text-[#F2F5FB] flex items-center justify-center cursor-pointer pointer-events-auto"
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                data-testid="live-card-action"
                style={noDragStyle}
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onCardAction(activeCard, false, 'open');
                }}
                aria-label="Открыть файл"
                title="Открыть файл"
                className="w-8 h-8 rounded-full bg-[#F2F5FB] text-[#08090C] flex items-center justify-center cursor-pointer hover:opacity-90 pointer-events-auto"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          {activeCard.secondaryLabel && activeCard.type !== 'screenshot' && activeCard.type !== 'dragshift_done' && (
            <button
              type="button"
              style={noDragStyle}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onCardAction(activeCard, true);
              }}
              className="px-2.5 py-1.5 rounded-full text-[11.5px] font-medium bg-[#161922] hover:bg-[#1F2430] text-[#F2F5FB] cursor-pointer whitespace-nowrap pointer-events-auto"
            >
              {activeCard.secondaryLabel}
            </button>
          )}
          {activeCard.actionLabel && activeCard.type !== 'screenshot' && activeCard.type !== 'dragshift_done' && (
            <button
              type="button"
              data-testid="live-card-action"
              style={noDragStyle}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onCardAction(activeCard, false);
              }}
              className="w-8 h-8 rounded-full bg-[#F2F5FB] text-[#08090C] flex items-center justify-center cursor-pointer hover:opacity-90 pointer-events-auto"
              aria-label={activeCard.actionLabel}
              title={activeCard.actionLabel}
            >
              {activeCard.type === 'color_picker' ? (
                <Copy className="w-3.5 h-3.5" />
              ) : activeCard.type === 'dictated_text' ? (
                <ExternalLink className="w-3.5 h-3.5" />
              ) : activeCard.type === 'download_done' ? (
                <FolderOpen className="w-3.5 h-3.5" />
              ) : (
                <Check className="w-4 h-4" />
              )}
            </button>
          )}
          <button
            type="button"
            style={noDragStyle}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDismissCard(activeCard.id);
            }}
            aria-label="Закрыть уведомление"
            className="p-1.5 rounded-full text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer pointer-events-auto"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="collapsed-pill"
      data-pill-state={pillState}
      onClick={onExpand}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files?.length) {
          onFilesDropped(e.dataTransfer.files);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label="Island collapsed pill"
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onExpand();
        }
      }}
      className={`${basePillCls} px-4 w-full h-full inline-flex items-center justify-center gap-3 cursor-pointer select-none`}
    >
      {/* 1. Liquid Default */}
      {pillState === 'liquid_default' && (
        <>
          <WeatherMiniIcon code={weather?.conditionCode} />
          <PillClock showSeconds={settings.showSeconds} />
          <span className="text-[13px] font-medium tabular-nums opacity-90">{tempStr}</span>
        </>
      )}

      {/* 2. Clock + Battery */}
      {pillState === 'clock_battery' && (
        <>
          <WeatherMiniIcon code={weather?.conditionCode} />
          <PillClock showSeconds={settings.showSeconds} className="text-[13px] font-semibold tabular-nums" />
          <span className="inline-flex items-center gap-1 text-[12px] font-medium tabular-nums">
            <BatteryCharging className="w-3.5 h-3.5 text-[#22C55E]" />
            {metrics.batteryPct}%
          </span>
          <span className="text-[13px] font-medium tabular-nums opacity-90">{tempStr}</span>
        </>
      )}

      {/* 3. Music Pill */}
      {pillState === 'music' && media && (
        <>
          {media.coverUrl ? (
            <img
              src={media.coverUrl}
              alt={media.title || 'Track'}
              className="w-6 h-6 rounded-[7px] object-cover shrink-0"
            />
          ) : (
            <div className="w-6 h-6 rounded-[7px] bg-white/10 flex items-center justify-center shrink-0">
              <Disc3 className="w-3.5 h-3.5 text-[#858EA3]" />
            </div>
          )}
          {settings.musicPillStyle === 'wide' ? (
            <span className="text-[12.5px] font-medium max-w-[140px] truncate">{media.title}</span>
          ) : (
            <>
              <PillClock showSeconds={settings.showSeconds} className="text-[13px] font-semibold tabular-nums" />
              <WeatherMiniIcon code={weather?.conditionCode} />
              <span className="text-[12.5px] font-medium tabular-nums">{tempStr}</span>
            </>
          )}
          <div className="flex items-end gap-[2px] h-3.5 ml-1" aria-hidden="true">
            {[0.65, 1, 0.5, 0.85].map((h, i) => (
              <span
                key={i}
                className="w-[2.5px] h-3.5 rounded-full transition-transform duration-150 origin-bottom"
                style={{
                  transform: `scaleY(${media.isPlaying ? h : 0.28})`,
                  backgroundColor: media.accentColor || '#E11D64',
                }}
              />
            ))}
          </div>
        </>
      )}

      {/* 4. System Load + Headphones Battery */}
      {pillState === 'system_load' && (
        <>
          <WeatherMiniIcon code={weather?.conditionCode} />
          <PillClock showSeconds={settings.showSeconds} className="text-[13px] font-semibold tabular-nums" />
          <span className="inline-flex items-center gap-1 text-[11.5px] tabular-nums text-[#858EA3]">
            <Cpu className="w-3 h-3 text-[#6E87FF]" />
            {metrics.cpuPct}%
          </span>
          <span className="inline-flex items-center gap-1 text-[11.5px] tabular-nums text-[#858EA3]">
            <HardDrive className="w-3 h-3 text-[#6E87FF]" />
            {metrics.ramPct}%
          </span>
          <span className="inline-flex items-center gap-1 text-[11.5px] tabular-nums text-[#858EA3]">
            <Monitor className="w-3 h-3 text-[#6E87FF]" />
            {metrics.gpuPct}%
          </span>
          <span className="inline-flex items-center gap-0.5 text-[11.5px] tabular-nums text-[#858EA3]">
            <ArrowDown className="w-3 h-3" />
            {metrics.netDownMbps.toFixed(1)}M
          </span>
          {metrics.headphonePct != null && (
            <span className="inline-flex items-center gap-1 text-[11.5px] tabular-nums text-[#858EA3]">
              <Headphones className="w-3 h-3" />
              {metrics.headphonePct}%
            </span>
          )}
          <span className="text-[12.5px] font-medium tabular-nums">{tempStr}</span>
        </>
      )}

      {/* 5. Active Timer with label */}
      {pillState === 'timer' && (
        <PillTimerContent
          timer={timer}
          weatherCode={weather?.conditionCode}
          showSeconds={settings.showSeconds}
          tempStr={tempStr}
        />
      )}

      {/* 6. Privacy Mic / Cam */}
      {pillState === 'privacy_mic_cam' && (
        <>
          <WeatherMiniIcon code={weather?.conditionCode} />
          <PillClock showSeconds={settings.showSeconds} className="text-[13px] font-semibold tabular-nums" />
          <div className="flex items-center gap-1.5">
            {metrics.camInUse && <span className="w-2.5 h-2.5 rounded-full bg-[#22C55E]" title="Камера активна" />}
            {metrics.micInUse && <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" title="Микрофон активен" />}
          </div>
          <span className="text-[12.5px] tabular-nums">{tempStr}</span>
        </>
      )}

      {/* 7. Voice to Text */}
      {pillState === 'voice_to_text' && (
        <div
          className="inline-flex items-center gap-2.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Mic className="w-3.5 h-3.5 text-[#EF4444]" />
          <div className="flex items-center gap-[2px] h-4">
            {[0.4, 0.85, 1, 0.65, 0.5].map((k, idx) => (
              <span
                key={idx}
                className="w-[2.5px] h-4 rounded-full bg-[#EF4444] transition-transform duration-75"
                style={{ transform: `scaleY(${Math.max(0.25, Math.min(1, ((4 + voiceRms * 12) * k) / 16))})` }}
              />
            ))}
          </div>
          <span className="text-[13px] font-semibold tabular-nums">{formatDuration(voiceElapsedSec)}</span>
          <button
            type="button"
            onClick={() => onStopVoice(true)}
            aria-label="Отменить диктовку"
            className="p-1 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onStopVoice(false)}
            aria-label="Завершить диктовку"
            className="w-6 h-6 rounded-full bg-[#EF4444]/20 text-[#EF4444] flex items-center justify-center cursor-pointer"
          >
            <Square className="w-2.5 h-2.5 fill-current" />
          </button>
        </div>
      )}

      {/* 8. Screen Recording */}
      {pillState === 'screen_record' && (
        <div className="inline-flex items-center gap-2.5" onClick={(e) => e.stopPropagation()}>
          <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444]" />
          <span className="text-[13px] font-semibold tabular-nums">{formatDuration(screenRecordSec)}</span>
          <span className="text-[11px] font-mono text-[#858EA3]">MP4</span>
          <button
            type="button"
            onClick={onStopScreenRecord}
            className="px-2.5 py-1 rounded-full bg-[#EF4444]/25 text-[#FCA5A5] hover:bg-[#EF4444]/40 text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Square className="w-2.5 h-2.5 fill-current" />
            Стоп
          </button>
        </div>
      )}

      {/* 9. Active Download */}
      {pillState === 'download' && (
        <>
          <svg width="16" height="16" viewBox="0 0 20 20" className="-rotate-90 shrink-0">
            <circle cx="10" cy="10" r="7.5" fill="none" stroke="rgba(110,135,255,0.22)" strokeWidth="2.4" />
            <circle
              cx="10"
              cy="10"
              r="7.5"
              fill="none"
              stroke="#6E87FF"
              strokeWidth="2.4"
              strokeDasharray={2 * Math.PI * 7.5}
              strokeDashoffset={2 * Math.PI * 7.5 * (1 - download.progressPct / 100)}
              strokeLinecap="round"
            />
          </svg>
          <span className="text-[12.5px] font-medium max-w-[170px] truncate">{download.fileName}</span>
          <span className="text-[11.5px] text-[#858EA3] tabular-nums">
            {download.totalMb.toFixed(1)} МБ · {download.speedMbps.toFixed(0)} МБ/с
          </span>
        </>
      )}

      {/* 10. Shelf Files */}
      {pillState === 'shelf_files' && (
        <>
          <WeatherMiniIcon code={weather?.conditionCode} />
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#161922] text-[12px] font-medium tabular-nums">
            <Inbox className="w-3.5 h-3.5 text-[#6E87FF]" />
            {shelfCount}
          </span>
          <PillClock showSeconds={settings.showSeconds} className="text-[13px] font-semibold tabular-nums" />
          <span className="text-[12.5px] tabular-nums opacity-90">{tempStr}</span>
        </>
      )}

      {/* 11. Character in Pill */}
      {pillState === 'character' && (
        <>
          <CharacterRenderer
            character={settings.character}
            reaction={reaction}
            scale={settings.characterScale}
            accentColor={media?.accentColor || settings.accentColor}
          />
          <PillClock showSeconds={settings.showSeconds} className="text-[13px] font-semibold tabular-nums" />
          <WeatherMiniIcon code={weather?.conditionCode} />
          <span className="text-[12.5px] tabular-nums opacity-90">{tempStr}</span>
        </>
      )}

      {/* 12. Holiday Mode */}
      {pillState === 'holiday' && (
        <>
          <CharacterRenderer
            character={settings.character !== 'liquid' && settings.character !== 'none' ? settings.character : 'snowman'}
            reaction={reaction}
            scale={settings.characterScale}
          />
          <WeatherMiniIcon code={weather?.conditionCode} />
          <PillClock showSeconds={settings.showSeconds} className="text-[13px] font-semibold tabular-nums" />
          <span className="text-[12.5px] tabular-nums opacity-90">{tempStr}</span>
        </>
      )}
    </div>
  );
};

export const CollapsedPill = React.memo(CollapsedPillInner);
