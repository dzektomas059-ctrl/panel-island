import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  ChevronDown,
  Crop,
  Monitor,
  ScanText,
  QrCode,
  Pipette,
  Eraser,
  Video,
  Search,
  Plus,
  Folder,
  FileText,
  Terminal,
  Activity,
  ZoomIn,
  Code2,
  MonitorSmartphone,
  Globe,
  Disc3,
  Music2,
  Trash2,
  Sparkles,
} from 'lucide-react';
import type {
  AudioState,
  IslandSettings,
  LauncherShortcut,
  MediaTrackState,
  SelectionOverlayMode,
} from '../../types/island';
import type { Translations } from '../../i18n/translations';
import { bridge, isTauriRuntime } from '../../lib/bridge';

interface HomeTabProps {
  settings: IslandSettings;
  media: MediaTrackState;
  mediaSessions?: MediaTrackState[];
  audio: AudioState;
  shortcuts: LauncherShortcut[];
  isLightTheme: boolean;
  t: Translations;
  onMediaUpdate: (next: MediaTrackState) => void;
  onSwitchMediaSession?: () => void;
  onRefreshMedia?: () => void;
  onRefreshAudio?: () => void;
  onAudioChange: (patch: Partial<AudioState>) => void;
  onSessionVolumeChange?: (pid: number, volume: number, muted?: boolean) => void;
  onOpenOverlay: (mode: SelectionOverlayMode) => void;
  onFullscreenShot: () => void;
  onCleanClipboard: () => void;
  onToggleScreenRecord: () => void;
  screenRecording: boolean;
  onOpenCommandBar: () => void;
  onAddShortcut: (sc: Omit<LauncherShortcut, 'id'>) => void;
  onDeleteShortcut: (id: string) => void;
}

