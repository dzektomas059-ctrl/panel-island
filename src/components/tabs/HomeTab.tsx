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
  AppWindow,
  Check,
  RefreshCw,
  X,
  Loader2,
  Wand2,
} from 'lucide-react';
import type {
  AudioState,
  InstalledAppItem,
  IslandSettings,
  LauncherShortcut,
  MediaTrackState,
  SelectionOverlayMode,
} from '../../types/island';
import type { Translations } from '../../i18n/translations';
import { bridge, isTauriRuntime } from '../../lib/bridge';
import { filterInstalledApps, inferShortcutIconKey, projectMediaPosition } from '../../lib/pureLogic';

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
  onOpenDragShiftPreview?: () => void;
  onAddShortcut: (sc: Omit<LauncherShortcut, 'id'>) => Promise<void> | void;
  onDeleteShortcut: (id: string) => Promise<void> | void;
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

function ShortcutIcon({
  iconKey,
  iconUrl,
  name,
  className = 'w-6 h-6',
}: {
  iconKey: string;
  iconUrl?: string;
  name?: string;
  className?: string;
}) {
  if (iconUrl) {
    return <img src={iconUrl} alt={name || ''} className={`${className} rounded-[6px] object-contain`} />;
  }
  switch (iconKey) {
    case 'folder':
      return <Folder className={`${className} text-[#F5A623]`} />;
    case 'notepad':
      return <FileText className={`${className} text-[#60A5FA]`} />;
    case 'terminal':
      return <Terminal className={`${className} text-[#3B82F6]`} />;
    case 'monitor':
      return <Activity className={`${className} text-[#38BDF8]`} />;
    case 'zoom':
      return <ZoomIn className={`${className} text-[#22D3EE]`} />;
    case 'code':
      return <Code2 className={`${className} text-[#6E87FF]`} />;
    case 'rdp':
      return <MonitorSmartphone className={`${className} text-[#34D399]`} />;
    case 'url':
      return <Globe className={`${className} text-[#A5B4FC]`} />;
    default:
      return <AppWindow className={`${className} text-[#A5B4FC]`} />;
  }
}

function formatTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? Math.floor(sec) : 0);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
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
  onOpenDragShiftPreview,
  onAddShortcut,
  onDeleteShortcut,
}) => {
  const [showMixer, setShowMixer] = useState(false);
  const [showDevices, setShowDevices] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [lyricsText, setLyricsText] = useState<string | null>(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [pickerTab, setPickerTab] = useState<'installed' | 'manual'>('installed');
  const [installedApps, setInstalledApps] = useState<InstalledAppItem[]>([]);
  const [appsLoading, setAppsLoading] = useState(false);
  const [appQuery, setAppQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [newTarget, setNewTarget] = useState('');
  const [newKind, setNewKind] = useState<'app' | 'folder' | 'url'>('app');

  const [livePos, setLivePos] = useState<number>(() => media.positionSec);
  const [scrubPos, setScrubPos] = useState<number | null>(null);
  const scrubPosRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const seekDebounceRef = useRef<number | null>(null);
  const anchorRef = useRef({
    positionSec: media.positionSec,
    anchoredAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
  });

  const mediaRef = useRef(media);
  mediaRef.current = media;
  const onMediaUpdateRef = useRef(onMediaUpdate);
  onMediaUpdateRef.current = onMediaUpdate;

  // Reset lyrics & scrub state whenever the active track changes
  useEffect(() => {
    setLyricsText(null);
    setShowLyrics(false);
    setScrubPos(null);
    scrubPosRef.current = null;
    isDraggingRef.current = false;
  }, [media.id, media.title]);

  // Anchor smooth local interpolation to every authoritative SMTC/track position snapshot
  useEffect(() => {
    anchorRef.current = {
      positionSec: media.positionSec,
      anchoredAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    };
    if (!isDraggingRef.current && scrubPos === null) {
      setLivePos(projectMediaPosition(media, 0));
    }
  }, [media.id, media.title, media.positionSec, media.isPlaying, media.durationSec, scrubPos]);

  // Smooth local display timer (never mutates parent SMTC state in Tauri so polls stay authoritative)
  useEffect(() => {
    if (!media.isPlaying) return;

    const id = window.setInterval(() => {
      if (isDraggingRef.current) return;
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const elapsed = Math.max(0, (nowMs - anchorRef.current.anchoredAtMs) / 1000);
      const cur = mediaRef.current;
      const projected = projectMediaPosition(
        {
          isPlaying: cur.isPlaying,
          positionSec: anchorRef.current.positionSec,
          durationSec: cur.durationSec,
        },
        elapsed
      );
      setLivePos(projected);

      if (!isTauriRuntime() && cur.durationSec > 0 && projected >= cur.durationSec) {
        anchorRef.current = { positionSec: 0, anchoredAtMs: nowMs };
        setLivePos(0);
        onMediaUpdateRef.current({ ...cur, positionSec: 0 });
      }
    }, 250);

    return () => window.clearInterval(id);
  }, [media.isPlaying, media.id, media.title]);

  const commitSeek = (pos: number) => {
    const cur = mediaRef.current;
    const clamped =
      cur.durationSec > 0 ? Math.max(0, Math.min(cur.durationSec, pos)) : Math.max(0, pos);
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    anchorRef.current = { positionSec: clamped, anchoredAtMs: nowMs };
    setLivePos(clamped);
    setScrubPos(null);
    scrubPosRef.current = null;
    isDraggingRef.current = false;
    onMediaUpdateRef.current({ ...cur, positionSec: clamped });
    bridge
      .mediaCommand('seek', clamped)
      .then(() => {
        window.setTimeout(() => onRefreshMedia?.(), 180);
      })
      .catch(() => {});
  };

  useEffect(() => {
    const handleWindowPointerUp = () => {
      if (!isDraggingRef.current) return;
      const target = scrubPosRef.current;
      isDraggingRef.current = false;
      if (target !== null) {
        commitSeek(target);
      } else {
        setScrubPos(null);
      }
    };
    window.addEventListener('pointerup', handleWindowPointerUp);
    return () => {
      window.removeEventListener('pointerup', handleWindowPointerUp);
      if (seekDebounceRef.current !== null) {
        window.clearTimeout(seekDebounceRef.current);
      }
    };
  }, []);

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

  const loadInstalledApps = async (forceRefresh = false) => {
    setAppsLoading(true);
    try {
      const list = await bridge.listInstalledApps(forceRefresh);
      setInstalledApps(Array.isArray(list) ? list : []);
    } catch {
      setInstalledApps([]);
    } finally {
      setAppsLoading(false);
    }
  };

  const openAppPicker = () => {
    setShowAddModal(true);
    setPickerTab('installed');
    setAppQuery('');
    if (installedApps.length === 0) {
      loadInstalledApps(false);
    }
  };

  const filteredApps = filterInstalledApps(installedApps, appQuery);

  const cardSurface = isLightTheme
    ? 'bg-[#ECEEF4] border border-black/8'
    : 'bg-[#12151C] border border-[rgba(200,220,255,0.06)]';
  const tileSurface = isLightTheme
    ? 'bg-[#ECEEF4] hover:bg-[#E2E6F0] border border-black/8 text-[#0D111A]'
    : 'bg-[#12151C] hover:bg-[#1C202B] border border-[rgba(200,220,255,0.06)] text-[#F2F5FB]';

  const activeDevice = audio.devices.find((d) => d.id === audio.activeDeviceId) || audio.devices[0];
  const displayPos = scrubPos ?? livePos;
  const progressPct = media.durationSec > 0 ? Math.min(100, (displayPos / media.durationSec) * 100) : 0;

  return (
    <div className="relative h-full">
      <div className="px-5 pb-4 space-y-2.5 h-full overflow-y-auto island-scroll select-none">
      <div className="grid grid-cols-[1.52fr_1fr] gap-3">
        {/* Left column: Player + Volume bar */}
        <div className="space-y-2.5 min-w-0">
          {settings.homeShowPlayer && (
            <div className={`${cardSurface} rounded-[20px] p-3.5 relative overflow-hidden`}>
              {/* Ambient glow behind cover */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[380px] h-[252px] opacity-40"
                style={{
                  background: `radial-gradient(ellipse at center, ${media.accentColor || '#E11D64'} 0%, transparent 70%)`,
                }}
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
                  step={0.5}
                  value={Math.min(displayPos, media.durationSec || 100)}
                  aria-label="Track progress"
                  onPointerDown={() => {
                    isDraggingRef.current = true;
                    if (seekDebounceRef.current !== null) {
                      window.clearTimeout(seekDebounceRef.current);
                      seekDebounceRef.current = null;
                    }
                  }}
                  onChange={(e) => {
                    const pos = Number(e.target.value);
                    scrubPosRef.current = pos;
                    setScrubPos(pos);
                    if (!isDraggingRef.current) {
                      if (seekDebounceRef.current !== null) {
                        window.clearTimeout(seekDebounceRef.current);
                      }
                      seekDebounceRef.current = window.setTimeout(() => {
                        seekDebounceRef.current = null;
                        commitSeek(pos);
                      }, 80);
                    }
                  }}
                  onPointerUp={(e) => {
                    if (isDraggingRef.current) {
                      commitSeek(Number((e.target as HTMLInputElement).value));
                    }
                  }}
                  onPointerCancel={() => {
                    isDraggingRef.current = false;
                    scrubPosRef.current = null;
                    setScrubPos(null);
                  }}
                  onBlur={() => {
                    if (isDraggingRef.current && scrubPos !== null) {
                      commitSeek(scrubPos);
                    }
                  }}
                  className="w-full h-1.5 rounded-full appearance-none cursor-pointer accent-current"
                  style={{
                    background: `linear-gradient(to right, ${media.accentColor || '#E11D64'} ${progressPct}%, rgba(133,142,163,0.25) ${progressPct}%)`,
                    color: media.accentColor || '#E11D64',
                  }}
                />
                <div className="flex items-center justify-between mt-1.5">
                  <span className="text-[11px] tabular-nums text-[#858EA3]">{formatTime(displayPos)}</span>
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
            {onOpenDragShiftPreview && (
              <button
                type="button"
                data-testid="home-dragshift-preview-btn"
                onClick={onOpenDragShiftPreview}
                className={`${tileSurface} col-span-2 rounded-[14px] px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Wand2 className="w-3.5 h-3.5 shrink-0 text-[#6E87FF]" />
                  <span className="text-[12px] font-medium truncate">DragShift (Превью колеса)</span>
                </span>
                <span className="text-[10.5px] font-mono-tabular px-1.5 py-0.5 rounded-md bg-white/8 text-[#9AA4B8] shrink-0">
                  Shift+D
                </span>
              </button>
            )}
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
                onClick={() => bridge.launchShortcut(sc.target).catch(() => {})}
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
                <ShortcutIcon iconKey={sc.iconKey} iconUrl={sc.iconUrl} name={sc.name} />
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
            onClick={openAppPicker}
            aria-label={t.home.addShortcut}
            title={t.home.addShortcut}
            className={`w-11 h-11 rounded-[14px] border border-dashed flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
              isLightTheme
                ? 'border-black/20 text-[#545C70] hover:text-[#0D111A] hover:border-black/40'
                : 'border-[rgba(200,220,255,0.16)] text-[#858EA3] hover:text-[#F2F5FB] hover:border-[rgba(200,220,255,0.35)]'
            }`}
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      )}
      </div>

      {/* In-panel Installed Apps & Shortcut Picker Overlay */}
      {showAddModal && (
        <div
          className={`absolute inset-0 z-30 px-5 pb-4 flex flex-col ${
            isLightTheme ? 'bg-[#F5F7FC]' : 'bg-[#0B0D12]'
          }`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setShowAddModal(false);
            }
          }}
        >
          <div
            className={`${cardSurface} rounded-[20px] p-3.5 flex-1 min-h-0 flex flex-col gap-2.5 shadow-xl`}
          >
            {/* Picker Header */}
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[13.5px] font-semibold truncate">{t.home.pickerTitle}</span>
                <div
                  className={`inline-flex p-0.5 rounded-xl border ${
                    isLightTheme ? 'bg-[#E2E6F0] border-black/8' : 'bg-[#0B0D12] border-white/8'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setPickerTab('installed')}
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer transition-colors ${
                      pickerTab === 'installed'
                        ? isLightTheme
                          ? 'bg-white text-[#0D111A] shadow-xs'
                          : 'bg-[#232836] text-[#F2F5FB]'
                        : 'text-[#858EA3]'
                    }`}
                  >
                    {t.home.installedTab}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerTab('manual')}
                    className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer transition-colors ${
                      pickerTab === 'manual'
                        ? isLightTheme
                          ? 'bg-white text-[#0D111A] shadow-xs'
                          : 'bg-[#232836] text-[#F2F5FB]'
                        : 'text-[#858EA3]'
                    }`}
                  >
                    {t.home.manualTab}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {pickerTab === 'installed' && (
                  <button
                    type="button"
                    onClick={() => loadInstalledApps(true)}
                    disabled={appsLoading}
                    title={t.home.refreshApps}
                    aria-label={t.home.refreshApps}
                    className={`p-1.5 rounded-xl cursor-pointer transition-colors ${
                      isLightTheme ? 'hover:bg-black/8 text-[#545C70]' : 'hover:bg-white/8 text-[#858EA3] hover:text-[#F2F5FB]'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${appsLoading ? 'animate-spin' : ''}`} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-2.5 py-1 rounded-xl bg-[#6E87FF] text-[#08090C] text-[11.5px] font-semibold cursor-pointer"
                >
                  {t.home.done}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  aria-label={t.home.cancel}
                  className={`p-1.5 rounded-xl cursor-pointer transition-colors ${
                    isLightTheme ? 'hover:bg-black/8 text-[#545C70]' : 'hover:bg-white/8 text-[#858EA3] hover:text-[#F2F5FB]'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {pickerTab === 'installed' ? (
              <>
                {/* Search bar */}
                <div
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border shrink-0 ${
                    isLightTheme ? 'bg-white border-black/10' : 'bg-[#0B0D12] border-white/10'
                  }`}
                >
                  <Search className="w-3.5 h-3.5 text-[#858EA3] shrink-0" />
                  <input
                    value={appQuery}
                    onChange={(e) => setAppQuery(e.target.value)}
                    autoFocus
                    placeholder={t.home.searchApps}
                    className={`flex-1 bg-transparent text-[12.5px] focus:outline-none ${
                      isLightTheme ? 'text-[#0D111A] placeholder-slate-400' : 'text-[#F2F5FB] placeholder-[#545C70]'
                    }`}
                  />
                  {appQuery && (
                    <button
                      type="button"
                      onClick={() => setAppQuery('')}
                      aria-label="Очистить поиск"
                      className="text-[#858EA3] hover:text-[#F2F5FB] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Installed Apps Grid */}
                <div className="flex-1 min-h-0 overflow-y-auto island-scroll pr-1">
                  {appsLoading && installedApps.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2 text-[#858EA3] text-[12.5px]">
                      <Loader2 className="w-5 h-5 animate-spin text-[#6E87FF]" />
                      <span>{t.home.scanningApps}</span>
                    </div>
                  ) : filteredApps.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center gap-2.5 text-center px-4">
                      <span className="text-[12.5px] text-[#858EA3]">{t.home.noAppsFound}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPickerTab('manual');
                          if (appQuery.trim()) setNewName(appQuery.trim());
                        }}
                        className="px-3 py-1.5 rounded-xl bg-[#6E87FF]/15 text-[#6E87FF] text-[12px] font-medium cursor-pointer"
                      >
                        {t.home.manualTab}
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {filteredApps.map((app) => {
                        const existing = shortcuts.find(
                          (s) => s.target.trim().toLowerCase() === app.target.trim().toLowerCase()
                        );
                        const inferredKey = inferShortcutIconKey(app.name, app.target, app.kind);
                        return (
                          <button
                            key={app.id}
                            type="button"
                            onClick={() => {
                              if (existing) {
                                onDeleteShortcut(existing.id);
                              } else {
                                onAddShortcut({
                                  name: app.name,
                                  target: app.target,
                                  kind: app.kind,
                                  iconKey: inferredKey,
                                  iconUrl: app.iconUrl,
                                });
                              }
                            }}
                            title={app.target}
                            className={`px-2.5 py-2 rounded-[14px] border flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
                              existing
                                ? isLightTheme
                                  ? 'bg-[#6E87FF]/12 border-[#6E87FF]/40 text-[#0D111A]'
                                  : 'bg-[#6E87FF]/14 border-[#6E87FF]/35 text-[#F2F5FB]'
                                : isLightTheme
                                  ? 'bg-white hover:bg-[#E2E6F0] border-black/8 text-[#0D111A]'
                                  : 'bg-[#181C26] hover:bg-[#222736] border-white/6 text-[#F2F5FB]'
                            }`}
                          >
                            <div
                              className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                                isLightTheme ? 'bg-[#ECEEF4]' : 'bg-[#0F1219]'
                              }`}
                            >
                              <ShortcutIcon
                                iconKey={inferredKey}
                                iconUrl={app.iconUrl}
                                name={app.name}
                                className="w-5 h-5"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[12px] font-medium truncate leading-tight">{app.name}</div>
                              <div className="text-[10.5px] text-[#858EA3] truncate mt-0.5">
                                {app.source === 'desktop'
                                  ? 'Desktop'
                                  : app.source === 'start_menu'
                                    ? 'Start Menu'
                                    : app.source === 'uwp'
                                      ? 'Microsoft Store'
                                      : app.source === 'system'
                                        ? 'Windows'
                                        : 'Installed'}
                              </div>
                            </div>
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${
                                existing
                                  ? 'bg-[#6E87FF] text-[#08090C]'
                                  : isLightTheme
                                    ? 'bg-[#ECEEF4] text-[#545C70]'
                                    : 'bg-[#0F1219] text-[#858EA3]'
                              }`}
                            >
                              {existing ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Manual Path / Folder / URL Entry */
              <div className="flex-1 flex flex-col justify-center gap-3 px-1">
                <div className="grid grid-cols-1 gap-2.5">
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    autoFocus
                    placeholder={t.home.shortcutName}
                    className={`px-3 py-2 rounded-xl text-[12.5px] border focus:outline-none ${
                      isLightTheme
                        ? 'bg-white border-black/10 text-[#0D111A]'
                        : 'bg-[#1F2430] border-white/10 text-[#F2F5FB]'
                    }`}
                  />
                  <input
                    value={newTarget}
                    onChange={(e) => setNewTarget(e.target.value)}
                    placeholder={t.home.shortcutTarget}
                    className={`px-3 py-2 rounded-xl text-[12.5px] border focus:outline-none ${
                      isLightTheme
                        ? 'bg-white border-black/10 text-[#0D111A]'
                        : 'bg-[#1F2430] border-white/10 text-[#F2F5FB]'
                    }`}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`inline-flex p-1 rounded-xl border ${
                      isLightTheme ? 'bg-[#E2E6F0] border-black/8' : 'bg-[#0B0D12] border-white/8'
                    }`}
                    role="group"
                    aria-label={t.home.shortcutKind}
                  >
                    {([
                      ['app', 'App'],
                      ['folder', 'Folder'],
                      ['url', 'URL'],
                    ] as const).map(([kindId, label]) => (
                      <button
                        key={kindId}
                        type="button"
                        onClick={() => setNewKind(kindId)}
                        className={`px-3 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer transition-colors ${
                          newKind === kindId
                            ? isLightTheme
                              ? 'bg-white text-[#0D111A]'
                              : 'bg-[#232836] text-[#F2F5FB]'
                            : 'text-[#858EA3] hover:text-[#F2F5FB]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddModal(false)}
                      className={`px-3.5 py-1.5 rounded-xl text-[12.5px] cursor-pointer ${
                        isLightTheme ? 'bg-[#E2E6F0] text-[#545C70]' : 'bg-[#1F2430] text-[#858EA3]'
                      }`}
                    >
                      {t.home.cancel}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!newName.trim() || !newTarget.trim()) return;
                        const cleanName = newName.trim();
                        const cleanTarget = newTarget.trim();
                        onAddShortcut({
                          name: cleanName,
                          target: cleanTarget,
                          kind: newKind,
                          iconKey: inferShortcutIconKey(cleanName, cleanTarget, newKind),
                        });
                        setNewName('');
                        setNewTarget('');
                        setShowAddModal(false);
                      }}
                      className="px-4 py-1.5 rounded-xl bg-[#6E87FF] text-[#08090C] text-[12.5px] font-semibold cursor-pointer"
                    >
                      {t.home.save}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