function makeCoverArtSvg(c1: string, c2: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="120" height="120" rx="20" fill="url(#g)"/><circle cx="60" cy="60" r="30" fill="rgba(255,255,255,0.14)"/><circle cx="60" cy="60" r="10" fill="rgba(8,9,12,0.55)"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

const WEB_DEMO_TRACKS = [
  {
    id: 'demo-midnight',
    sourceApp: 'Spotify',
    title: 'Midnight Drive',
    artist: 'Neon Harbor',
    coverUrl: makeCoverArtSvg('#E11D64', '#4C1D95'),
    accentColor: '#E11D64',
    durationSec: 215,
  },
  {
    id: 'demo-horizon',
    sourceApp: 'Яндекс Музыка',
    title: 'Cold Horizon',
    artist: 'Klangwerk',
    coverUrl: makeCoverArtSvg('#3B82F6', '#0F172A'),
    accentColor: '#6E87FF',
    durationSec: 194,
  },
  {
    id: 'demo-amber',
    sourceApp: 'Spotify',
    title: 'Amber Dusk',
    artist: 'Nordic Pulse',
    coverUrl: makeCoverArtSvg('#F59E0B', '#7C2D12'),
    accentColor: '#F5A623',
    durationSec: 242,
  },
];

function ShortcutIcon({ iconKey }: { iconKey: string }) {
  switch (iconKey) {
    case 'folder':
      return <Folder className="w-6 h-6 text-[#F5A623]" />;
    case 'notepad':
      return <FileText className="w-6 h-6 text-[#60A5FA]" />;
    case 'terminal':
      return <Terminal className="w-6 h-6 text-[#3B82F6]" />;
    case 'monitor':
      return <Activity className="w-6 h-6 text-[#38BDF8]" />;
    case 'zoom':
      return <ZoomIn className="w-6 h-6 text-[#22D3EE]" />;
    case 'code':
      return <Code2 className="w-6 h-6 text-[#6E87FF]" />;
    case 'rdp':
      return <MonitorSmartphone className="w-6 h-6 text-[#34D399]" />;
    default:
      return <Globe className="w-6 h-6 text-[#A5B4FC]" />;
  }
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  settings,
  media,
  mediaSessions = [],
  audio,
  shortcuts,
  isLightTheme,
  t,
  onMediaUpdate,
  onSwitchMediaSession,
  onRefreshMedia,
  onRefreshAudio,
  onAudioChange,
  onSessionVolumeChange,
  onOpenOverlay,
  onFullscreenShot,
  onCleanClipboard,
  onToggleScreenRecord,
  screenRecording,
  onOpenCommandBar,
  onAddShortcut,
  onDeleteShortcut,
}) => {
  const [showMixer, setShowMixer] = useState(false);
  const [showDevices, setShowDevices] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [lyricsText, setLyricsText] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [newKind, setNewKind] = useState<'app' | 'folder' | 'url'>('app');

  const mediaRef = useRef(media);
  mediaRef.current = media;
  const onMediaUpdateRef = useRef(onMediaUpdate);
  onMediaUpdateRef.current = onMediaUpdate;

  // Reset lyrics whenever the active track changes
  useEffect(() => {
    setLyricsText(null);
    setShowLyrics(false);
  }, [media.id, media.title]);

  // Progress timer without recreating interval every second on positionSec changes
  useEffect(() => {
    if (!media.isPlaying || media.durationSec <= 0) return;

    const id = window.setInterval(() => {
      const cur = mediaRef.current;
      if (!cur.isPlaying || cur.durationSec <= 0) return;
      onMediaUpdateRef.current({
        ...cur,
        positionSec: cur.positionSec + 1 >= cur.durationSec ? 0 : cur.positionSec + 1,
      });
    }, 1000);

    return () => window.clearInterval(id);
  }, [media.isPlaying, media.durationSec]);

  const togglePlayback = () => {
    bridge
      .mediaCommand('play_pause')
      .then(() => onRefreshMedia?.())
      .catch(() => {});
    onMediaUpdate({ ...media, isPlaying: !media.isPlaying });
  };

  const cycleTrack = (dir: 1 | -1) => {
    if (isTauriRuntime()) {
      bridge
        .mediaCommand(dir > 0 ? 'next' : 'prev')
        .then(() => {
          window.setTimeout(() => onRefreshMedia?.(), 160);
        })
        .catch(() => {});
      return;
    }
    const idx = WEB_DEMO_TRACKS.findIndex((x) => x.title === media.title);
    const next = WEB_DEMO_TRACKS[(idx + dir + WEB_DEMO_TRACKS.length) % WEB_DEMO_TRACKS.length];
    onMediaUpdate({
      ...media,
      ...next,
      positionSec: 0,
      isPlaying: true,
    });
  };

  const loadLyrics = async () => {
    const next = !showLyrics;
    setShowLyrics(next);
    if (next && !lyricsText) {
      if (!media.title.trim() || !media.artist.trim()) {
        setLyricsText('Нет активного трека для поиска текста');
        return;
      }
      const res = await bridge.getLyrics(media.artist, media.title);
      setLyricsText(res.plainLyrics || res.syncedLyrics || `${media.title} — ${media.artist}\n(Текст песни не найден в LRCLIB)`);
    }
  };

  const cardSurface = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';
  const tileSurface = isLightTheme
    ? 'bg-[#ECEEF4] hover:bg-[#E2E6F0] border border-black/8 text-[#0D111A]'
    : 'bg-[#12151C] hover:bg-[#1C202B] border border-[rgba(200,220,255,0.06)] text-[#F2F5FB]';

  const activeDevice = audio.devices.find((d) => d.id === audio.activeDeviceId) || audio.devices[0];
  const progressPct = media.durationSec > 0 ? Math.min(100, (media.positionSec / media.durationSec) * 100) : 0;

  return (
    <div className="px-5 pb-4 space-y-2.5 h-full overflow-y-auto island-scroll select-none">
      <div className="grid grid-cols-[1.52fr_1fr] gap-3">
        {/* Left column: Player + Volume bar */}
        <div className="space-y-2.5 min-w-0">
          {settings.homeShowPlayer && (
            <div className={`${cardSurface} rounded-[20px] p-3.5 relative overflow-hidden`}>
              {/* Ambient blur behind cover */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 w-[260px] h-[140px] rounded-full blur-[48px] opacity-40"
                style={{ backgroundColor: media.accentColor || '#E11D64' }}
              />

              {/* Source & Lyrics row */}
              <div className="relative z-10 flex items-center justify-between mb-1">
                <button
                  type="button"
                  onClick={() => {
                    if (isTauriRuntime()) {
                      if (onSwitchMediaSession) {
                        onSwitchMediaSession();
                      } else {
                        onRefreshMedia?.();
                      }
                    } else {
                      cycleTrack(1);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-white/8 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
                  title={t.home.switchPlayer}
                >
                  <Disc3 className="w-3 h-3" />
                  <span>{media.sourceApp}</span>
                  {mediaSessions.length > 1 && (
                    <span className="opacity-70">
                      · {Math.max(1, mediaSessions.findIndex((s) => s.id === media.id) + 1)}/{mediaSessions.length}
                    </span>
                  )}
                </button>
                {settings.lyricsEnabled && (
                  <button
                    type="button"
                    onClick={loadLyrics}
                    className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full cursor-pointer transition-colors ${
                      showLyrics ? 'bg-[#6E87FF]/20 text-[#6E87FF]' : 'bg-white/6 text-[#858EA3] hover:text-[#F2F5FB]'
                    }`}
                  >
                    <Music2 className="w-3 h-3" />
                    {t.home.lyrics}
                  </button>
                )}
              </div>

              {showLyrics ? (
                <div className="relative z-10 h-[138px] overflow-y-auto island-scroll text-[12.5px] leading-relaxed text-[#D0D7E6] whitespace-pre-wrap px-2 py-1">
                  {lyricsText || '...'}
                </div>
              ) : (
                <div className="relative z-10 flex flex-col items-center text-center">
                  <div className="w-[84px] h-[84px] rounded-[16px] overflow-hidden shadow-lg border border-white/10 mb-2 bg-[#161922] flex items-center justify-center">
                    {media.coverUrl ? (
                      <img
                        src={media.coverUrl}
                        alt={media.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Disc3 className="w-8 h-8 text-[#545C70]" />
                    )}
                  </div>
                  <div className="text-[14.5px] font-semibold tracking-tight leading-snug truncate max-w-full">
                    {media.title || t.home.noTrack}
                  </div>
                  <div className={`text-[12px] truncate max-w-full ${isLightTheme ? 'text-[#545C70]' : 'text-[#858EA3]'}`}>
                    {media.artist || t.home.noArtist}
                  </div>
                </div>
              )}

              {/* Scrubber */}
              <div className="relative z-10 mt-3">
                <input
                  type="range"
                  min={0}
                  max={media.durationSec || 100}
                  value={media.positionSec}
                  aria-label="Track progress"
                  onChange={(e) => {
                    const pos = Number(e.target.value);
                    bridge
                      .mediaCommand('seek', pos)
                      .then(() => onRefreshMedia?.())
                      .catch(() => {});
                    onMediaUpdate({ ...media, positionSec: pos });
                  }}
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-current"
                  style={{
                    background: `linear-gradient(to right, ${media.accentColor || '#E11D64'} ${progressPct}%, rgba(133,142,163,0.25) ${progressPct}%)`,
                    color: media.accentColor || '#E11D64',
                  }}
                />
                <div className="flex items-center justify-between mt-1.5">
                  <span className="text-[11px] tabular-nums text-[#858EA3]">{formatTime(media.positionSec)}</span>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={() => cycleTrack(-1)}
                      aria-label="Предыдущий трек"
                      className="p-1.5 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer transition-colors"
                    >
                      <SkipBack className="w-4 h-4 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={togglePlayback}
                      aria-label={media.isPlaying ? 'Пауза' : 'Воспроизвести'}
                      className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-transform active:scale-95 ${
                        isLightTheme ? 'bg-[#0D111A] text-white' : 'bg-[#F2F5FB] text-[#08090C]'
                      }`}
                    >
                      {media.isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => cycleTrack(1)}
                      aria-label="Следующий трек"
                      className="p-1.5 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer transition-colors"
                    >
                      <SkipForward className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                  <span className="text-[11px] tabular-nums text-[#858EA3]">{formatTime(media.durationSec)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Volume & Devices Strip */}
          {settings.homeShowVolume && (
            <div className={`${cardSurface} rounded-[18px] px-3 py-2 flex items-center gap-2.5 relative`}>
              <button
                type="button"
                onClick={() => onAudioChange({ muted: !audio.muted })}
                aria-label={audio.muted ? 'Включить звук' : 'Выключить звук'}
                className="p-1.5 rounded-lg hover:bg-white/5 text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer shrink-0"
              >
                {audio.muted || audio.masterVolume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <input
                type="range"
                min={0}
                max={100}
                value={audio.muted ? 0 : audio.masterVolume}
                aria-label={t.home.masterVolume}
                onChange={(e) => onAudioChange({ masterVolume: Number(e.target.value), muted: false })}
                className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to right, ${isLightTheme ? '#0D111A' : '#F2F5FB'} ${audio.muted ? 0 : audio.masterVolume}%, rgba(133,142,163,0.25) ${audio.muted ? 0 : audio.masterVolume}%)`,
                }}
              />

              <span className="text-[12px] font-medium tabular-nums text-[#858EA3] w-7 text-right">
                {audio.muted ? 0 : audio.masterVolume}
              </span>

              <button
                type="button"
                onClick={() => {
                  const next = !showMixer;
                  setShowMixer(next);
                  setShowDevices(false);
                  if (next) onRefreshAudio?.();
                }}
                aria-label={t.home.appMixer}
                title={t.home.appMixer}
                className={`p-1.5 rounded-xl cursor-pointer transition-colors ${
                  showMixer ? 'bg-[#6E87FF]/20 text-[#6E87FF]' : 'bg-white/5 text-[#858EA3] hover:text-[#F2F5FB]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !showDevices;
                  setShowDevices(next);
                  setShowMixer(false);
                  if (next) onRefreshAudio?.();
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[12px] font-medium cursor-pointer max-w-[130px] ${
                  isLightTheme ? 'bg-[#E2E6F0] text-[#0D111A]' : 'bg-[#1A1E28] text-[#F2F5FB] hover:bg-[#232836]'
                }`}
              >
                <span className="truncate">{activeDevice?.name || 'Динамики'}</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#858EA3]" />
              </button>

              {/* App Mixer Popover */}
              {showMixer && (
                <div
                  className={`absolute bottom-full right-0 mb-2 w-72 rounded-[18px] p-3 z-30 shadow-2xl ${
                    isLightTheme ? 'bg-white border border-black/10' : 'bg-[#161922] border border-[rgba(200,220,255,0.12)]'
                  }`}
                >
                  <div className="text-[12px] font-semibold mb-2.5">{t.home.appMixer}</div>
                  <div className="space-y-2.5">
                    {audio.sessions.length === 0 ? (
                      <div className="text-[11.5px] text-[#858EA3]">Активных аудио-сессий нет</div>
                    ) : (
                      audio.sessions.map((sess) => (
                        <div key={sess.pid} className="flex items-center gap-2.5">
                          <span className="text-[12px] truncate w-24">{sess.name}</span>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            value={sess.muted ? 0 : sess.volume}
                            aria-label={`Volume ${sess.name}`}
                            onChange={(e) => {
                              const vol = Number(e.target.value);
                              if (onSessionVolumeChange) {
                                onSessionVolumeChange(sess.pid, vol, false);
                              } else {
                                onAudioChange({
                                  sessions: audio.sessions.map((s) =>
                                    s.pid === sess.pid ? { ...s, volume: vol, muted: false } : s
                                  ),
                                });
                              }
                            }}
                            className="flex-1 h-1 rounded-full appearance-none bg-[#232836] accent-[#6E87FF] cursor-pointer"
                          />
                          <span className="text-[11px] tabular-nums text-[#858EA3] w-7 text-right">{sess.volume}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Audio Devices Popover */}
              {showDevices && (
                <div
                  className={`absolute bottom-full right-0 mb-2 w-64 rounded-[18px] p-2 z-30 shadow-2xl ${
                    isLightTheme ? 'bg-white border border-black/10' : 'bg-[#161922] border border-[rgba(200,220,255,0.12)]'
                  }`}
                >
                  {audio.devices.map((dev) => (
                    <button
                      key={dev.id}
                      type="button"
                      onClick={() => {
                        onAudioChange({
                          activeDeviceId: dev.id,
                          devices: audio.devices.map((d) => ({ ...d, isDefault: d.id === dev.id })),
                        });
                        setShowDevices(false);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl text-[12.5px] flex items-center justify-between cursor-pointer ${
                        dev.id === audio.activeDeviceId
                          ? 'bg-[#6E87FF]/15 text-[#6E87FF] font-medium'
                          : 'hover:bg-white/5'
                      }`}
                    >
                      <span className="truncate">{dev.name}</span>
                      {dev.id === audio.activeDeviceId && <Sparkles className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right column: 2x4 Quick Actions Grid */}
        {settings.homeShowActions && (
          <div className="grid grid-cols-2 gap-2.5 content-start">
            {[
              { id: 'region', icon: Crop, label: t.home.actions.region, onClick: () => onOpenOverlay('region_screenshot') },
              { id: 'fullscreen', icon: Monitor, label: t.home.actions.fullscreen, onClick: onFullscreenShot },
              { id: 'ocr', icon: ScanText, label: t.home.actions.ocr, onClick: () => onOpenOverlay('ocr') },
              { id: 'qr', icon: QrCode, label: t.home.actions.qr, onClick: () => onOpenOverlay('qr_scan') },
              { id: 'picker', icon: Pipette, label: t.home.actions.picker, onClick: () => onOpenOverlay('color_picker') },
              { id: 'clean', icon: Eraser, label: t.home.actions.cleanText, onClick: onCleanClipboard },
              {
                id: 'record',
                icon: Video,
                label: screenRecording ? 'Стоп запись' : t.home.actions.record,
                active: screenRecording,
                onClick: onToggleScreenRecord,
              },
              { id: 'command', icon: Search, label: t.home.actions.command, onClick: onOpenCommandBar },
            ].map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={act.onClick}
                  className={`${tileSurface} rounded-[16px] px-3.5 py-3.5 flex items-center gap-2.5 text-left transition-colors cursor-pointer min-h-[58px] ${
                    act.active ? 'ring-1 ring-[#EF4444] bg-[#EF4444]/10' : ''
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${act.active ? 'text-[#EF4444]' : 'text-[#858EA3]'}`} />
                  <span className="text-[12.5px] font-medium leading-tight">{act.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Launcher Dock */}
      {settings.homeShowLauncher && (
        <div className={`${cardSurface} rounded-[18px] px-3 py-2.5 flex items-center gap-2.5 overflow-x-auto no-scrollbar`}>
          {shortcuts.map((sc) => (
            <div key={sc.id} className="relative group shrink-0">
              <button
                type="button"
                onClick={() => bridge.launchShortcut(sc.target)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  onDeleteShortcut(sc.id);
                }}
                title={`${sc.name} (${sc.target}) · ПКМ удалить`}
                aria-label={sc.name}
                className={`w-11 h-11 rounded-[14px] flex items-center justify-center transition-transform hover:scale-105 cursor-pointer ${
                  isLightTheme ? 'bg-[#E2E6F0] hover:bg-[#D5DBE9]' : 'bg-[#181C26] hover:bg-[#222736]'
                }`}
              >
                <ShortcutIcon iconKey={sc.iconKey} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteShortcut(sc.id);
                }}
                aria-label={`Удалить ${sc.name}`}
                className="hidden group-hover:flex absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#EF4444] text-white items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-2.5 h-2.5" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            aria-label={t.home.addShortcut}
            title={t.home.addShortcut}
            className="w-11 h-11 rounded-[14px] border border-dashed border-[rgba(200,220,255,0.16)] flex items-center justify-center text-[#858EA3] hover:text-[#F2F5FB] hover:border-[rgba(200,220,255,0.3)] cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      )}

      {showAddModal && (
        <div className={`${cardSurface} rounded-[16px] p-3 flex flex-wrap items-center gap-2`}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t.home.shortcutName}
            className="px-3 py-1.5 rounded-xl bg-[#1F2430] text-[#F2F5FB] text-[12.5px] border border-white/10 w-32"
          />
          <input
            value={newTarget}
            onChange={(e) => setNewTarget(e.target.value)}
            placeholder={t.home.shortcutTarget}
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[#1F2430] text-[#F2F5FB] text-[12.5px] border border-white/10"
          />
          <div className="inline-flex bg-[#0B0D12] p-1 rounded-xl border border-white/8" role="group" aria-label={t.home.shortcutKind}>
            {([
              ['app', 'App'],
              ['folder', 'Folder'],
              ['url', 'URL'],
            ] as const).map(([kindId, label]) => (
              <button
                key={kindId}
                type="button"
                onClick={() => setNewKind(kindId)}
                className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer transition-colors ${
                  newKind === kindId ? 'bg-[#232836] text-[#F2F5FB]' : 'text-[#858EA3] hover:text-[#F2F5FB]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!newName.trim() || !newTarget.trim()) return;
              onAddShortcut({
                name: newName.trim(),
                target: newTarget.trim(),
                kind: newKind,
                iconKey: newKind === 'folder' ? 'folder' : newKind === 'url' ? 'url' : 'code',
              });
              setNewName('');
              setNewTarget('');
              setShowAddModal(false);
            }}
            className="px-3.5 py-1.5 rounded-xl bg-[#6E87FF] text-[#08090C] text-[12.5px] font-semibold cursor-pointer"
          >
            {t.home.save}
          </button>
          <button
            type="button"
            onClick={() => setShowAddModal(false)}
            className="px-3 py-1.5 rounded-xl bg-[#1F2430] text-[#858EA3] text-[12.5px] cursor-pointer"
          >
            {t.home.cancel}
          </button>
        </div>
      )}
    </div>
  );
};
